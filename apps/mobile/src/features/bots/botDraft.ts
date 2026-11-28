import { msg } from "gt-react-native";
import {
  BOT_NAME_MAX_LENGTH,
  BOT_NOTES_MAX_LENGTH,
  BOT_PERSONA_MAX_LENGTH,
  type Bot,
  type BotUpsertInput,
  type ModelSelection,
  type ProjectId,
  type ScheduledTask,
} from "@t3tools/contracts";

import { m, type MessageResolver } from "../../i18n/messages";
import { relativeTime } from "../../lib/time";

export type BotDraft = {
  readonly bot: Bot | null;
  readonly name: string;
  readonly persona: string;
  readonly notes: string;
  readonly projectId: ProjectId | null;
  readonly modelSelection: ModelSelection | null;
  readonly enabled: boolean;
};

export function createBotDraft(
  projectId: ProjectId | null,
  modelSelection: ModelSelection | null,
): BotDraft {
  return { bot: null, name: "", persona: "", notes: "", projectId, modelSelection, enabled: true };
}

export function editBotDraft(bot: Bot): BotDraft {
  return {
    bot,
    name: bot.name,
    persona: bot.persona,
    notes: bot.notes,
    projectId: bot.projectId,
    modelSelection: bot.modelSelection,
    enabled: bot.enabled,
  };
}

function sameModel(left: ModelSelection | null, right: ModelSelection | null): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function botDraftHasChanges(initial: BotDraft, current: BotDraft): boolean {
  return (
    initial.name !== current.name ||
    initial.persona !== current.persona ||
    initial.notes !== current.notes ||
    initial.projectId !== current.projectId ||
    initial.enabled !== current.enabled ||
    !sameModel(initial.modelSelection, current.modelSelection)
  );
}

export type BotDraftProblem = "name" | "project" | "model" | "tooLong";

/** The first reason the draft cannot be saved, or null when it can. */
export function botDraftProblem(draft: BotDraft): BotDraftProblem | null {
  const name = draft.name.trim();
  if (name.length === 0) return "name";
  if (
    name.length > BOT_NAME_MAX_LENGTH ||
    draft.persona.length > BOT_PERSONA_MAX_LENGTH ||
    draft.notes.length > BOT_NOTES_MAX_LENGTH
  ) {
    return "tooLong";
  }
  if (draft.projectId === null) return "project";
  if (draft.modelSelection === null) return "model";
  return null;
}

/**
 * The save input, or null while the draft is incomplete. An edit keeps the bot's workspace and
 * modes, and sends notes only when the owner changed them, so a bot's own newer notes survive.
 */
export function botUpsertInput(
  draft: BotDraft,
  modelSelection: ModelSelection | null = draft.modelSelection,
): BotUpsertInput | null {
  if (botDraftProblem(draft) !== null || draft.projectId === null || modelSelection === null) {
    return null;
  }
  const { bot } = draft;
  return {
    ...(bot ? { id: bot.id } : {}),
    name: draft.name.trim(),
    persona: draft.persona,
    ...(bot === null || draft.notes !== bot.notes ? { notes: draft.notes } : {}),
    projectId: draft.projectId,
    workspaceStrategy: bot?.workspaceStrategy ?? { type: "root" },
    modelSelection,
    runtimeMode: bot?.runtimeMode ?? "full-access",
    interactionMode: bot?.interactionMode ?? "default",
    enabled: draft.enabled,
  };
}

/** Paused, else when it last woke, else that it never has. */
export function botStatusLine(
  bot: Pick<Bot, "enabled" | "lastWokeAt">,
  now: number,
  resolve: MessageResolver = m,
): string {
  if (!bot.enabled) return resolve(msg("Paused"));
  if (bot.lastWokeAt === null) return resolve(msg("Never woken"));
  return resolve(msg("Woke {time} ago", { time: relativeTime(bot.lastWokeAt, now, resolve) }));
}

/** Scheduled tasks that are not a bot's triggers: the plain scheduled-tasks list shows only these. */
export function isUnownedScheduledTask(task: Pick<ScheduledTask, "botId">): boolean {
  return task.botId === undefined;
}

export function botTriggers<T extends Pick<ScheduledTask, "botId">>(
  tasks: ReadonlyArray<T>,
  botId: Bot["id"],
): T[] {
  return tasks.filter((task) => task.botId === botId);
}
