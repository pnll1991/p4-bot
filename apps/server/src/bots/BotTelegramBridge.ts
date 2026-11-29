import { CommandId, MessageId, type BotId, type RunId, type ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FiberMap from "effect/FiberMap";
import * as Stream from "effect/Stream";

import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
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
const MAX_SENT_RUN_IDS = 500;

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

      // First private message (usually /start) pairs this bot exclusively to the owner's chat.
      if (!channel.chat_id) {
        if (message.chatType !== "private") {
          yield* bots
            .advanceTelegramUpdateOffset({ botId, lastUpdateId: message.updateId })
            .pipe(Effect.ignore);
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
        if (/^\/start(?:\s|$)/i.test(message.text)) return;
      } else if (channel.chat_id !== message.chatId) {
        // Security invariant: ignore messages from any chat other than the paired owner chat.
        yield* bots
          .advanceTelegramUpdateOffset({ botId, lastUpdateId: message.updateId })
          .pipe(Effect.ignore);
        return;
      } else {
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
        if (replyText.length === 0) return;
      }

      if (shouldSendTelegram && channel && channel.chat_id) {
        yield* telegramSendMessage({
          token: channel.bot_token,
          chatId: channel.chat_id,
          text: replyText,
        }).pipe(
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

    // Forward completed bot runs back to their paired Telegram chats.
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
  });

  return { start };
});
