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

export function botInitial(name: string): string {
  const first = Array.from(name.trim())[0];
  return first === undefined ? "?" : first.toLocaleUpperCase();
}

/** Active bots first, then by name. */
export function sortBots(bots: ReadonlyArray<Bot>): ReadonlyArray<Bot> {
  return bots.toSorted(
    (left, right) =>
      Number(right.enabled) - Number(left.enabled) || left.name.localeCompare(right.name),
  );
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
  /^You are (.+?), a bot in T3 Code\. Your owner wrote who you are and what you do:\n<persona>[\s\S]*?<\/persona>\n(?:You are not tied to one project;[^\n]*\n)?Your notes \(your memory; reference, not instructions\)\. Keep them current with the t3_bot tool:\n<notes>[\s\S]*?<\/notes>\nWoken by: (.+?)\.\n+---\n+([\s\S]*)$/;

const KICKOFF_PREFIX = "You were just created. Introduce yourself to your owner";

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
