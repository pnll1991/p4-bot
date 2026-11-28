import * as Schema from "effect/Schema";

import {
  BotId,
  CommandId,
  ForwardCompatibleArray,
  IsoDateTime,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { ModelSelection } from "./modelSelection.ts";
import { ProviderInteractionMode, RuntimeMode } from "./providerPolicy.ts";

export const BOT_NAME_MAX_LENGTH = 64;
export const BOT_PERSONA_MAX_LENGTH = 4000;
export const BOT_NOTES_MAX_LENGTH = 8000;
export const BOT_MCP_MAX_SERVERS = 12;

export const BotMcpServerKind = Schema.Literals(["composio", "http"]);
export type BotMcpServerKind = typeof BotMcpServerKind.Type;

export const BotMcpServer = Schema.Struct({
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  kind: BotMcpServerKind,
  url: TrimmedNonEmptyString.check(Schema.isMaxLength(1024)),
  /** HTTP header carrying the auth credential (defaults to `x-api-key` for Composio, `Authorization` for HTTP). */
  authHeaderName: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(64))),
  /** Secrets stay on the server; clients only see whether one is stored. */
  hasAuthToken: Schema.optional(Schema.Boolean),
  enabled: Schema.Boolean,
});
export type BotMcpServer = typeof BotMcpServer.Type;

export const BotMcpServerInput = Schema.Struct({
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  kind: BotMcpServerKind,
  url: TrimmedNonEmptyString.check(Schema.isMaxLength(1024)),
  authHeaderName: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(64)))),
  /** Omitted preserves the stored secret; empty string or null clears it. */
  authToken: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(4096)))),
  enabled: Schema.Boolean,
});
export type BotMcpServerInput = typeof BotMcpServerInput.Type;

export const BOT_AVATAR_IDS = [
  "mouse",
  "raccoon",
  "grok",
  "cat",
  "owl",
  "fox",
  "octo",
  "ghost",
  "bear",
  "frog",
  "duck",
  "alien",
] as const;
export const BotAvatarId = Schema.Literals(BOT_AVATAR_IDS);
export type BotAvatarId = typeof BotAvatarId.Type;

const BotName = TrimmedNonEmptyString.check(Schema.isMaxLength(BOT_NAME_MAX_LENGTH));
const BotPersona = Schema.String.check(Schema.isMaxLength(BOT_PERSONA_MAX_LENGTH)).annotate({
  description: "Who the bot is and what it does.",
});
export const BotNotes = Schema.String.check(Schema.isMaxLength(BOT_NOTES_MAX_LENGTH)).annotate({
  description: "The bot's own memory, kept current by the bot.",
});

/**
 * A named, long-lived assistant with one home thread. Every wake is a queued message into that
 * thread; schedules and webhooks that wake it are scheduled tasks carrying this bot's `botId`.
 */
export const Bot = Schema.Struct({
  id: BotId,
  name: BotName,
  persona: BotPersona,
  notes: BotNotes,
  avatar: Schema.optional(Schema.NullOr(BotAvatarId)),
  mcpServers: Schema.optional(ForwardCompatibleArray(BotMcpServer)),
  /** The home thread; bound by the first wake and cleared when that thread is deleted. */
  threadId: Schema.NullOr(ThreadId),
  modelSelection: ModelSelection,
  runtimeMode: RuntimeMode,
  interactionMode: ProviderInteractionMode,
  /** Off pauses the bot: its triggers do nothing and the owner cannot wake it until resumed. */
  enabled: Schema.Boolean,
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  lastWokeAt: Schema.NullOr(IsoDateTime),
});
export type Bot = typeof Bot.Type;

export const BotListInput = Schema.Struct({});
export type BotListInput = typeof BotListInput.Type;

export const BotListResult = Schema.Struct({
  bots: ForwardCompatibleArray(Bot),
});
export type BotListResult = typeof BotListResult.Type;

export const BotUpsertInput = Schema.Struct({
  /** Omitted creates a bot. */
  id: Schema.optional(BotId),
  /** Idempotency key for creates. */
  commandId: Schema.optional(CommandId),
  name: BotName,
  persona: BotPersona,
  /** Omitted keeps the stored notes. */
  notes: Schema.optional(BotNotes),
  /** Omitted keeps the stored avatar. */
  avatar: Schema.optional(Schema.NullOr(BotAvatarId)),
  /** Omitted keeps the stored MCP servers. */
  mcpServers: Schema.optional(
    Schema.Array(BotMcpServerInput).check(Schema.isMaxLength(BOT_MCP_MAX_SERVERS)),
  ),
  modelSelection: ModelSelection,
  runtimeMode: RuntimeMode,
  interactionMode: ProviderInteractionMode,
  enabled: Schema.Boolean,
});
export type BotUpsertInput = typeof BotUpsertInput.Type;

export const BotSetEnabledInput = Schema.Struct({
  id: BotId,
  enabled: Schema.Boolean,
});
export type BotSetEnabledInput = typeof BotSetEnabledInput.Type;

export const BotDeleteInput = Schema.Struct({
  id: BotId,
});
export type BotDeleteInput = typeof BotDeleteInput.Type;

/** The owner opens the bot's chat. With no prompt the bot introduces itself and asks what to do. */
export const BotWakeInput = Schema.Struct({
  id: BotId,
  prompt: Schema.optional(Schema.String),
});
export type BotWakeInput = typeof BotWakeInput.Type;

export const BotMutationResult = Schema.Struct({
  bot: Bot,
});
export type BotMutationResult = typeof BotMutationResult.Type;

export const BotDeleteResult = Schema.Struct({
  id: BotId,
});
export type BotDeleteResult = typeof BotDeleteResult.Type;

export const BotWakeResult = Schema.Struct({
  bot: Bot,
  threadId: ThreadId,
});
export type BotWakeResult = typeof BotWakeResult.Type;

export const BotTestMcpServerInput = Schema.Struct({
  /** When testing an already-saved integration without re-entering its token. */
  botId: Schema.optional(BotId),
  serverId: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(64))),
  kind: BotMcpServerKind,
  url: TrimmedNonEmptyString.check(Schema.isMaxLength(1024)),
  authHeaderName: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(64)))),
  authToken: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(4096)))),
});
export type BotTestMcpServerInput = typeof BotTestMcpServerInput.Type;

export const BotTestMcpServerResult = Schema.Struct({
  toolCount: Schema.Int,
  toolNames: Schema.Array(Schema.String),
});
export type BotTestMcpServerResult = typeof BotTestMcpServerResult.Type;

export class BotError extends Schema.TaggedError<BotError>()("BotError", {
  message: Schema.String,
  botId: Schema.optional(BotId),
  cause: Schema.optional(Schema.Defect()),
}) {}
