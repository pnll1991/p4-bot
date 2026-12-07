// @effect-diagnostics-next-line nodeBuiltinImport:off -- Constant-time comparison for Telegram pairing codes.
import * as NodeCrypto from "node:crypto";
import { CommandId, MessageId, type BotId, type RunId, type ThreadId } from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FiberMap from "effect/FiberMap";
import * as Stream from "effect/Stream";

import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import { detectDesktopGoogleMeets, pollMeetingBotStatus } from "./BotMeetingClient.ts";
import { sendBotOutboundWebhook } from "./BotOutboundWebhookClient.ts";
import * as BotService from "./BotService.ts";
import {
  telegramGetUpdates,
  telegramSendMessage,
  telegramSendTyping,
  type TelegramIncomingMessage,
} from "./BotTelegramClient.ts";

const POLL_TIMEOUT_SECONDS = 25;
const ERROR_BACKOFF = Duration.seconds(5);
const MEET_DESKTOP_POLL_INTERVAL = Duration.seconds(6);
const MEET_SESSION_POLL_INTERVAL = Duration.seconds(10);
const PROACTIVE_POLL_INTERVAL = Duration.seconds(60);
const MEET_AUTO_JOIN_COOLDOWN_MS = 2 * 60 * 60 * 1000;
const MAX_SENT_RUN_IDS = 500;
const TELEGRAM_BUBBLE_DELAY = Duration.millis(320);
const PROACTIVE_NO_ACTION_SENTINEL = "[[NO_ACTION]]";

export function isWithinQuietHours(
  localHour: number,
  quietStartHour: number | null | undefined,
  quietEndHour: number | null | undefined,
): boolean {
  if (quietStartHour == null || quietEndHour == null || quietStartHour === quietEndHour) {
    return false;
  }
  return quietStartHour > quietEndHour
    ? localHour >= quietStartHour || localHour < quietEndHour
    : localHour >= quietStartHour && localHour < quietEndHour;
}

export function isSilentNoActionReply(text: string): boolean {
  const trimmed = text.trim();
  return (
    trimmed === PROACTIVE_NO_ACTION_SENTINEL || trimmed.startsWith(PROACTIVE_NO_ACTION_SENTINEL)
  );
}

function buildProactiveCheckInPrompt(focusPrompt: string | null | undefined): string {
  const focus = focusPrompt?.trim();
  return [
    "Proactive background check-in.",
    "Review your notes, open loops, deadlines, pending commitments, and any connected tools (email, calendar, issues, Slack, GitHub, etc.) to see if anything genuinely needs your owner's attention right now.",
    ...(focus ? [`Owner focus areas: ${focus}`] : []),
    "If you discover useful context to remember for later, update your notes with `t3_bot` (`update_notes`).",
    `ANTI-SPAM RULE: If nothing genuinely needs your owner's attention right now, reply with EXACTLY \`${PROACTIVE_NO_ACTION_SENTINEL}\` and nothing else so this check-in stays completely silent. Only write a normal message when there is something timely, urgent, or actionable.`,
  ].join("\n");
}

const HEADING_BLOCK_RE = /^#{1,6}\s/;
const HORIZONTAL_RULE_RE = /^(?:[-*_][ \t]*){3,}$/;
const STRUCTURED_CONTINUATION_RE = /^(?:[-*+]|\d+[.)]|>)\s/;
const PAIR_COMMAND_RE = /^\/pair(?:@[A-Za-z0-9_]+)?\s+(\S+)\s*$/i;

export function escapeMeetingTranscript(text: string): string {
  return text.replace(/<\/(\s*meeting_transcript\b)/gi, "<\\/$1");
}

function timingSafeCodeMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided.trim(), "utf8");
  const b = Buffer.from(expected.trim(), "utf8");
  if (a.length === 0 || a.length !== b.length) {
    return false;
  }
  return NodeCrypto.timingSafeEqual(a, b);
}

export function evaluateTelegramPairingAttempt(input: {
  readonly chatType: string;
  readonly text: string;
  readonly messageDateSeconds?: number | undefined;
  readonly channelCreatedAtIso: string;
  readonly expectedPairingCode: string | null | undefined;
}): {
  readonly decision:
    | "pair"
    | "ignore_stale"
    | "ignore_non_private"
    | "missing_server_code"
    | "invalid_command_or_code";
} {
  if (input.chatType !== "private") {
    return { decision: "ignore_non_private" };
  }
  const createdMs = Date.parse(input.channelCreatedAtIso);
  if (
    !Number.isFinite(createdMs) ||
    input.messageDateSeconds === undefined ||
    !Number.isFinite(input.messageDateSeconds) ||
    input.messageDateSeconds < Math.floor(createdMs / 1000)
  ) {
    return { decision: "ignore_stale" };
  }
  const expected = input.expectedPairingCode?.trim() ?? "";
  if (!expected) {
    return { decision: "missing_server_code" };
  }
  const match = PAIR_COMMAND_RE.exec(input.text.trim());
  const candidate = match?.[1] ?? "";
  if (!candidate || !timingSafeCodeMatch(candidate, expected)) {
    return { decision: "invalid_command_or_code" };
  }
  return { decision: "pair" };
}

export function splitTelegramReplyBubbles(text: string): ReadonlyArray<string> {
  if (text.includes("```") || text.includes("~~~")) {
    return [text];
  }
  const rawBlocks = text
    .split(/\r?\n[ \t]*\r?\n+/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0 && !HORIZONTAL_RULE_RE.test(block));
  if (rawBlocks.length < 2) {
    return [text];
  }

  const merged: string[] = [];
  for (let index = 0; index < rawBlocks.length; index += 1) {
    let block = rawBlocks[index]!;
    while (index + 1 < rawBlocks.length) {
      const next = rawBlocks[index + 1]!;
      const isHeading = HEADING_BLOCK_RE.test(block) && !block.includes("\n");
      const isLeadIn =
        !block.includes("\n") &&
        block.length <= 140 &&
        block.endsWith(":") &&
        STRUCTURED_CONTINUATION_RE.test(next);
      if (!isHeading && !isLeadIn) break;
      block = `${block}\n\n${next}`;
      index += 1;
    }
    merged.push(block);
  }

  return merged.length >= 2 && merged.length <= 4 ? merged : [text];
}

export const make = Effect.gen(function* () {
  const bots = yield* BotService.BotService;
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const settings = yield* ServerSettings.ServerSettingsService;

  // Tracks bots waiting for a direct Telegram reply even when proactive wake alerts are off.
  const awaitingReply = new Set<BotId>();
  const deliveredRunIds = new Set<string>();

  const markRunDelivered = (runId: string): boolean => {
    if (deliveredRunIds.has(runId)) return false;
    deliveredRunIds.add(runId);
    if (deliveredRunIds.size > MAX_SENT_RUN_IDS) {
      const oldest = deliveredRunIds.values().next().value;
      if (oldest !== undefined) deliveredRunIds.delete(oldest);
    }
    return true;
  };

  const handleIncomingMessage = Effect.fn("BotTelegramBridge.handleIncomingMessage")(
    function* (botId: BotId, message: TelegramIncomingMessage) {
      const channel = yield* bots
        .getTelegramChannelSecret(botId)
        .pipe(Effect.orElseSucceed(() => null));
      if (channel === null || channel.enabled !== 1) return;

      const bot = yield* bots.find(botId).pipe(Effect.orElseSucceed(() => null));
      if (bot === null || !bot.enabled) {
        yield* bots
          .advanceTelegramUpdateOffset({ botId, lastUpdateId: message.updateId })
          .pipe(Effect.ignore);
        return;
      }

      // Unpaired channels require an explicit `/pair <CODE>` from a private chat sent after channel creation.
      if (!channel.chat_id) {
        const channelWithCode = channel.pairing_code
          ? channel
          : yield* bots
              .ensureTelegramPairingCode(botId)
              .pipe(Effect.orElseSucceed(() => channel));
        const verdict = evaluateTelegramPairingAttempt({
          chatType: message.chatType,
          text: message.text,
          messageDateSeconds: message.dateSeconds,
          channelCreatedAtIso: channelWithCode.pairing_created_at ?? channelWithCode.updated_at,
          expectedPairingCode: channelWithCode.pairing_code,
        });
        if (verdict.decision !== "pair") {
          yield* bots
            .advanceTelegramUpdateOffset({ botId, lastUpdateId: message.updateId })
            .pipe(Effect.ignore);
          if (verdict.decision === "invalid_command_or_code") {
            yield* Effect.logWarning("rejected unpaired Telegram message without valid /pair code", {
              botId,
              chatId: message.chatId,
            });
          }
          return;
        }
        yield* bots.pairTelegramChat({
          botId,
          chatId: message.chatId,
          chatLabel: message.senderLabel,
          lastUpdateId: message.updateId,
        });
        yield* telegramSendMessage({
          token: channel.bot_token,
          chatId: message.chatId,
          text: `Paired with ${bot.name} in T3 Code. Send any message here to chat with it.`,
        }).pipe(
          Effect.catch((cause) =>
            Effect.logWarning("telegram pairing confirmation failed", { botId, cause }),
          ),
        );
        return;
      } else if (channel.chat_id !== message.chatId) {
        // Security invariant: ignore messages from any chat other than the paired owner chat.
        yield* bots
          .advanceTelegramUpdateOffset({ botId, lastUpdateId: message.updateId })
          .pipe(Effect.ignore);
        return;
      } else {
        const channelCreatedMs = Date.parse(channel.pairing_created_at ?? channel.updated_at);
        if (
          message.dateSeconds !== undefined &&
          Number.isFinite(channelCreatedMs) &&
          message.dateSeconds < Math.floor(channelCreatedMs / 1000)
        ) {
          yield* bots
            .advanceTelegramUpdateOffset({ botId, lastUpdateId: message.updateId })
            .pipe(Effect.ignore);
          return;
        }
        yield* bots
          .advanceTelegramUpdateOffset({ botId, lastUpdateId: message.updateId })
          .pipe(Effect.ignore);
        if (/^\/start(?:\s|$)/i.test(message.text)) {
          yield* telegramSendMessage({
            token: channel.bot_token,
            chatId: message.chatId,
            text: `${bot.name} is connected and ready. Send any message to wake it.`,
          }).pipe(Effect.ignore);
          return;
        }
      }

      // Convenience shortcut: `/meet https://meet.google.com/abc-defg-hij` sends this bot straight into the call.
      const meetCommandMatch = /^\/meet\s+(\S+)/i.exec(message.text.trim());
      if (meetCommandMatch?.[1]) {
        const joined = yield* bots
          .joinMeeting({ botId, meetingUrl: meetCommandMatch[1] }, "manual")
          .pipe(Effect.result);
        yield* telegramSendMessage({
          token: channel.bot_token,
          chatId: message.chatId,
          text:
            joined._tag === "Success"
              ? `${bot.name} is joining Google Meet (${meetCommandMatch[1]}). I will send the summary once the call ends.`
              : `Could not join Google Meet: ${joined.failure.message}`,
        }).pipe(Effect.ignore);
        return;
      }

      yield* telegramSendTyping({
        token: channel.bot_token,
        chatId: message.chatId,
      }).pipe(Effect.ignore);

      awaitingReply.add(botId);
      const wakeResult = yield* bots
        .wakeFor(botId, {
          reason: `Telegram message from ${message.senderLabel}`,
          prompt: message.text,
          commandId: CommandId.make(`telegram:${botId}:${message.updateId}`),
          messageId: MessageId.make(`telegram:${botId}:${message.updateId}`),
          createdBy: "user",
          creationSource: "server",
        })
        .pipe(Effect.result);

      if (wakeResult._tag === "Failure") {
        awaitingReply.delete(botId);
        yield* telegramSendMessage({
          token: channel.bot_token,
          chatId: message.chatId,
          text: `Could not wake ${bot.name}: ${wakeResult.failure.message}`,
        }).pipe(Effect.ignore);
      }
    },
    (effect, botId) =>
      effect.pipe(
        Effect.catch((cause) =>
          Effect.logWarning("telegram message handler failed", { botId, cause }),
        ),
      ),
  );

  const pollBot = Effect.fn("BotTelegramBridge.pollBot")(function* (botId: BotId) {
    while (true) {
      const currentSettings = yield* settings.getSettings.pipe(Effect.orElseSucceed(() => null));
      if (!currentSettings?.botsEnabled) {
        yield* Effect.sleep(ERROR_BACKOFF);
        continue;
      }
      const channel = yield* bots
        .getTelegramChannelSecret(botId)
        .pipe(Effect.orElseSucceed(() => null));
      if (channel === null || channel.enabled !== 1 || !channel.bot_token.trim()) {
        return;
      }
      const updatesResult = yield* telegramGetUpdates({
        token: channel.bot_token,
        offset: channel.last_update_id > 0 ? channel.last_update_id + 1 : 0,
        timeoutSeconds: POLL_TIMEOUT_SECONDS,
      }).pipe(Effect.result);

      if (updatesResult._tag === "Failure") {
        yield* Effect.logWarning("telegram poll failed", {
          botId,
          message: updatesResult.failure.message,
        });
        yield* Effect.sleep(ERROR_BACKOFF);
        continue;
      }

      for (const message of updatesResult.success) {
        yield* handleIncomingMessage(botId, message);
      }
    }
  });

  const deliverRunReply = Effect.fn("BotTelegramBridge.deliverRunReply")(
    function* (threadId: ThreadId, runId: RunId, status: "completed" | "failed") {
      const bot = yield* bots.findByThread(threadId).pipe(Effect.orElseSucceed(() => null));
      if (bot === null) return;

      const channel = yield* bots
        .getTelegramChannelSecret(bot.id)
        .pipe(Effect.orElseSucceed(() => null));
      const requestedByTelegram = awaitingReply.delete(bot.id);
      const shouldSendTelegram =
        channel !== null &&
        channel.enabled === 1 &&
        Boolean(channel.chat_id) &&
        (requestedByTelegram || channel.notify_on_wakes === 1) &&
        markRunDelivered(`telegram:${runId}`);

      const webhook = yield* bots
        .getOutboundWebhookSecret(bot.id)
        .pipe(Effect.orElseSucceed(() => null));
      const shouldSendWebhook =
        webhook !== null &&
        webhook.enabled === 1 &&
        webhook.notify_on_wakes === 1 &&
        webhook.url.trim().length > 0 &&
        markRunDelivered(`webhook:${runId}`);

      if (!shouldSendTelegram && !shouldSendWebhook) return;

      let replyText = "";
      if (status === "failed") {
        replyText = `${bot.name} encountered an error while running.`;
      } else {
        const records = yield* projections.getThreadRecords(threadId, ["turnItems"]);
        replyText = records.turnItems
          .flatMap((item) =>
            item.runId === runId && item.type === "assistant_message" && item.text.trim().length > 0
              ? [item.text.trim()]
              : [],
          )
          .join("\n\n");
        if (replyText.length === 0 || isSilentNoActionReply(replyText)) return;
      }

      if (shouldSendTelegram && channel && channel.chat_id) {
        const chatId = channel.chat_id;
        const bubbles = status === "completed" ? splitTelegramReplyBubbles(replyText) : [replyText];
        yield* Effect.forEach(
          bubbles,
          (bubble, index) =>
            Effect.gen(function* () {
              if (index > 0) {
                yield* telegramSendTyping({
                  token: channel.bot_token,
                  chatId,
                }).pipe(Effect.ignore);
                yield* Effect.sleep(TELEGRAM_BUBBLE_DELAY);
              }
              yield* telegramSendMessage({
                token: channel.bot_token,
                chatId,
                text: bubble,
              });
            }),
          { discard: true },
        ).pipe(
          Effect.catch((cause) =>
            Effect.logWarning("telegram reply delivery failed", { threadId, runId, cause }),
          ),
        );
      }

      if (shouldSendWebhook && webhook) {
        const timestamp = DateTime.formatIso(DateTime.toUtc(yield* DateTime.now));
        yield* sendBotOutboundWebhook({
          url: webhook.url,
          format: webhook.format,
          event: {
            event: status === "failed" ? "bot.failed" : "bot.reply",
            botId: bot.id,
            botName: bot.name,
            threadId,
            runId,
            status,
            text: replyText,
            timestamp,
          },
        }).pipe(
          Effect.catch((cause) =>
            Effect.logWarning("outbound webhook delivery failed", { threadId, runId, cause }),
          ),
        );
      }
    },
    (effect, threadId, runId) =>
      effect.pipe(
        Effect.catch((cause) =>
          Effect.logWarning("bot reply delivery failed", { threadId, runId, cause }),
        ),
      ),
  );

  const start = Effect.fn("BotTelegramBridge.start")(function* () {
    const pollers = yield* FiberMap.make<BotId>();
    const activeTokens = new Map<BotId, string>();

    const syncPollers = Effect.fn("BotTelegramBridge.syncPollers")(function* () {
      const channels = yield* bots
        .listActiveTelegramChannels()
        .pipe(Effect.orElseSucceed(() => []));
      const desired = new Map<BotId, string>();
      for (const channel of channels) {
        desired.set(channel.bot_id as BotId, channel.bot_token);
      }
      for (const existingBotId of activeTokens.keys()) {
        if (!desired.has(existingBotId)) {
          activeTokens.delete(existingBotId);
          yield* FiberMap.remove(pollers, existingBotId);
        }
      }
      for (const [botId, token] of desired) {
        if (activeTokens.get(botId) === token) continue;
        activeTokens.set(botId, token);
        yield* FiberMap.run(pollers, botId, pollBot(botId));
      }
    });

    // Keep long-polling fibers in sync with live bot & Telegram channel edits.
    yield* forkParked(
      bots.subscribeList().pipe(
        Stream.runForEach(() => syncPollers()),
        Effect.catch((cause) => Effect.logWarning("telegram poller sync failed", { cause })),
      ),
    );

    // Forward completed bot runs back to their paired Telegram chats and outbound webhooks.
    const deliveryFibers = yield* FiberMap.make<RunId>();
    yield* forkParked(
      Stream.runForEach(orchestrator.streamDomainEvents, (event) =>
        event.type === "run.updated" &&
        (event.payload.status === "completed" || event.payload.status === "failed")
          ? FiberMap.run(
              deliveryFibers,
              event.payload.id,
              deliverRunReply(event.threadId, event.payload.id, event.payload.status),
            )
          : Effect.void,
      ),
    );

    // Watch Linux desktop windows for open Google Meet tabs when any bot has desktop auto-join enabled.
    const pollDesktopGoogleMeets = Effect.fn("BotTelegramBridge.pollDesktopGoogleMeets")(
      function* () {
        while (true) {
          yield* Effect.sleep(MEET_DESKTOP_POLL_INTERVAL);
          const currentSettings = yield* settings.getSettings.pipe(
            Effect.orElseSucceed(() => null),
          );
          if (!currentSettings?.botsEnabled) continue;
          const meetingConfig = yield* bots
            .getMeetingConfigSecret()
            .pipe(Effect.orElseSucceed(() => null));
          if (!meetingConfig?.api_key?.trim()) continue;
          const autoJoinBotIds = yield* bots
            .listAutoJoinDesktopBotIds()
            .pipe(Effect.orElseSucceed(() => []));
          if (autoJoinBotIds.length === 0) continue;

          const detectedCodes = yield* detectDesktopGoogleMeets;
          if (detectedCodes.length === 0) continue;

          const nowMs = yield* Clock.currentTimeMillis;
          const sinceIso = DateTime.formatIso(
            DateTime.makeUnsafe(nowMs - MEET_AUTO_JOIN_COOLDOWN_MS),
          );

          for (const meetCode of detectedCodes) {
            for (const botId of autoJoinBotIds) {
              const alreadyJoined = yield* bots
                .hasRecentMeetingSession({ botId, meetCode, sinceIso })
                .pipe(Effect.orElseSucceed(() => true));
              if (alreadyJoined) continue;
              const joined = yield* bots
                .joinMeeting(
                  { botId, meetingUrl: `https://meet.google.com/${meetCode}` },
                  "desktop",
                )
                .pipe(Effect.result);
              if (joined._tag === "Failure") {
                yield* Effect.logWarning("desktop Google Meet auto-join failed", {
                  botId,
                  meetCode,
                  message: joined.failure.message,
                });
              }
            }
          }
        }
      },
    );

    // Poll active Recall.ai / Attendee meeting bots and wake the T3 bot once the transcript is ready.
    const pollActiveMeetingSessions = Effect.fn("BotTelegramBridge.pollActiveMeetingSessions")(
      function* () {
        while (true) {
          yield* Effect.sleep(MEET_SESSION_POLL_INTERVAL);
          const currentSettings = yield* settings.getSettings.pipe(
            Effect.orElseSucceed(() => null),
          );
          if (!currentSettings?.botsEnabled) continue;
          const activeSessions = yield* bots
            .listActiveMeetingSessions()
            .pipe(Effect.orElseSucceed(() => []));
          if (activeSessions.length === 0) continue;

          const meetingConfig = yield* bots
            .getMeetingConfigSecret()
            .pipe(Effect.orElseSucceed(() => null));
          if (!meetingConfig?.api_key?.trim()) continue;

          for (const session of activeSessions) {
            const polled = yield* pollMeetingBotStatus({
              provider: session.provider,
              baseUrl: meetingConfig.base_url,
              apiKey: meetingConfig.api_key,
              externalBotId: session.external_bot_id,
            }).pipe(Effect.result);

            if (polled._tag === "Failure") {
              yield* Effect.logWarning("meeting session poll failed", {
                sessionId: session.session_id,
                message: polled.failure.message,
              });
              continue;
            }

            const next = polled.success;
            if (next.status === "failed") {
              yield* bots
                .updateMeetingSessionState({
                  sessionId: session.session_id,
                  status: "failed",
                  errorMessage: next.errorMessage ?? "Meeting bot failed.",
                })
                .pipe(Effect.ignore);
              continue;
            }

            if (next.status === "completed") {
              const wokeAt = DateTime.formatIso(DateTime.toUtc(yield* DateTime.now));
              yield* bots
                .updateMeetingSessionState({
                  sessionId: session.session_id,
                  status: "completed",
                  wokeAt,
                })
                .pipe(Effect.ignore);

              if (session.woke_at !== null) continue;

              const transcriptText = escapeMeetingTranscript(next.transcript?.trim() ?? "");
              const prompt = transcriptText
                ? [
                    `You just finished attending Google Meet (${session.meeting_url}).`,
                    "Summarize the meeting clearly: key decisions, action items (with owners if mentioned), and open questions. Update your notes with anything important to remember.",
                    "",
                    "<meeting_transcript>",
                    transcriptText,
                    "</meeting_transcript>",
                  ].join("\n")
                : `You just finished attending Google Meet (${session.meeting_url}), but no spoken transcript was captured. Let your owner know briefly.`;

              yield* bots
                .wakeFor(session.bot_id as BotId, {
                  reason: `Google Meet (${session.meet_code})`,
                  prompt,
                  commandId: CommandId.make(`meet:${session.session_id}`),
                  messageId: MessageId.make(`meet:${session.session_id}`),
                  createdBy: "agent",
                  creationSource: "server",
                })
                .pipe(
                  Effect.catch((cause) =>
                    Effect.logWarning("failed to wake bot with meeting transcript", {
                      sessionId: session.session_id,
                      cause,
                    }),
                  ),
                );
              continue;
            }

            if (next.status !== session.status) {
              yield* bots
                .updateMeetingSessionState({
                  sessionId: session.session_id,
                  status: next.status,
                })
                .pipe(Effect.ignore);
            }
          }
        }
      },
    );

    // Run periodic proactive check-ins for bots with proactive mode enabled.
    const pollProactiveHeartbeats = Effect.fn("BotTelegramBridge.pollProactiveHeartbeats")(
      function* () {
        while (true) {
          yield* Effect.sleep(PROACTIVE_POLL_INTERVAL);
          const currentSettings = yield* settings.getSettings.pipe(
            Effect.orElseSucceed(() => null),
          );
          if (!currentSettings?.botsEnabled) continue;
          const listed = yield* bots.list().pipe(Effect.orElseSucceed(() => null));
          if (listed === null) continue;

          const nowMs = yield* Clock.currentTimeMillis;
          const nowUtc = DateTime.makeUnsafe(nowMs);
          const nowIso = DateTime.formatIso(nowUtc);
          const localHour = DateTime.getPart(
            DateTime.setZone(nowUtc, DateTime.zoneMakeLocal()),
            "hour",
          );

          for (const bot of listed.bots) {
            const proactive = bot.proactive;
            if (!bot.enabled || !proactive?.enabled) continue;
            if (isWithinQuietHours(localHour, proactive.quietStartHour, proactive.quietEndHour)) {
              continue;
            }
            const lastRefIso = proactive.lastCheckAt ?? bot.lastWokeAt ?? bot.createdAt;
            const lastRefMs = Date.parse(lastRefIso);
            if (
              Number.isFinite(lastRefMs) &&
              nowMs - lastRefMs < proactive.intervalMinutes * 60_000
            ) {
              continue;
            }
            if (bot.threadId !== null) {
              const threadRecords = yield* projections
                .getThreadRecords(bot.threadId, ["runs"])
                .pipe(Effect.orElseSucceed(() => null));
              if (
                threadRecords?.runs.some(
                  (run) => run.status === "starting" || run.status === "running",
                )
              ) {
                continue;
              }
            }
            yield* bots
              .markProactiveChecked({ botId: bot.id, checkedAt: nowIso })
              .pipe(Effect.ignore);
            yield* bots
              .wakeFor(bot.id, {
                reason: "proactive check-in",
                prompt: buildProactiveCheckInPrompt(proactive.focusPrompt),
                commandId: CommandId.make(`proactive:${bot.id}:${Math.floor(nowMs / 60_000)}`),
                messageId: MessageId.make(`proactive:${bot.id}:${Math.floor(nowMs / 60_000)}`),
                createdBy: "agent",
                creationSource: "server",
              })
              .pipe(
                Effect.catch((cause) =>
                  Effect.logWarning("proactive check-in wake failed", {
                    botId: bot.id,
                    cause,
                  }),
                ),
              );
          }
        }
      },
    );

    yield* forkParked(pollDesktopGoogleMeets());
    yield* forkParked(pollActiveMeetingSessions());
    yield* forkParked(pollProactiveHeartbeats());
  });

  return { start };
});
