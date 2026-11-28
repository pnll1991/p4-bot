import type { Bot, EnvironmentId, ProjectId, ScheduledTask } from "@t3tools/contracts";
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

/** The projects a bot can live in: open ones of the environment, pinned first. */
export function botProjectChoices<
  TProject extends {
    readonly environmentId: EnvironmentId;
    readonly id: ProjectId;
    readonly pinnedAt?: string | null | undefined;
    readonly archivedAt?: string | null | undefined;
  },
>(
  projects: ReadonlyArray<TProject>,
  environmentId: EnvironmentId,
  keepId?: ProjectId,
): ReadonlyArray<TProject> {
  return projects
    .filter(
      (project) =>
        project.environmentId === environmentId &&
        (project.archivedAt == null || project.id === keepId),
    )
    .toSorted((left, right) => Number(right.pinnedAt != null) - Number(left.pinnedAt != null));
}
