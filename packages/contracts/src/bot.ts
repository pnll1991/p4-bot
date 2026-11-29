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
const BOT_COMPOSIO_MAX_TOOLKITS = 40;

const BotComposioToolkitSlug = TrimmedNonEmptyString.check(Schema.isMaxLength(64));

export const BotComposioConfig = Schema.Struct({
  configured: Schema.Boolean,
  url: TrimmedNonEmptyString.check(Schema.isMaxLength(1024)),
  authHeaderName: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(64))),
  /** True when the saved credential supports listing & linking apps via Composio's Tool Router API. */
  supportsAppManagement: Schema.Boolean,
});
export type BotComposioConfig = typeof BotComposioConfig.Type;

export const BotSetComposioConfigInput = Schema.Struct({
  url: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(1024))),
  authHeaderName: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(64)))),
  /** Omitted keeps the stored key; null or empty string clears it. */
  apiKey: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(4096)))),
});
export type BotSetComposioConfigInput = typeof BotSetComposioConfigInput.Type;

export const BotComposioApp = Schema.Struct({
  slug: BotComposioToolkitSlug,
  status: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  connectedAccountId: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(128))),
  isActive: Schema.Boolean,
});
export type BotComposioApp = typeof BotComposioApp.Type;

export const BotListComposioAppsInput = Schema.Struct({});
export type BotListComposioAppsInput = typeof BotListComposioAppsInput.Type;

export const BotListComposioAppsResult = Schema.Struct({
  supported: Schema.Boolean,
  apps: Schema.Array(BotComposioApp),
});
export type BotListComposioAppsResult = typeof BotListComposioAppsResult.Type;

export const BotConnectComposioAppInput = Schema.Struct({
  toolkit: BotComposioToolkitSlug,
});
export type BotConnectComposioAppInput = typeof BotConnectComposioAppInput.Type;

export const BotConnectComposioAppResult = Schema.Struct({
  toolkit: BotComposioToolkitSlug,
  connectedAccountId: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(128))),
  redirectUrl: TrimmedNonEmptyString.check(Schema.isMaxLength(4096)),
});
export type BotConnectComposioAppResult = typeof BotConnectComposioAppResult.Type;

export const BotDisconnectComposioAppInput = Schema.Struct({
  connectedAccountId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
});
export type BotDisconnectComposioAppInput = typeof BotDisconnectComposioAppInput.Type;

export const BotDisconnectComposioAppResult = Schema.Struct({
  connectedAccountId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
});
export type BotDisconnectComposioAppResult = typeof BotDisconnectComposioAppResult.Type;

export const BotOutboundWebhookFormat = Schema.Literals(["auto", "slack", "discord", "json"]);
export type BotOutboundWebhookFormat = typeof BotOutboundWebhookFormat.Type;

export const BotOutboundWebhookResolvedFormat = Schema.Literals(["slack", "discord", "json"]);
export type BotOutboundWebhookResolvedFormat = typeof BotOutboundWebhookResolvedFormat.Type;

export const BotOutboundWebhook = Schema.Struct({
  enabled: Schema.Boolean,
  format: BotOutboundWebhookFormat,
  hasUrl: Schema.Boolean,
  hostLabel: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(256))),
  notifyOnWakes: Schema.Boolean,
});
export type BotOutboundWebhook = typeof BotOutboundWebhook.Type;

export const BotSetOutboundWebhookInput = Schema.Struct({
  botId: BotId,
  /** Omitted keeps the stored webhook URL; null or empty string removes the outbound webhook. */
  url: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(2048)))),
  format: BotOutboundWebhookFormat,
  enabled: Schema.Boolean,
  notifyOnWakes: Schema.Boolean,
});
export type BotSetOutboundWebhookInput = typeof BotSetOutboundWebhookInput.Type;

export const BotTestOutboundWebhookInput = Schema.Struct({
  botId: BotId,
  url: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(2048)))),
  format: BotOutboundWebhookFormat,
});
export type BotTestOutboundWebhookInput = typeof BotTestOutboundWebhookInput.Type;

export const BotTestOutboundWebhookResult = Schema.Struct({
  formatUsed: BotOutboundWebhookResolvedFormat,
  statusCode: Schema.Int,
});
export type BotTestOutboundWebhookResult = typeof BotTestOutboundWebhookResult.Type;

export const BotTelegramChannel = Schema.Struct({
  enabled: Schema.Boolean,
  hasBotToken: Schema.Boolean,
  botUsername: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(64))),
  chatId: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(64))),
  chatLabel: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(128))),
  notifyOnWakes: Schema.Boolean,
});
export type BotTelegramChannel = typeof BotTelegramChannel.Type;

export const BotSetTelegramChannelInput = Schema.Struct({
  botId: BotId,
  /** Omitted keeps the stored token; null or empty string disconnects Telegram from this bot. */
  botToken: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(512)))),
  /** Omitted keeps the stored chat; null or empty string clears pairing so the next /start pairs. */
  chatId: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(64)))),
  enabled: Schema.Boolean,
  notifyOnWakes: Schema.Boolean,
});
export type BotSetTelegramChannelInput = typeof BotSetTelegramChannelInput.Type;

export const BotTestTelegramChannelInput = Schema.Struct({
  botId: BotId,
  botToken: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(512)))),
  chatId: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(64)))),
});
export type BotTestTelegramChannelInput = typeof BotTestTelegramChannelInput.Type;

export const BotTestTelegramChannelResult = Schema.Struct({
  botUsername: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  messageSent: Schema.Boolean,
});
export type BotTestTelegramChannelResult = typeof BotTestTelegramChannelResult.Type;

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
  /** Uses the shared account-level Composio key configured on this server. */
  composioEnabled: Schema.optional(Schema.Boolean),
  /** Optional toolkit slug allowlist (e.g. ["gmail", "slack"]); omitted or empty allows all apps. */
  composioToolkits: Schema.optional(
    Schema.Array(BotComposioToolkitSlug).check(Schema.isMaxLength(BOT_COMPOSIO_MAX_TOOLKITS)),
  ),
  /** Optional 2-way Telegram bot channel bound to this bot. */
  telegram: Schema.optional(BotTelegramChannel),
  /** Optional outbound notification webhook (Slack, Discord, or generic JSON). */
  outboundWebhook: Schema.optional(BotOutboundWebhook),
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
  composio: Schema.optional(BotComposioConfig),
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
  /** Omitted keeps the stored shared Composio toggle. */
  composioEnabled: Schema.optional(Schema.Boolean),
  /** Omitted keeps the stored toolkit allowlist; empty array allows all apps. */
  composioToolkits: Schema.optional(
    Schema.Array(BotComposioToolkitSlug).check(Schema.isMaxLength(BOT_COMPOSIO_MAX_TOOLKITS)),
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
  /** When true, falls back to the shared account-level Composio key if `authToken` is omitted. */
  useSharedComposio: Schema.optional(Schema.Boolean),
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
