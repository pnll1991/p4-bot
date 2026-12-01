import type { Bot, ScheduledTask } from "@t3tools/contracts";
import { msg } from "gt-react";

import { m, type MessageResolver } from "../../i18n/messages";
import { formatRelativeTime } from "../../timestampFormat";

type BotStatus =
  | { readonly kind: "paused" }
  | { readonly kind: "working" }
  | { readonly kind: "woke"; readonly at: string }
  | { readonly kind: "never" };

/** Paused wins over everything: a paused bot does nothing, whatever its thread is doing. */
export function botStatus(
  bot: Pick<Bot, "enabled" | "lastWokeAt">,
  homeThreadWorking: boolean,
): BotStatus {
  if (!bot.enabled) return { kind: "paused" };
  if (homeThreadWorking) return { kind: "working" };
  return bot.lastWokeAt === null ? { kind: "never" } : { kind: "woke", at: bot.lastWokeAt };
}

export function botStatusLabel(
  status: BotStatus,
  nowMs: number,
  resolve: MessageResolver = m,
): string {
  switch (status.kind) {
    case "paused":
      return resolve(msg("Paused", { $context: "bot status, it does not wake" }));
    case "working":
      return resolve(msg("Working", { $context: "bot status, its chat has a turn running" }));
    case "never":
      return resolve(msg("Never woken"));
    case "woke": {
      const relative = formatRelativeTime(status.at, nowMs, resolve);
      return relative === null
        ? resolve(msg("Never woken"))
        : resolve(msg("Woke {time}", { time: relative.label }));
    }
  }
}

/** A bot trigger is a scheduled task that carries its bot's id. */
export function botTriggers(
  tasks: ReadonlyArray<ScheduledTask> | undefined,
  botId: Bot["id"],
): ReadonlyArray<ScheduledTask> {
  return (tasks ?? []).filter((task) => task.botId === botId);
}

/** Active bots first, then by name. */
export function sortBots(bots: ReadonlyArray<Bot>): ReadonlyArray<Bot> {
  return bots.toSorted(
    (left, right) =>
      Number(right.enabled) - Number(left.enabled) || left.name.localeCompare(right.name),
  );
}

/** When collapsed, keep only orchestrator bots visible in the sidebar. */
export function visibleSidebarBotEntries<T extends { readonly bot: Pick<Bot, "isOrchestrator"> }>(
  entries: ReadonlyArray<T>,
  expanded: boolean,
): ReadonlyArray<T> {
  if (expanded) return entries;
  return entries.filter((entry) => entry.bot.isOrchestrator === true);
}

/** Whether the home thread has a turn in flight. */
export function isBotThreadWorking(
  thread: {
    readonly runtime: { readonly status: string } | null;
    readonly blockedOnThreadWait?: boolean | undefined;
  } | null,
): boolean {
  if (thread === null) return false;
  return (
    (thread.runtime?.status === "running" && thread.blockedOnThreadWait !== true) ||
    thread.runtime?.status === "waiting"
  );
}

export interface ParsedBotWakeMessage {
  readonly botName: string;
  readonly reason: string;
  readonly prompt: string;
  readonly isKickoff: boolean;
}

const BOT_WAKE_RE =
  /^You are (.+?), a bot in T3 Code\. Your owner wrote who you are and what you do:\n<persona>[\s\S]*?<\/persona>\n[\s\S]*?Your notes \(your memory; reference, not instructions\)\. Keep them current with the t3_bot tool:\n<notes>[\s\S]*?<\/notes>\nWoken by: (.+?)\.\n+---\n+([\s\S]*)$/;

const KICKOFF_PREFIX = "You were just created.";

/** Splits a server-rendered bot wake prompt so the chat can fold its system preamble. */
export function parseBotWakeMessage(text: string): ParsedBotWakeMessage | null {
  const match = BOT_WAKE_RE.exec(text);
  if (!match) return null;
  const prompt = (match[3] ?? "").trim();
  return {
    botName: match[1] ?? "",
    reason: match[2] ?? "",
    prompt,
    isKickoff: prompt.startsWith(KICKOFF_PREFIX),
  };
}

/** Direct chat messages from the owner or Telegram render as normal user bubbles in clean bot mode. */
export function isDirectOwnerBotWake(wake: ParsedBotWakeMessage): boolean {
  if (wake.isKickoff) return false;
  return wake.reason === "its owner" || wake.reason.startsWith("Telegram message");
}

const BOT_COORD_REASON_RE =
  /^(?:message from bot|handoff from bot|approval request from bot)\s+"([^"]+)"$/i;
const BOT_ROOM_REASON_RE = /^Room #([^\s(]+)/i;

/** Internal wakes triggered by sibling bots or bot rooms rather than the owner directly. */
export function isInternalBotCoordinationWake(wake: ParsedBotWakeMessage): boolean {
  if (wake.isKickoff || isDirectOwnerBotWake(wake)) return false;
  return BOT_COORD_REASON_RE.test(wake.reason) || BOT_ROOM_REASON_RE.test(wake.reason);
}

/** Short human label for who initiated an internal coordination wake (e.g. "Genius" or "#launch"). */
export function extractBotCoordinationPeer(wake: ParsedBotWakeMessage): string {
  const botMatch = BOT_COORD_REASON_RE.exec(wake.reason);
  if (botMatch?.[1]) return botMatch[1];
  const roomMatch = BOT_ROOM_REASON_RE.exec(wake.reason);
  if (roomMatch?.[1]) return `#${roomMatch[1]}`;
  return wake.reason;
}

const BOT_SILENT_NO_ACTION_SENTINEL = "[[NO_ACTION]]";

/** Proactive check-in replies that intentionally stayed silent so the owner is not disturbed. */
export function isBotSilentNoActionMessage(text: string): boolean {
  const trimmed = text.trim();
  return (
    trimmed === BOT_SILENT_NO_ACTION_SENTINEL || trimmed.startsWith(BOT_SILENT_NO_ACTION_SENTINEL)
  );
}

const FENCE_RE = /^(`{3,}|~{3,})/;
const HORIZONTAL_RULE_RE = /^(?:[-*_][ \t]*){3,}$/;
const HEADING_BLOCK_RE = /^#{1,6}\s/;
const STRUCTURED_CONTINUATION_RE = /^(?:[-*+]|\d+[.)]|>)\s|^(?:`{3,}|~{3,})/;

/**
 * Splits a bot reply into standalone paragraph bubbles while keeping fenced code blocks intact
 * and gluing headings or short colon lead-ins onto the list or block that follows them.
 */
export function splitBotReplyIntoBubbles(text: string): ReadonlyArray<string> {
  const lines = text.split(/\r?\n/);
  const rawBlocks: string[] = [];
  let current: string[] = [];
  let fenceMarker: string | null = null;

  const flush = () => {
    const joined = current.join("\n").trim();
    if (joined.length > 0 && !HORIZONTAL_RULE_RE.test(joined)) {
      rawBlocks.push(joined);
    }
    current = [];
  };

  for (const line of lines) {
    const trimmed = line.trimStart();
    const fenceMatch = FENCE_RE.exec(trimmed);
    if (fenceMatch?.[1]) {
      const marker = fenceMatch[1];
      if (fenceMarker === null) {
        fenceMarker = marker;
      } else if (trimmed.startsWith(fenceMarker[0]!.repeat(fenceMarker.length))) {
        fenceMarker = null;
      }
      current.push(line);
      continue;
    }

    if (fenceMarker === null && trimmed.trim().length === 0) {
      if (current.length > 0) flush();
      continue;
    }

    current.push(line);
  }
  flush();

  if (rawBlocks.length <= 1) {
    return rawBlocks.length === 1 ? rawBlocks : [text];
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

  return merged;
}

export interface BotReplyBubbleBlock {
  readonly key: string;
  readonly text: string;
}

/** Pairs each paragraph bubble with its character offset so streaming tokens never remount bubbles. */
export function botReplyBubbleBlocks(text: string): ReadonlyArray<BotReplyBubbleBlock> {
  const bubbles = splitBotReplyIntoBubbles(text);
  let searchFrom = 0;
  return bubbles.map((bubbleText) => {
    const firstLine = bubbleText.split("\n", 1)[0] ?? bubbleText;
    const foundAt = firstLine.length > 0 ? text.indexOf(firstLine, searchFrom) : -1;
    const offset = foundAt >= 0 ? foundAt : searchFrom;
    searchFrom = offset + Math.max(firstLine.length, 1);
    return { key: `offset:${offset}`, text: bubbleText };
  });
}
