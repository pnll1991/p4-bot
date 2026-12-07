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
export const BOT_SKILLS_MAX_COUNT = 24;
export const BOT_SKILL_NAME_MAX_LENGTH = 80;
export const BOT_SKILL_DESCRIPTION_MAX_LENGTH = 300;
export const BOT_SKILL_CONTENT_MAX_LENGTH = 32_000;
export const BOT_DOCS_MAX_COUNT = 100;
export const BOT_DOC_TITLE_MAX_LENGTH = 140;
export const BOT_DOC_CONTENT_MAX_LENGTH = 200_000;
export const BOT_ROOMS_MAX_COUNT = 50;
export const BOT_ROOM_NAME_MAX_LENGTH = 80;
export const BOT_ROOM_TOPIC_MAX_LENGTH = 300;
export const BOT_ROOM_MESSAGE_MAX_LENGTH = 16_000;
export const BOT_AVATAR_IMAGE_MAX_LENGTH = 65_536;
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

const BotSkillId = TrimmedNonEmptyString.check(Schema.isMaxLength(80));
const BotSkillName = TrimmedNonEmptyString.check(Schema.isMaxLength(BOT_SKILL_NAME_MAX_LENGTH));
const BotSkillDescription = Schema.String.check(
  Schema.isMaxLength(BOT_SKILL_DESCRIPTION_MAX_LENGTH),
);
const BotSkillContent = TrimmedNonEmptyString.check(
  Schema.isMaxLength(BOT_SKILL_CONTENT_MAX_LENGTH),
);
const BotSkillSource = TrimmedNonEmptyString.check(Schema.isMaxLength(1024));

/** Lightweight summary broadcast on `Bot` so `bots.subscribe` stays fast without shipping full SKILL.md bodies. */
export const BotSkillSummary = Schema.Struct({
  id: BotSkillId,
  name: BotSkillName,
  description: BotSkillDescription,
  source: Schema.optional(BotSkillSource),
  enabled: Schema.Boolean,
  contentLength: Schema.Int,
});
export type BotSkillSummary = typeof BotSkillSummary.Type;

export const BotSkill = Schema.Struct({
  id: BotSkillId,
  name: BotSkillName,
  description: BotSkillDescription,
  content: BotSkillContent,
  source: Schema.optional(BotSkillSource),
  enabled: Schema.Boolean,
});
export type BotSkill = typeof BotSkill.Type;

export const BotGetSkillInput = Schema.Struct({
  botId: BotId,
  skillId: BotSkillId,
});
export type BotGetSkillInput = typeof BotGetSkillInput.Type;

export const BotGetSkillResult = Schema.Struct({
  skill: BotSkill,
});
export type BotGetSkillResult = typeof BotGetSkillResult.Type;

export const BotUpsertSkillInput = Schema.Struct({
  botId: BotId,
  /** Omitted creates a new skill derived from `name`; provided updates that skill. */
  skillId: Schema.optional(BotSkillId),
  name: BotSkillName,
  description: BotSkillDescription,
  content: BotSkillContent,
  source: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(1024)))),
  enabled: Schema.Boolean,
});
export type BotUpsertSkillInput = typeof BotUpsertSkillInput.Type;

export const BotSetSkillEnabledInput = Schema.Struct({
  botId: BotId,
  skillId: BotSkillId,
  enabled: Schema.Boolean,
});
export type BotSetSkillEnabledInput = typeof BotSetSkillEnabledInput.Type;

export const BotDeleteSkillInput = Schema.Struct({
  botId: BotId,
  skillId: BotSkillId,
});
export type BotDeleteSkillInput = typeof BotDeleteSkillInput.Type;

export const BotFetchSkillSourceInput = Schema.Struct({
  /** GitHub URL, raw SKILL.md URL, skills.sh URL, or `owner/repo[/skill]` shorthand. */
  source: TrimmedNonEmptyString.check(Schema.isMaxLength(1024)),
});
export type BotFetchSkillSourceInput = typeof BotFetchSkillSourceInput.Type;

export const BotFetchSkillSourceResult = Schema.Struct({
  name: BotSkillName,
  description: BotSkillDescription,
  content: BotSkillContent,
  source: BotSkillSource,
});
export type BotFetchSkillSourceResult = typeof BotFetchSkillSourceResult.Type;

export const BotLocalSkill = Schema.Struct({
  id: BotSkillId,
  name: BotSkillName,
  description: BotSkillDescription,
  content: BotSkillContent,
  source: BotSkillSource,
  originLabel: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
});
export type BotLocalSkill = typeof BotLocalSkill.Type;

export const BotListLocalSkillsInput = Schema.Struct({});
export type BotListLocalSkillsInput = typeof BotListLocalSkillsInput.Type;

export const BotListLocalSkillsResult = Schema.Struct({
  skills: Schema.Array(BotLocalSkill),
});
export type BotListLocalSkillsResult = typeof BotListLocalSkillsResult.Type;

export const BotDocId = TrimmedNonEmptyString.check(Schema.isMaxLength(96));
export type BotDocId = typeof BotDocId.Type;
const BotDocTitle = TrimmedNonEmptyString.check(Schema.isMaxLength(BOT_DOC_TITLE_MAX_LENGTH));
const BotDocContent = Schema.String.check(Schema.isMaxLength(BOT_DOC_CONTENT_MAX_LENGTH));

export const BotDocSummary = Schema.Struct({
  id: BotDocId,
  title: BotDocTitle,
  contentLength: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  updatedAt: IsoDateTime,
});
export type BotDocSummary = typeof BotDocSummary.Type;

export const BotDoc = Schema.Struct({
  id: BotDocId,
  title: BotDocTitle,
  content: BotDocContent,
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type BotDoc = typeof BotDoc.Type;

export const BotGetDocInput = Schema.Struct({
  botId: BotId,
  docId: BotDocId,
});
export type BotGetDocInput = typeof BotGetDocInput.Type;

export const BotGetDocResult = Schema.Struct({
  doc: BotDoc,
});
export type BotGetDocResult = typeof BotGetDocResult.Type;

export const BotUpsertDocInput = Schema.Struct({
  botId: BotId,
  /** Omitted creates a new doc derived from `title`; provided updates that doc. */
  docId: Schema.optional(BotDocId),
  title: BotDocTitle,
  content: BotDocContent,
});
export type BotUpsertDocInput = typeof BotUpsertDocInput.Type;

export const BotDeleteDocInput = Schema.Struct({
  botId: BotId,
  docId: BotDocId,
});
export type BotDeleteDocInput = typeof BotDeleteDocInput.Type;

export const BOT_PROACTIVE_INTERVAL_MINUTES = [30, 60, 240, 1440] as const;
export const BotProactiveIntervalMinutes = Schema.Literals(BOT_PROACTIVE_INTERVAL_MINUTES);
export type BotProactiveIntervalMinutes = typeof BotProactiveIntervalMinutes.Type;

export const BotProactiveConfig = Schema.Struct({
  /** When enabled, the bot periodically checks in on open loops and connected tools. */
  enabled: Schema.Boolean,
  /** Check-in cadence in minutes (30 = 30m, 60 = 1h, 240 = 4h, 1440 = daily). */
  intervalMinutes: BotProactiveIntervalMinutes,
  /** Optional local quiet-hours start hour (0-23), e.g. 22 for 22:00. */
  quietStartHour: Schema.optional(
    Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 23 }))),
  ),
  /** Optional local quiet-hours end hour (0-23), e.g. 8 for 08:00. */
  quietEndHour: Schema.optional(
    Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 23 }))),
  ),
  /** Optional custom focus instructions for proactive check-ins. */
  focusPrompt: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(1000)))),
  /** Last time a proactive heartbeat ran for this bot. */
  lastCheckAt: Schema.optional(Schema.NullOr(IsoDateTime)),
});
export type BotProactiveConfig = typeof BotProactiveConfig.Type;

export const BotMeetingProvider = Schema.Literals(["recall", "attendee"]);
export type BotMeetingProvider = typeof BotMeetingProvider.Type;

export const BotMeetingSessionStatus = Schema.Literals([
  "joining",
  "in_call",
  "processing",
  "completed",
  "failed",
  "left",
]);
export type BotMeetingSessionStatus = typeof BotMeetingSessionStatus.Type;

export const BotMeetingConfig = Schema.Struct({
  configured: Schema.Boolean,
  provider: BotMeetingProvider,
  baseUrl: TrimmedNonEmptyString.check(Schema.isMaxLength(1024)),
});
export type BotMeetingConfig = typeof BotMeetingConfig.Type;

export const BotSetMeetingConfigInput = Schema.Struct({
  provider: BotMeetingProvider,
  baseUrl: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(1024))),
  /** Omitted keeps the stored key; null or empty string clears it. */
  apiKey: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(4096)))),
});
export type BotSetMeetingConfigInput = typeof BotSetMeetingConfigInput.Type;

export const BotTestMeetingConfigInput = Schema.Struct({
  provider: BotMeetingProvider,
  baseUrl: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(1024))),
  apiKey: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(4096)))),
});
export type BotTestMeetingConfigInput = typeof BotTestMeetingConfigInput.Type;

export const BotTestMeetingConfigResult = Schema.Struct({
  provider: BotMeetingProvider,
  ok: Schema.Boolean,
});
export type BotTestMeetingConfigResult = typeof BotTestMeetingConfigResult.Type;

export const BotMeetingSession = Schema.Struct({
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  provider: BotMeetingProvider,
  meetCode: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  meetingUrl: TrimmedNonEmptyString.check(Schema.isMaxLength(1024)),
  status: BotMeetingSessionStatus,
  trigger: Schema.Literals(["manual", "desktop"]),
  errorMessage: Schema.optional(Schema.String.check(Schema.isMaxLength(512))),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type BotMeetingSession = typeof BotMeetingSession.Type;

export const BotMeetingChannel = Schema.Struct({
  enabled: Schema.Boolean,
  autoJoinDesktop: Schema.Boolean,
  displayName: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(64))),
  entryMessage: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(300))),
  activeSession: Schema.optional(BotMeetingSession),
  recentSessions: Schema.optional(Schema.Array(BotMeetingSession)),
});
export type BotMeetingChannel = typeof BotMeetingChannel.Type;

export const BotSetMeetingChannelInput = Schema.Struct({
  botId: BotId,
  enabled: Schema.Boolean,
  autoJoinDesktop: Schema.Boolean,
  displayName: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(64)))),
  entryMessage: Schema.optional(Schema.NullOr(Schema.String.check(Schema.isMaxLength(300)))),
});
export type BotSetMeetingChannelInput = typeof BotSetMeetingChannelInput.Type;

export const BotJoinMeetingInput = Schema.Struct({
  botId: BotId,
  /** Full `https://meet.google.com/xxx-yyyy-zzz` URL or `xxx-yyyy-zzz` code. */
  meetingUrl: TrimmedNonEmptyString.check(Schema.isMaxLength(1024)),
});
export type BotJoinMeetingInput = typeof BotJoinMeetingInput.Type;

export const BotLeaveMeetingInput = Schema.Struct({
  botId: BotId,
  sessionId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
});
export type BotLeaveMeetingInput = typeof BotLeaveMeetingInput.Type;

export const BotTelegramChannel = Schema.Struct({
  enabled: Schema.Boolean,
  hasBotToken: Schema.Boolean,
  botUsername: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(64))),
  chatId: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(64))),
  chatLabel: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(128))),
  pairingCode: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(32))),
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

export const BotAvatarImageUrl = Schema.String.check(
  Schema.isMaxLength(BOT_AVATAR_IMAGE_MAX_LENGTH),
  Schema.isPattern(/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/),
);
export type BotAvatarImageUrl = typeof BotAvatarImageUrl.Type;

export const BotAvatarValue = Schema.Union([BotAvatarId, BotAvatarImageUrl]);
export type BotAvatarValue = typeof BotAvatarValue.Type;

export function isBotAvatarImage(
  avatar: BotAvatarValue | null | undefined,
): avatar is BotAvatarImageUrl {
  return typeof avatar === "string" && avatar.startsWith("data:image/");
}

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
  avatar: Schema.optional(Schema.NullOr(BotAvatarValue)),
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
  /** Reusable skills installed individually on this bot. */
  skills: Schema.optional(ForwardCompatibleArray(BotSkillSummary)),
  /** Named Markdown knowledge-base documents owned by this bot. */
  docs: Schema.optional(ForwardCompatibleArray(BotDocSummary)),
  /** Optional Google Meet bot settings and active/recent sessions. */
  meeting: Schema.optional(BotMeetingChannel),
  /** Optional autonomous proactive check-in (heartbeat) settings. */
  proactive: Schema.optional(BotProactiveConfig),
  /** The home thread; bound by the first wake and cleared when that thread is deleted. */
  threadId: Schema.NullOr(ThreadId),
  modelSelection: ModelSelection,
  runtimeMode: RuntimeMode,
  interactionMode: ProviderInteractionMode,
  /** Off pauses the bot: its triggers do nothing and the owner cannot wake it until resumed. */
  enabled: Schema.Boolean,
  /** Marks this bot as the Chief Orchestrator (at most one bot per server). */
  isOrchestrator: Schema.optional(Schema.Boolean),
  /** When this Chief Orchestrator has auto-approve enabled, subordinate bots inherit full approval automatically. */
  orchestratorAutoApprove: Schema.optional(Schema.Boolean),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  lastWokeAt: Schema.NullOr(IsoDateTime),
});
export type Bot = typeof Bot.Type;

export const BotRoomId = TrimmedNonEmptyString.check(Schema.isMaxLength(80));
export type BotRoomId = typeof BotRoomId.Type;

export const BotRoomMessageId = TrimmedNonEmptyString.check(Schema.isMaxLength(80));
export type BotRoomMessageId = typeof BotRoomMessageId.Type;

export const BotRoomSenderKind = Schema.Literals(["owner", "bot"]);
export type BotRoomSenderKind = typeof BotRoomSenderKind.Type;

export const BotRoom = Schema.Struct({
  id: BotRoomId,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(BOT_ROOM_NAME_MAX_LENGTH)),
  topic: Schema.String.check(Schema.isMaxLength(BOT_ROOM_TOPIC_MAX_LENGTH)),
  memberBotIds: Schema.Array(BotId),
  messageCount: Schema.Int,
  lastMessageAt: Schema.NullOr(IsoDateTime),
  lastMessagePreview: Schema.optional(Schema.String),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type BotRoom = typeof BotRoom.Type;

export const BotRoomMessage = Schema.Struct({
  id: BotRoomMessageId,
  roomId: BotRoomId,
  senderKind: BotRoomSenderKind,
  senderBotId: Schema.NullOr(BotId),
  senderName: TrimmedNonEmptyString.check(Schema.isMaxLength(BOT_NAME_MAX_LENGTH)),
  body: Schema.String.check(Schema.isMaxLength(BOT_ROOM_MESSAGE_MAX_LENGTH)),
  createdAt: IsoDateTime,
});
export type BotRoomMessage = typeof BotRoomMessage.Type;

export const BotUpsertRoomInput = Schema.Struct({
  id: Schema.optional(BotRoomId),
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(BOT_ROOM_NAME_MAX_LENGTH)),
  topic: Schema.optional(Schema.String.check(Schema.isMaxLength(BOT_ROOM_TOPIC_MAX_LENGTH))),
  memberBotIds: Schema.Array(BotId),
});
export type BotUpsertRoomInput = typeof BotUpsertRoomInput.Type;

export const BotRoomMutationResult = Schema.Struct({
  room: BotRoom,
});
export type BotRoomMutationResult = typeof BotRoomMutationResult.Type;

export const BotDeleteRoomInput = Schema.Struct({
  roomId: BotRoomId,
});
export type BotDeleteRoomInput = typeof BotDeleteRoomInput.Type;

export const BotDeleteRoomResult = Schema.Struct({
  roomId: BotRoomId,
});
export type BotDeleteRoomResult = typeof BotDeleteRoomResult.Type;

export const BotGetRoomMessagesInput = Schema.Struct({
  roomId: BotRoomId,
  limit: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 200 }))),
});
export type BotGetRoomMessagesInput = typeof BotGetRoomMessagesInput.Type;

export const BotGetRoomMessagesResult = Schema.Struct({
  room: BotRoom,
  messages: ForwardCompatibleArray(BotRoomMessage),
});
export type BotGetRoomMessagesResult = typeof BotGetRoomMessagesResult.Type;

export const BotPostRoomMessageInput = Schema.Struct({
  roomId: BotRoomId,
  body: TrimmedNonEmptyString.check(Schema.isMaxLength(BOT_ROOM_MESSAGE_MAX_LENGTH)),
});
export type BotPostRoomMessageInput = typeof BotPostRoomMessageInput.Type;

export const BotPostRoomMessageResult = Schema.Struct({
  message: BotRoomMessage,
  wokenBotIds: Schema.Array(BotId),
});
export type BotPostRoomMessageResult = typeof BotPostRoomMessageResult.Type;

export const BotListInput = Schema.Struct({});
export type BotListInput = typeof BotListInput.Type;

export const BotListResult = Schema.Struct({
  bots: ForwardCompatibleArray(Bot),
  rooms: Schema.optional(ForwardCompatibleArray(BotRoom)),
  composio: Schema.optional(BotComposioConfig),
  meetingConfig: Schema.optional(BotMeetingConfig),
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
  avatar: Schema.optional(Schema.NullOr(BotAvatarValue)),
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
  /** Omitted keeps the stored proactive heartbeat settings. */
  proactive: Schema.optional(BotProactiveConfig),
  /** Omitted keeps the stored Chief Orchestrator flag. Setting true demotes any previous orchestrator. */
  isOrchestrator: Schema.optional(Schema.Boolean),
  /** Omitted keeps the stored Chief Orchestrator auto-approve flag. */
  orchestratorAutoApprove: Schema.optional(Schema.Boolean),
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
