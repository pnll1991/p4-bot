import { msg } from "gt-react-native";
import {
  BOT_AVATAR_IDS,
  BOT_NAME_MAX_LENGTH,
  BOT_NOTES_MAX_LENGTH,
  BOT_PERSONA_MAX_LENGTH,
  isBotAvatarImage,
  type Bot,
  type BotAvatarId,
  type BotAvatarValue,
  type BotUpsertInput,
  type ModelSelection,
  type ScheduledTask,
} from "@t3tools/contracts";

import { m, type MessageResolver } from "../../i18n/messages";
import { relativeTime } from "../../lib/time";

/* oxlint-disable t3code/no-untranslated-copy -- mascot proper names */
export const BOT_AVATAR_META: Record<
  BotAvatarId,
  { readonly emoji: string; readonly label: string }
> = {
  mouse: { emoji: "🐭", label: "Mouse" },
  raccoon: { emoji: "🦝", label: "Raccoon" },
  grok: { emoji: "🪐", label: "Orbit" },
  cat: { emoji: "🐱", label: "Cat" },
  owl: { emoji: "🦉", label: "Owl" },
  fox: { emoji: "🦊", label: "Fox" },
  octo: { emoji: "🐙", label: "Octopus" },
  ghost: { emoji: "👻", label: "Ghost" },
  bear: { emoji: "🐻", label: "Bear" },
  frog: { emoji: "🐸", label: "Frog" },
  duck: { emoji: "🦆", label: "Duck" },
  alien: { emoji: "👾", label: "Alien" },
};
/* oxlint-enable t3code/no-untranslated-copy */

export function resolveMobileBotAvatar(
  avatar: BotAvatarValue | null | undefined,
  seed: string,
): BotAvatarValue {
  if (avatar != null) return avatar;
  let hash = 2166136261;
  for (const ch of seed) {
    hash ^= ch.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return BOT_AVATAR_IDS[(hash >>> 0) % BOT_AVATAR_IDS.length] ?? "mouse";
}

export function mobileBotAvatarMeta(
  avatar: BotAvatarValue,
  customLabel = "",
): {
  readonly emoji: string;
  readonly label: string;
} {
  if (isBotAvatarImage(avatar)) {
    return { emoji: "🖼️", label: customLabel };
  }
  return BOT_AVATAR_META[avatar];
}

export type BotDraft = {
  readonly bot: Bot | null;
  readonly name: string;
  readonly persona: string;
  readonly notes: string;
  readonly avatar: BotAvatarValue;
  readonly modelSelection: ModelSelection | null;
  readonly enabled: boolean;
};

export function createBotDraft(modelSelection: ModelSelection | null): BotDraft {
  return {
    bot: null,
    name: "",
    persona: "",
    notes: "",
    avatar: "mouse",
    modelSelection,
    enabled: true,
  };
}

export function editBotDraft(bot: Bot): BotDraft {
  return {
    bot,
    name: bot.name,
    persona: bot.persona,
    notes: bot.notes,
    avatar: resolveMobileBotAvatar(bot.avatar, bot.id),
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
    initial.avatar !== current.avatar ||
    initial.enabled !== current.enabled ||
    !sameModel(initial.modelSelection, current.modelSelection)
  );
}

export type BotDraftProblem = "name" | "model" | "tooLong";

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
  if (draft.modelSelection === null) return "model";
  return null;
}

/**
 * The save input, or null while the draft is incomplete. An edit keeps the bot's modes, and sends
 * notes only when the owner changed them, so a bot's own newer notes survive.
 */
export function botUpsertInput(
  draft: BotDraft,
  modelSelection: ModelSelection | null = draft.modelSelection,
): BotUpsertInput | null {
  if (botDraftProblem(draft) !== null || modelSelection === null) {
    return null;
  }
  const { bot } = draft;
  return {
    ...(bot ? { id: bot.id } : {}),
    name: draft.name.trim(),
    persona: draft.persona,
    ...(bot === null || draft.notes !== bot.notes ? { notes: draft.notes } : {}),
    avatar: draft.avatar,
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
