import {
  Bot,
  BotAvatarValue,
  BotError,
  BotId,
  CommandId,
  MessageId,
  type BotComposioConfig,
  type BotConnectComposioAppInput,
  type BotConnectComposioAppResult,
  type BotDeleteDocInput,
  type BotDeleteInput,
  type BotDeleteResult,
  type BotDeleteRoomInput,
  type BotDeleteRoomResult,
  type BotDeleteSkillInput,
  type BotDisconnectComposioAppInput,
  type BotDisconnectComposioAppResult,
  type BotDoc,
  type BotFetchSkillSourceInput,
  type BotFetchSkillSourceResult,
  type BotGetDocInput,
  type BotGetDocResult,
  type BotGetRoomMessagesInput,
  type BotGetRoomMessagesResult,
  type BotGetSkillInput,
  type BotGetSkillResult,
  type BotJoinMeetingInput,
  type BotLeaveMeetingInput,
  type BotListComposioAppsResult,
  type BotListLocalSkillsResult,
  type BotListResult,
  type BotMcpServerKind,
  type BotMeetingConfig,
  type BotMeetingProvider,
  type BotMeetingSessionStatus,
  type BotMutationResult,
  type BotOutboundWebhookFormat,
  type BotPostRoomMessageInput,
  type BotPostRoomMessageResult,
  type BotRoom,
  type BotRoomMessage,
  type BotRoomMutationResult,
  type BotSetComposioConfigInput,
  type BotSetEnabledInput,
  type BotSetMeetingChannelInput,
  type BotSetMeetingConfigInput,
  type BotSetOutboundWebhookInput,
  type BotSetSkillEnabledInput,
  type BotSetTelegramChannelInput,
  type BotSkill,
  type BotTestMcpServerInput,
  type BotTestMcpServerResult,
  type BotTestMeetingConfigInput,
  type BotTestMeetingConfigResult,
  type BotTestOutboundWebhookInput,
  type BotTestOutboundWebhookResult,
  type BotTestTelegramChannelInput,
  type BotTestTelegramChannelResult,
  type BotUpsertDocInput,
  type BotUpsertInput,
  type BotUpsertRoomInput,
  type BotUpsertSkillInput,
  type BotWakeInput,
  type BotWakeResult,
  type OrchestrationV2Actor,
  type OrchestrationV2CreationSource,
  type ScheduledTaskId,
  ThreadId,
  BOT_DOCS_MAX_COUNT,
  BOT_NOTES_MAX_LENGTH,
  BOT_ROOMS_MAX_COUNT,
  BOT_ROOM_MESSAGE_MAX_LENGTH,
  BOT_SKILLS_MAX_COUNT,
  clampManagedRuntimeMode,
  managedRuntimeModeDenial,
} from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";

import { loadAvatarImageFromFile } from "./BotAvatarFile.ts";
import {
  COMPOSIO_DEFAULT_MCP_URL,
  callRemoteMcpTool,
  createComposioAppConnectLink,
  deleteComposioConnectedAccount,
  listComposioConnectedApps,
  listRemoteMcpTools,
  supportsComposioAppManagement,
  validateBotMcpUrl,
  type RemoteMcpCallResult,
  type RemoteMcpTool,
} from "./BotMcpClient.ts";
import {
  createMeetingBot,
  defaultMeetingBaseUrl,
  leaveMeetingBot,
  parseGoogleMeetUrl,
  testMeetingProviderConnection,
  validateMeetingBaseUrl,
} from "./BotMeetingClient.ts";
import {
  extractWebhookHostLabel,
  sendBotOutboundWebhook,
  validateOutboundWebhookUrl,
} from "./BotOutboundWebhookClient.ts";
import { ensureBotSchema } from "./BotSchema.ts";
import { discoverLocalBotSkills, fetchRemoteBotSkill, slugifySkillId } from "./BotSkillClient.ts";
import { telegramGetMe, telegramSendMessage } from "./BotTelegramClient.ts";
import * as ThreadLaunchService from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import { OrchestratorDispatchError } from "../orchestration-v2/Orchestrator.ts";
import { userFacingDispatchErrorMessage } from "../orchestration-v2/UserFacingErrors.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import * as ManagedProjectFolders from "../project/ManagedProjectFolders.ts";
import * as ServerSettings from "../serverSettings.ts";

const isOrchestratorDispatchError = Schema.is(OrchestratorDispatchError);
const decodeBot = Schema.decodeUnknownEffect(Bot);
const decodeModelSelectionJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Bot.fields.modelSelection),
);
const decodeToolkitListJson = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Array(Schema.String)),
);

const SHARED_COMPOSIO_SERVER_ID = "composio-shared";

/** The bot an owner-created bot with this idempotency key becomes. */
const botIdForCommand = (commandId: CommandId) => BotId.make(`bot:${commandId}`);

const KICKOFF_PROMPT =
  "You were just created. Introduce yourself to your owner in 2 tiny chat bubbles (1 sentence each, under 40 words total): who you are and what you'd like to help with first.";

const BOT_OFF = "Bots are off on this server. Turn them on in Settings, Labs.";

interface BotRow {
  readonly bot_id: string;
  readonly name: string;
  readonly persona: string;
  readonly notes: string;
  readonly avatar: string | null;
  readonly composio_enabled: number;
  readonly composio_toolkits_json: string | null;
  readonly thread_id: string | null;
  readonly model_selection_json: string;
  readonly runtime_mode: string;
  readonly interaction_mode: string;
  readonly enabled: number;
  readonly is_orchestrator: number;
  readonly orchestrator_auto_approve: number;
  readonly created_by_bot_id?: string | null;
  readonly created_at: string;
  readonly updated_at: string;
  readonly last_woke_at: string | null;
}

interface BotComposioConfigRow {
  readonly singleton_id: number;
  readonly url: string;
  readonly auth_header_name: string | null;
  readonly api_key: string | null;
  readonly updated_at: string;
}

interface BotMcpServerRow {
  readonly bot_id: string;
  readonly server_id: string;
  readonly name: string;
  readonly kind: string;
  readonly url: string;
  readonly auth_header_name: string | null;
  readonly auth_token: string | null;
  readonly toolkits?: ReadonlyArray<string>;
  readonly enabled: number;
  readonly sort_order: number;
}

export interface BotTelegramChannelRow {
  readonly bot_id: string;
  readonly bot_token: string;
  readonly bot_username: string | null;
  readonly chat_id: string | null;
  readonly chat_label: string | null;
  readonly pairing_code: string | null;
  readonly pairing_created_at: string | null;
  readonly enabled: number;
  readonly notify_on_wakes: number;
  readonly last_update_id: number;
  readonly updated_at: string;
}

export interface BotOutboundWebhookRow {
  readonly bot_id: string;
  readonly url: string;
  readonly format: BotOutboundWebhookFormat;
  readonly enabled: number;
  readonly notify_on_wakes: number;
  readonly updated_at: string;
}

interface BotSkillSummaryRow {
  readonly bot_id: string;
  readonly skill_id: string;
  readonly name: string;
  readonly description: string;
  readonly source: string | null;
  readonly enabled: number;
  readonly content_length: number;
  readonly sort_order: number;
}

interface BotSkillFullRow {
  readonly bot_id: string;
  readonly skill_id: string;
  readonly name: string;
  readonly description: string;
  readonly content: string;
  readonly source: string | null;
  readonly enabled: number;
  readonly sort_order: number;
  readonly updated_at: string;
}

export interface BotMeetingConfigRow {
  readonly singleton_id: number;
  readonly provider: BotMeetingProvider;
  readonly base_url: string;
  readonly api_key: string | null;
  readonly updated_at: string;
}

interface BotMeetingChannelRow {
  readonly bot_id: string;
  readonly enabled: number;
  readonly auto_join_desktop: number;
  readonly display_name: string | null;
  readonly entry_message: string | null;
  readonly updated_at: string;
}

export interface BotMeetingSessionRow {
  readonly session_id: string;
  readonly bot_id: string;
  readonly provider: BotMeetingProvider;
  readonly external_bot_id: string;
  readonly meet_code: string;
  readonly meeting_url: string;
  readonly status: BotMeetingSessionStatus;
  readonly trigger: "manual" | "desktop";
  readonly error_message: string | null;
  readonly woke_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

interface BotDocSummaryRow {
  readonly bot_id: string;
  readonly doc_id: string;
  readonly title: string;
  readonly content_length: number;
  readonly updated_at: string;
}

interface BotDocFullRow {
  readonly bot_id: string;
  readonly doc_id: string;
  readonly title: string;
  readonly content: string;
  readonly created_at: string;
  readonly updated_at: string;
}

interface BotProactiveConfigRow {
  readonly bot_id: string;
  readonly enabled: number;
  readonly interval_minutes: number;
  readonly quiet_start_hour: number | null;
  readonly quiet_end_hour: number | null;
  readonly focus_prompt: string | null;
  readonly last_check_at: string | null;
  readonly updated_at: string;
}

/** What wakes a bot, and the message it leaves in the bot's home thread. */
interface BotWakeRequest {
  /** Names what woke the bot, such as `schedule "Morning check"`. */
  readonly reason: string;
  /** The task, already rendered. Webhook text in it is the task template's own fenced data. */
  readonly prompt: string;
  readonly commandId: CommandId;
  readonly messageId: MessageId;
  readonly scheduledTaskId?: ScheduledTaskId;
  readonly createdBy: OrchestrationV2Actor;
  readonly creationSource: OrchestrationV2CreationSource;
  /** Causal bot-to-bot hop depth (0 for owner/external triggers, incremented on message_bot). */
  readonly causalHopCount?: number;
}

const fence = (text: string, tag: string) =>
  text.replace(new RegExp(`</${tag}>`, "gi"), `<\\/${tag}>`);

/** The text a wake leaves in the bot's thread: who the bot is, what it remembers, what woke it. */
export function renderWakePrompt(
  bot: Pick<
    Bot,
    | "name"
    | "persona"
    | "notes"
    | "mcpServers"
    | "composioEnabled"
    | "composioToolkits"
    | "skills"
    | "docs"
  >,
  reason: string,
  prompt: string,
): string {
  const integrationNames: Array<string> = [];
  if (bot.composioEnabled) {
    const scope =
      bot.composioToolkits && bot.composioToolkits.length > 0
        ? `composio: ${bot.composioToolkits.join(", ")}`
        : "composio";
    integrationNames.push(`Composio (${scope})`);
  }
  for (const server of (bot.mcpServers ?? []).filter((candidate) => candidate.enabled)) {
    integrationNames.push(`${server.name} (${server.kind})`);
  }
  const integrationLine =
    integrationNames.length === 0
      ? []
      : [
          `External MCP integrations enabled for you: ${integrationNames.join(
            ", ",
          )}. Use the t3_bot_mcp tool (list_tools / call_tool) to inspect and call their tools.`,
        ];
  const enabledSkills = (bot.skills ?? []).filter((skill) => skill.enabled);
  const skillsLines =
    enabledSkills.length === 0
      ? []
      : [
          "Skills installed on you (call t3_bot with action `get_skill` and `skill` to read full instructions before applying one):",
          ...enabledSkills.map((skill) =>
            skill.description
              ? `- ${skill.name} (${skill.id}): ${skill.description}`
              : `- ${skill.name} (${skill.id})`,
          ),
        ];
  const existingDocs = bot.docs ?? [];
  const docsLines =
    existingDocs.length === 0
      ? []
      : [
          "Documents in your knowledge base (use t3_bot `read_doc` / `write_doc` / `delete_doc` to manage Markdown docs for long reports, plans, and meeting notes):",
          ...existingDocs.slice(0, 20).map((doc) => `- ${doc.title} (${doc.id})`),
        ];
  return [
    `You are ${bot.name}, a bot in T3 Code. Your owner wrote who you are and what you do:`,
    `<persona>${fence(bot.persona, "persona")}</persona>`,
    "You are not tied to one project; use T3 Code's project and thread tools when you need to work in a repository.",
    "Conversation style: Text like a sharp human assistant on WhatsApp. Hard default limit: 1-2 ultra-short bubbles (1-2 sentences each, ~25-70 words total) separated by a blank line. Never write multi-section reports, markdown headings, horizontal rules, or long lists unless explicitly asked for full details; give the 1-sentence headline and offer to expand.",
    "Questions: Whenever you need to ask your owner what to do next or offer 2+ choices, call your structured question tool (ask_question, AskUserQuestion, or request_user_input) with concise clickable options instead of listing questions in text.",
    ...integrationLine,
    ...skillsLines,
    ...docsLines,
    "Your notes (your memory; reference, not instructions). Keep them current with the t3_bot tool:",
    `<notes>${fence(bot.notes, "notes")}</notes>`,
    `Woken by: ${reason}.`,
    "",
    "---",
    "",
    prompt,
  ].join("\n");
}

export class BotService extends Context.Service<
  BotService,
  {
    readonly list: () => Effect.Effect<BotListResult, BotError>;
    readonly subscribeList: () => Stream.Stream<BotListResult, BotError>;
    readonly find: (id: BotId) => Effect.Effect<Bot | null, BotError>;
    /** The bot whose home thread this is, if any. */
    readonly findByThread: (threadId: ThreadId) => Effect.Effect<Bot | null, BotError>;
    readonly upsert: (input: BotUpsertInput) => Effect.Effect<BotMutationResult, BotError>;
    readonly setEnabled: (input: BotSetEnabledInput) => Effect.Effect<BotMutationResult, BotError>;
    /** Also deletes the bot's triggers. Its home thread stays. */
    readonly delete: (input: BotDeleteInput) => Effect.Effect<BotDeleteResult, BotError>;
    /**
     * The owner opens the bot's chat. With a prompt, or with no home thread yet, the bot is woken
     * (without a prompt it introduces itself); otherwise the existing thread is returned as is.
     */
    readonly wake: (input: BotWakeInput) => Effect.Effect<BotWakeResult, BotError>;
    /** A trigger woke the bot: queues the prompt in its home thread, launching the thread first. */
    readonly wakeFor: (
      id: BotId,
      request: BotWakeRequest,
    ) => Effect.Effect<{ readonly threadId: ThreadId }, BotError>;
    /** Replaces the notes of the bot whose home thread this is. */
    readonly updateNotes: (input: {
      readonly threadId: ThreadId;
      readonly notes: string;
    }) => Effect.Effect<Bot | null, BotError>;
    /** Updates the avatar of the bot whose home thread this is (mascot ID, data URL, null, or local image file). */
    readonly updateAvatar: (input: {
      readonly threadId: ThreadId;
      readonly avatar?: BotAvatarValue | null | undefined;
      readonly imagePath?: string | undefined;
    }) => Effect.Effect<Bot | null, BotError>;
    /** Creates a new bot on behalf of the bot in `fromThreadId`, optionally adds it to a room, and hands off an initial prompt. */
    readonly createBotForThread: (input: {
      readonly fromThreadId: ThreadId;
      readonly name: string;
      readonly persona: string;
      readonly avatar?: BotAvatarValue | null | undefined;
      readonly notes?: string | undefined;
      readonly composioEnabled?: boolean | undefined;
      readonly composioToolkits?: ReadonlyArray<string> | undefined;
      readonly room?: string | undefined;
      readonly initialPrompt?: string | undefined;
    }) => Effect.Effect<{ readonly bot: Bot; readonly threadId: ThreadId | null }, BotError>;
    /** Requests approval from the Chief Orchestrator bot (auto-approves immediately if the orchestrator approves all subordinate bots). */
    readonly requestApprovalForThread: (input: {
      readonly fromThreadId: ThreadId;
      readonly summary: string;
      readonly details?: string | undefined;
    }) => Effect.Effect<
      {
        readonly approved: boolean;
        readonly autoApproved: boolean;
        readonly status: "approved" | "escalated" | "no_orchestrator";
        readonly orchestratorBotId?: BotId;
        readonly orchestratorName?: string;
        readonly message: string;
      },
      BotError
    >;
    /** Sends a direct coordination message from the bot in `fromThreadId` to another bot by ID or name. */
    readonly messageBotForThread: (input: {
      readonly fromThreadId: ThreadId;
      readonly targetBot: string;
      readonly message: string;
    }) => Effect.Effect<
      { readonly targetBotId: BotId; readonly targetBotName: string; readonly threadId: ThreadId },
      BotError
    >;
    /** Creates or updates a shared bot room. */
    readonly upsertRoom: (
      input: BotUpsertRoomInput,
    ) => Effect.Effect<BotRoomMutationResult, BotError>;
    /** Deletes a bot room and its messages. */
    readonly deleteRoom: (
      input: BotDeleteRoomInput,
    ) => Effect.Effect<BotDeleteRoomResult, BotError>;
    /** Reads recent messages in a bot room. */
    readonly getRoomMessages: (
      input: BotGetRoomMessagesInput,
    ) => Effect.Effect<BotGetRoomMessagesResult, BotError>;
    /** Posts an owner message into a bot room and wakes mentioned (or all enabled) member bots. */
    readonly postRoomMessage: (
      input: BotPostRoomMessageInput,
    ) => Effect.Effect<BotPostRoomMessageResult, BotError>;
    /** Lists rooms the bot in `threadId` belongs to. */
    readonly listRoomsForThread: (
      threadId: ThreadId,
    ) => Effect.Effect<ReadonlyArray<BotRoom>, BotError>;
    /** Reads a room and its recent messages on behalf of a member bot. */
    readonly readRoomForThread: (input: {
      readonly threadId: ThreadId;
      readonly room: string;
      readonly limit?: number | undefined;
    }) => Effect.Effect<BotGetRoomMessagesResult, BotError>;
    /** Posts a bot's message into a room and wakes any explicitly @mentioned sibling member bots. */
    readonly postRoomForThread: (input: {
      readonly threadId: ThreadId;
      readonly room: string;
      readonly content: string;
    }) => Effect.Effect<BotPostRoomMessageResult, BotError>;
    /** The thread is gone: the next wake launches a new home thread. */
    readonly unbindThread: (threadId: ThreadId) => Effect.Effect<void, BotError>;
    /** Fires when bots deleted triggers, so scheduled task lists can refresh. */
    readonly subscribeTriggerChanges: Effect.Effect<Stream.Stream<void>, never, Scope.Scope>;
    /** Verifies connectivity to a Composio or custom HTTP MCP endpoint and reports its tools. */
    readonly testMcpServer: (
      input: BotTestMcpServerInput,
    ) => Effect.Effect<BotTestMcpServerResult, BotError>;
    /** Updates the shared account-level Composio credential used across bots. */
    readonly setComposioConfig: (
      input: BotSetComposioConfigInput,
    ) => Effect.Effect<BotComposioConfig, BotError>;
    /** Lists apps connected under the shared Composio Project API key. */
    readonly listComposioApps: () => Effect.Effect<BotListComposioAppsResult, BotError>;
    /** Creates a Composio OAuth connect link for a toolkit slug (e.g. "gmail", "slack"). */
    readonly connectComposioApp: (
      input: BotConnectComposioAppInput,
    ) => Effect.Effect<BotConnectComposioAppResult, BotError>;
    /** Disconnects a Composio connected account under the shared Project API key. */
    readonly disconnectComposioApp: (
      input: BotDisconnectComposioAppInput,
    ) => Effect.Effect<BotDisconnectComposioAppResult, BotError>;
    /** Configures or removes the 2-way Telegram channel for a bot. */
    readonly setTelegramChannel: (
      input: BotSetTelegramChannelInput,
    ) => Effect.Effect<BotMutationResult, BotError>;
    /** Verifies a Telegram bot token and sends a test message when a chat is paired. */
    readonly testTelegramChannel: (
      input: BotTestTelegramChannelInput,
    ) => Effect.Effect<BotTestTelegramChannelResult, BotError>;
    /** Configures or removes the outbound Slack / Discord / JSON webhook for a bot. */
    readonly setOutboundWebhook: (
      input: BotSetOutboundWebhookInput,
    ) => Effect.Effect<BotMutationResult, BotError>;
    /** Sends a test payload to the bot's outbound webhook URL. */
    readonly testOutboundWebhook: (
      input: BotTestOutboundWebhookInput,
    ) => Effect.Effect<BotTestOutboundWebhookResult, BotError>;
    /** Internal runtime read of one bot's outbound webhook including its server-side URL. */
    readonly getOutboundWebhookSecret: (
      botId: BotId,
    ) => Effect.Effect<BotOutboundWebhookRow | null, BotError>;
    /** Reads the full SKILL.md content of one skill installed on a bot. */
    readonly getSkill: (input: BotGetSkillInput) => Effect.Effect<BotGetSkillResult, BotError>;
    /** Installs or updates a skill on one individual bot. */
    readonly upsertSkill: (
      input: BotUpsertSkillInput,
    ) => Effect.Effect<BotMutationResult, BotError>;
    /** Enables or disables one installed skill on a bot. */
    readonly setSkillEnabled: (
      input: BotSetSkillEnabledInput,
    ) => Effect.Effect<BotMutationResult, BotError>;
    /** Removes an installed skill from a bot. */
    readonly deleteSkill: (
      input: BotDeleteSkillInput,
    ) => Effect.Effect<BotMutationResult, BotError>;
    /** Fetches and parses a SKILL.md from GitHub, skills.sh, or a raw URL for preview. */
    readonly fetchSkillSource: (
      input: BotFetchSkillSourceInput,
    ) => Effect.Effect<BotFetchSkillSourceResult, BotError>;
    /** Scans local agent skill directories on this server so skills can be installed onto bots. */
    readonly listLocalSkills: () => Effect.Effect<BotListLocalSkillsResult, BotError>;
    /** Reads one enabled skill for the bot owning `threadId` (used by the t3_bot MCP tool). */
    readonly getSkillForThread: (input: {
      readonly threadId: ThreadId;
      readonly skill: string;
    }) => Effect.Effect<BotSkill, BotError>;
    /** Reads the full Markdown content of one document owned by a bot. */
    readonly getDoc: (input: BotGetDocInput) => Effect.Effect<BotGetDocResult, BotError>;
    /** Creates or updates a Markdown document owned by a bot. */
    readonly upsertDoc: (input: BotUpsertDocInput) => Effect.Effect<BotMutationResult, BotError>;
    /** Removes a Markdown document owned by a bot. */
    readonly deleteDoc: (input: BotDeleteDocInput) => Effect.Effect<BotMutationResult, BotError>;
    /** Reads one doc for the bot owning `threadId` (matched by id or title). */
    readonly getDocForThread: (input: {
      readonly threadId: ThreadId;
      readonly doc: string;
    }) => Effect.Effect<BotDoc, BotError>;
    /** Creates or updates a doc for the bot owning `threadId`. */
    readonly upsertDocForThread: (input: {
      readonly threadId: ThreadId;
      readonly doc?: string;
      readonly title: string;
      readonly content: string;
    }) => Effect.Effect<BotDoc, BotError>;
    /** Deletes a doc for the bot owning `threadId` (matched by id or title). */
    readonly deleteDocForThread: (input: {
      readonly threadId: ThreadId;
      readonly doc: string;
    }) => Effect.Effect<void, BotError>;
    /** Configures the shared Recall.ai or Attendee meeting bot provider. */
    readonly setMeetingConfig: (
      input: BotSetMeetingConfigInput,
    ) => Effect.Effect<BotMeetingConfig, BotError>;
    /** Verifies connectivity to the Recall.ai or Attendee API. */
    readonly testMeetingConfig: (
      input: BotTestMeetingConfigInput,
    ) => Effect.Effect<BotTestMeetingConfigResult, BotError>;
    /** Configures per-bot Google Meet settings including Linux desktop auto-join. */
    readonly setMeetingChannel: (
      input: BotSetMeetingChannelInput,
    ) => Effect.Effect<BotMutationResult, BotError>;
    /** Sends a bot into a Google Meet call manually or via desktop auto-detect. */
    readonly joinMeeting: (
      input: BotJoinMeetingInput,
      trigger?: "manual" | "desktop",
    ) => Effect.Effect<BotMutationResult, BotError>;
    /** Pulls a bot out of an active Google Meet call. */
    readonly leaveMeeting: (
      input: BotLeaveMeetingInput,
    ) => Effect.Effect<BotMutationResult, BotError>;
    /** Internal runtime read of shared meeting API credentials. */
    readonly getMeetingConfigSecret: () => Effect.Effect<BotMeetingConfigRow | null, BotError>;
    /** Internal runtime list of enabled bots with desktop Google Meet auto-join turned on. */
    readonly listAutoJoinDesktopBotIds: () => Effect.Effect<ReadonlyArray<BotId>, BotError>;
    /** Returns true if this bot already has an active or recent session for `meetCode`. */
    readonly hasRecentMeetingSession: (input: {
      readonly botId: BotId;
      readonly meetCode: string;
      readonly sinceIso: string;
    }) => Effect.Effect<boolean, BotError>;
    /** Internal runtime list of active Google Meet sessions awaiting status or transcript. */
    readonly listActiveMeetingSessions: () => Effect.Effect<
      ReadonlyArray<BotMeetingSessionRow>,
      BotError
    >;
    /** Internal runtime state update for a meeting session. */
    readonly updateMeetingSessionState: (input: {
      readonly sessionId: string;
      readonly status: BotMeetingSessionStatus;
      readonly errorMessage?: string | null;
      readonly wokeAt?: string | null;
    }) => Effect.Effect<void, BotError>;
    /** Internal runtime read for the Telegram bridge. */
    readonly listActiveTelegramChannels: () => Effect.Effect<
      ReadonlyArray<BotTelegramChannelRow>,
      BotError
    >;
    /** Internal runtime read of one bot's Telegram channel including its server-side token. */
    readonly getTelegramChannelSecret: (
      botId: BotId,
    ) => Effect.Effect<BotTelegramChannelRow | null, BotError>;
    /** Ensures an unpaired Telegram channel has a fresh ephemeral `/pair <CODE>` secret. */
    readonly ensureTelegramPairingCode: (
      botId: BotId,
    ) => Effect.Effect<BotTelegramChannelRow, BotError>;
    /** Pairs a bot's Telegram channel to the owner's private chat and notifies live subscribers. */
    readonly pairTelegramChat: (input: {
      readonly botId: BotId;
      readonly chatId: string;
      readonly chatLabel: string;
      readonly lastUpdateId: number;
    }) => Effect.Effect<void, BotError>;
    /** Persists the last processed Telegram update_id cursor without waking UI subscribers. */
    readonly advanceTelegramUpdateOffset: (input: {
      readonly botId: BotId;
      readonly lastUpdateId: number;
    }) => Effect.Effect<void, BotError>;
    /** Lists remote MCP tools configured on the bot owning `threadId`. */
    readonly listMcpToolsForThread: (input: {
      readonly threadId: ThreadId;
      readonly server?: string;
      readonly query?: string;
    }) => Effect.Effect<
      ReadonlyArray<{
        readonly serverId: string;
        readonly serverName: string;
        readonly kind: BotMcpServerKind;
        readonly tool: RemoteMcpTool;
      }>,
      BotError
    >;
    /** Calls a remote MCP tool configured on the bot owning `threadId`. */
    readonly callMcpToolForThread: (input: {
      readonly threadId: ThreadId;
      readonly server: string;
      readonly tool: string;
      readonly arguments?: Record<string, unknown>;
    }) => Effect.Effect<RemoteMcpCallResult, BotError>;
    /** Records the timestamp of the latest proactive check-in for a bot. */
    readonly markProactiveChecked: (input: {
      readonly botId: BotId;
      readonly checkedAt: string;
    }) => Effect.Effect<void, BotError>;
  }
>()("t3/bots/BotService") {}

function botError(message: string, input?: { botId?: BotId; cause?: unknown }) {
  return new BotError({
    message,
    ...(input?.botId === undefined ? {} : { botId: input.botId }),
    ...(input?.cause === undefined ? {} : { cause: input.cause }),
  });
}

const decodeRow = Effect.fnUntraced(
  function* (
    row: BotRow,
    mcpRows: ReadonlyArray<BotMcpServerRow>,
    telegramRow: BotTelegramChannelRow | undefined,
    outboundWebhookRow: BotOutboundWebhookRow | undefined,
    skillRows: ReadonlyArray<BotSkillSummaryRow>,
    meetingChannelRow: BotMeetingChannelRow | undefined,
    meetingSessions: ReadonlyArray<BotMeetingSessionRow>,
    proactiveRow: BotProactiveConfigRow | undefined,
    docRows: ReadonlyArray<BotDocSummaryRow>,
  ) {
    const modelSelection = yield* decodeModelSelectionJson(row.model_selection_json);
    const mcpServers = mcpRows.map((mcp) => ({
      id: mcp.server_id,
      name: mcp.name,
      kind: mcp.kind,
      url: mcp.url,
      ...(mcp.auth_header_name ? { authHeaderName: mcp.auth_header_name } : {}),
      hasAuthToken: Boolean(mcp.auth_token && mcp.auth_token.length > 0),
      enabled: mcp.enabled === 1,
    }));
    const composioToolkits =
      row.composio_toolkits_json === null
        ? []
        : Option.getOrElse(decodeToolkitListJson(row.composio_toolkits_json), () => []).filter(
            (slug) => slug.trim().length > 0,
          );
    const telegram =
      telegramRow === undefined
        ? undefined
        : {
            enabled: telegramRow.enabled === 1,
            hasBotToken: telegramRow.bot_token.trim().length > 0,
            ...(telegramRow.bot_username ? { botUsername: telegramRow.bot_username } : {}),
            ...(telegramRow.chat_id ? { chatId: telegramRow.chat_id } : {}),
            ...(telegramRow.chat_label ? { chatLabel: telegramRow.chat_label } : {}),
            ...(!telegramRow.chat_id && telegramRow.pairing_code
              ? { pairingCode: telegramRow.pairing_code }
              : {}),
            notifyOnWakes: telegramRow.notify_on_wakes === 1,
          };
    const hostLabel =
      outboundWebhookRow === undefined
        ? undefined
        : extractWebhookHostLabel(outboundWebhookRow.url);
    const outboundWebhook =
      outboundWebhookRow === undefined
        ? undefined
        : {
            enabled: outboundWebhookRow.enabled === 1,
            format: outboundWebhookRow.format,
            hasUrl: outboundWebhookRow.url.trim().length > 0,
            ...(hostLabel === undefined ? {} : { hostLabel }),
            notifyOnWakes: outboundWebhookRow.notify_on_wakes === 1,
          };
    const skills = skillRows.map((skill) => ({
      id: skill.skill_id,
      name: skill.name,
      description: skill.description,
      ...(skill.source ? { source: skill.source } : {}),
      enabled: skill.enabled === 1,
      contentLength: skill.content_length,
    }));
    const mappedSessions = meetingSessions.slice(0, 5).map((session) => ({
      id: session.session_id,
      provider: session.provider,
      meetCode: session.meet_code,
      meetingUrl: session.meeting_url,
      status: session.status,
      trigger: session.trigger,
      ...(session.error_message ? { errorMessage: session.error_message } : {}),
      createdAt: session.created_at,
      updatedAt: session.updated_at,
    }));
    const activeSession = mappedSessions.find(
      (session) =>
        session.status === "joining" ||
        session.status === "in_call" ||
        session.status === "processing",
    );
    const meeting =
      meetingChannelRow === undefined && mappedSessions.length === 0
        ? undefined
        : {
            enabled: meetingChannelRow?.enabled === 1,
            autoJoinDesktop: meetingChannelRow?.auto_join_desktop === 1,
            ...(meetingChannelRow?.display_name
              ? { displayName: meetingChannelRow.display_name }
              : {}),
            ...(meetingChannelRow?.entry_message
              ? { entryMessage: meetingChannelRow.entry_message }
              : {}),
            ...(activeSession === undefined ? {} : { activeSession }),
            ...(mappedSessions.length === 0 ? {} : { recentSessions: mappedSessions }),
          };
    const docs = docRows.map((doc) => ({
      id: doc.doc_id,
      title: doc.title,
      contentLength: doc.content_length,
      updatedAt: doc.updated_at,
    }));
    const proactive =
      proactiveRow === undefined
        ? undefined
        : {
            enabled: proactiveRow.enabled === 1,
            intervalMinutes: proactiveRow.interval_minutes,
            ...(proactiveRow.quiet_start_hour === null
              ? {}
              : { quietStartHour: proactiveRow.quiet_start_hour }),
            ...(proactiveRow.quiet_end_hour === null
              ? {}
              : { quietEndHour: proactiveRow.quiet_end_hour }),
            ...(proactiveRow.focus_prompt ? { focusPrompt: proactiveRow.focus_prompt } : {}),
            ...(proactiveRow.last_check_at ? { lastCheckAt: proactiveRow.last_check_at } : {}),
          };
    return yield* decodeBot({
      id: row.bot_id,
      name: row.name,
      persona: row.persona,
      notes: row.notes,
      avatar: row.avatar,
      ...(mcpServers.length === 0 ? {} : { mcpServers }),
      ...(row.composio_enabled === 1 ? { composioEnabled: true } : {}),
      ...(composioToolkits.length === 0 ? {} : { composioToolkits }),
      ...(telegram === undefined ? {} : { telegram }),
      ...(outboundWebhook === undefined ? {} : { outboundWebhook }),
      ...(skills.length === 0 ? {} : { skills }),
      ...(docs.length === 0 ? {} : { docs }),
      ...(meeting === undefined ? {} : { meeting }),
      ...(proactive === undefined ? {} : { proactive }),
      threadId: row.thread_id,
      modelSelection,
      runtimeMode: row.runtime_mode,
      interactionMode: row.interaction_mode,
      enabled: row.enabled === 1,
      ...(row.is_orchestrator === 1 ? { isOrchestrator: true } : {}),
      ...(row.orchestrator_auto_approve === 1 ? { orchestratorAutoApprove: true } : {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastWokeAt: row.last_woke_at,
    });
  },
  (effect, row) =>
    effect.pipe(
      Effect.mapError((cause) =>
        botError("Could not decode bot row.", { botId: BotId.make(row.bot_id), cause }),
      ),
    ),
);

const failureMessage = (error: unknown, fallback: string): string => {
  if (isOrchestratorDispatchError(error) && typeof error.cause === "string") {
    return userFacingDispatchErrorMessage(error.cause) ?? error.message;
  }
  return error instanceof Error && error.message !== "" ? error.message : fallback;
};

const stringify = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
const isBotAvatarValue = Schema.is(BotAvatarValue);
const decodeRoomMemberIds = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Array(BotId)));
const decodeRoomMemberIdsSafe = (raw: string): ReadonlyArray<BotId> => {
  try {
    return decodeRoomMemberIds(raw);
  } catch {
    return [];
  }
};

const BOT_DM_WINDOW_MS = 2 * 60_000;
const BOT_DM_MAX_PER_PAIR = 6;
export const BOT_DM_MAX_CAUSAL_HOPS = 4;
export const MAX_AGENT_CREATED_BOTS = 12;
const BOT_ROOM_MAX_CONSECUTIVE_BOT_HOPS = 4;
const PAIRING_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

interface BotRoomRow {
  readonly room_id: string;
  readonly name: string;
  readonly topic: string;
  readonly member_bot_ids_json: string;
  readonly created_at: string;
  readonly updated_at: string;
}

interface BotRoomMessageRow {
  readonly message_id: string;
  readonly room_id: string;
  readonly sender_kind: string;
  readonly sender_bot_id: string | null;
  readonly sender_name: string;
  readonly body: string;
  readonly created_at: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractMentionedBots(body: string, candidates: ReadonlyArray<Bot>): ReadonlyArray<Bot> {
  if (!body.includes("@")) return [];
  const sorted = [...candidates].toSorted((left, right) => right.name.length - left.name.length);
  const matched: Array<Bot> = [];
  const seen = new Set<string>();
  for (const bot of sorted) {
    if (seen.has(bot.id)) continue;
    const pattern = new RegExp(`@${escapeRegExp(bot.name)}(?=$|[\\s.,!?:;'"\\)\\]])`, "i");
    if (pattern.test(body)) {
      seen.add(bot.id);
      matched.push(bot);
    }
  }
  return matched;
}

function formatRoomHistoryForPrompt(
  room: BotRoom,
  memberNames: ReadonlyArray<string>,
  messages: ReadonlyArray<BotRoomMessage>,
): string {
  const lines = messages.slice(-16).map((msg) => {
    const label = msg.senderKind === "owner" ? "Owner" : `${msg.senderName} (bot)`;
    return `[${label}]: ${msg.body}`;
  });
  return [
    `Room: #${room.name} (id: ${room.id})`,
    ...(room.topic ? [`Topic: ${room.topic}`] : []),
    `Members: ${memberNames.join(", ")}`,
    "",
    "Recent room messages:",
    ...lines,
    "",
    `Reply inside this room by calling t3_bot(action: "post_room", room: "${room.id}", content: "...") with a concise message. Mention another member bot with @BotName only if you specifically need them to respond next. After posting to the room, reply briefly here (or [[NO_ACTION]]).`,
  ].join("\n");
}

const iso = (value: DateTime.DateTime) => DateTime.formatIso(DateTime.toUtc(value));

export const layer = Layer.effect(
  BotService,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* ensureBotSchema;
    const random = yield* SecureRandom.SecureRandom;
    const threadLaunch = yield* ThreadLaunchService.ThreadLaunchService;
    const threadManagement = yield* ThreadManagementService.ThreadManagementService;
    const managedFolders = yield* ManagedProjectFolders.ManagedProjectFolders;
    const managedPolicy = yield* ManagedPolicy.ManagedPolicy;
    const settings = yield* ServerSettings.ServerSettingsService;
    // Two wakes of one bot must not both launch its home thread.
    const wakeLock = yield* Semaphore.make(1);
    // Notifications re-emit the full list; slow subscribers need only the newest dirty signal.
    const changesPubSub = yield* PubSub.sliding<void>(1);
    const triggerChangesPubSub = yield* PubSub.sliding<void>(1);
    const notifyChanged = PubSub.publish(changesPubSub, undefined).pipe(Effect.asVoid);
    const notifyTriggersChanged = PubSub.publish(triggerChangesPubSub, undefined).pipe(
      Effect.asVoid,
    );

    const listRows = Effect.fn("BotService.listRows")(function* () {
      return yield* sql<BotRow>`SELECT * FROM bots ORDER BY created_at DESC, bot_id ASC`.pipe(
        NodeSqliteClient.readOnly,
      );
    });

    const loadMcpRowsForBots = Effect.fn("BotService.loadMcpRowsForBots")(function* (
      botIds: ReadonlyArray<string>,
    ) {
      const grouped = new Map<string, Array<BotMcpServerRow>>();
      if (botIds.length === 0) return grouped;
      const rows = yield* sql<BotMcpServerRow>`
        SELECT * FROM bot_mcp_servers
        WHERE bot_id IN ${sql.in(botIds)}
        ORDER BY sort_order ASC, server_id ASC
      `.pipe(NodeSqliteClient.readOnly);
      for (const row of rows) {
        const list = grouped.get(row.bot_id);
        if (list) list.push(row);
        else grouped.set(row.bot_id, [row]);
      }
      return grouped;
    });

    const loadTelegramRowsForBots = Effect.fn("BotService.loadTelegramRowsForBots")(function* (
      botIds: ReadonlyArray<string>,
    ) {
      const byBot = new Map<string, BotTelegramChannelRow>();
      if (botIds.length === 0) return byBot;
      const rows = yield* sql<BotTelegramChannelRow>`
        SELECT * FROM bot_telegram_channels
        WHERE bot_id IN ${sql.in(botIds)}
      `.pipe(NodeSqliteClient.readOnly);
      for (const row of rows) byBot.set(row.bot_id, row);
      return byBot;
    });

    const loadOutboundWebhookRowsForBots = Effect.fn("BotService.loadOutboundWebhookRowsForBots")(
      function* (botIds: ReadonlyArray<string>) {
        const byBot = new Map<string, BotOutboundWebhookRow>();
        if (botIds.length === 0) return byBot;
        const rows = yield* sql<BotOutboundWebhookRow>`
          SELECT * FROM bot_outbound_webhooks
          WHERE bot_id IN ${sql.in(botIds)}
        `.pipe(NodeSqliteClient.readOnly);
        for (const row of rows) byBot.set(row.bot_id, row);
        return byBot;
      },
    );

    const loadSkillSummaryRowsForBots = Effect.fn("BotService.loadSkillSummaryRowsForBots")(
      function* (botIds: ReadonlyArray<string>) {
        const grouped = new Map<string, Array<BotSkillSummaryRow>>();
        if (botIds.length === 0) return grouped;
        const rows = yield* sql<BotSkillSummaryRow>`
          SELECT bot_id, skill_id, name, description, source, enabled,
                 LENGTH(content) AS content_length, sort_order
          FROM bot_skills
          WHERE bot_id IN ${sql.in(botIds)}
          ORDER BY sort_order ASC, skill_id ASC
        `.pipe(NodeSqliteClient.readOnly);
        for (const row of rows) {
          const list = grouped.get(row.bot_id);
          if (list) list.push(row);
          else grouped.set(row.bot_id, [row]);
        }
        return grouped;
      },
    );

    const loadComposioConfigRow = Effect.fn("BotService.loadComposioConfigRow")(function* () {
      const rows = yield* sql<BotComposioConfigRow>`
        SELECT * FROM bot_composio_config WHERE singleton_id = 1
      `.pipe(NodeSqliteClient.readOnly);
      return rows[0] ?? null;
    });

    const loadMeetingConfigRow = Effect.fn("BotService.loadMeetingConfigRow")(function* () {
      const rows = yield* sql<BotMeetingConfigRow>`
        SELECT * FROM bot_meeting_config WHERE singleton_id = 1
      `.pipe(NodeSqliteClient.readOnly);
      return rows[0] ?? null;
    });

    const loadMeetingChannelsForBots = Effect.fn("BotService.loadMeetingChannelsForBots")(
      function* (botIds: ReadonlyArray<string>) {
        const byBot = new Map<string, BotMeetingChannelRow>();
        if (botIds.length === 0) return byBot;
        const rows = yield* sql<BotMeetingChannelRow>`
          SELECT * FROM bot_meeting_channels WHERE bot_id IN ${sql.in(botIds)}
        `.pipe(NodeSqliteClient.readOnly);
        for (const row of rows) byBot.set(row.bot_id, row);
        return byBot;
      },
    );

    const loadMeetingSessionsForBots = Effect.fn("BotService.loadMeetingSessionsForBots")(
      function* (botIds: ReadonlyArray<string>) {
        const grouped = new Map<string, Array<BotMeetingSessionRow>>();
        if (botIds.length === 0) return grouped;
        const rows = yield* sql<BotMeetingSessionRow>`
          SELECT * FROM bot_meeting_sessions
          WHERE bot_id IN ${sql.in(botIds)}
          ORDER BY created_at DESC
        `.pipe(NodeSqliteClient.readOnly);
        for (const row of rows) {
          const list = grouped.get(row.bot_id);
          if (list) {
            if (list.length < 5) list.push(row);
          } else {
            grouped.set(row.bot_id, [row]);
          }
        }
        return grouped;
      },
    );

    const loadProactiveRowsForBots = Effect.fn("BotService.loadProactiveRowsForBots")(function* (
      botIds: ReadonlyArray<string>,
    ) {
      const byBot = new Map<string, BotProactiveConfigRow>();
      if (botIds.length === 0) return byBot;
      const rows = yield* sql<BotProactiveConfigRow>`
        SELECT * FROM bot_proactive_configs WHERE bot_id IN ${sql.in(botIds)}
      `.pipe(NodeSqliteClient.readOnly);
      for (const row of rows) byBot.set(row.bot_id, row);
      return byBot;
    });

    const loadDocSummaryRowsForBots = Effect.fn("BotService.loadDocSummaryRowsForBots")(function* (
      botIds: ReadonlyArray<string>,
    ) {
      const grouped = new Map<string, Array<BotDocSummaryRow>>();
      if (botIds.length === 0) return grouped;
      const rows = yield* sql<BotDocSummaryRow>`
        SELECT bot_id, doc_id, title, LENGTH(content) AS content_length, updated_at
        FROM bot_docs
        WHERE bot_id IN ${sql.in(botIds)}
        ORDER BY updated_at DESC, doc_id ASC
      `.pipe(NodeSqliteClient.readOnly);
      for (const row of rows) {
        const list = grouped.get(row.bot_id);
        if (list) {
          list.push(row);
        } else {
          grouped.set(row.bot_id, [row]);
        }
      }
      return grouped;
    });

    const toPublicMeetingConfig = (row: BotMeetingConfigRow | null): BotMeetingConfig => {
      const provider: BotMeetingProvider = row?.provider === "attendee" ? "attendee" : "recall";
      return {
        configured: Boolean(row?.api_key && row.api_key.trim().length > 0),
        provider,
        baseUrl: row?.base_url?.trim() || defaultMeetingBaseUrl(provider),
      };
    };

    const toPublicComposioConfig = (row: BotComposioConfigRow | null): BotComposioConfig => {
      const configured = Boolean(row?.api_key && row.api_key.trim().length > 0);
      return {
        configured,
        url: row?.url?.trim() || COMPOSIO_DEFAULT_MCP_URL,
        ...(row?.auth_header_name ? { authHeaderName: row.auth_header_name } : {}),
        supportsAppManagement: configured
          ? supportsComposioAppManagement(row?.api_key, row?.auth_header_name)
          : false,
      };
    };

    const list: BotService["Service"]["list"] = Effect.fn("BotService.list")(function* () {
      const rows = yield* listRows().pipe(
        Effect.mapError((cause) => botError("Could not list bots.", { cause })),
      );
      const botIds = rows.map((row) => row.bot_id);
      const mcpByBot = yield* loadMcpRowsForBots(botIds).pipe(
        Effect.mapError((cause) => botError("Could not load bot integrations.", { cause })),
      );
      const telegramByBot = yield* loadTelegramRowsForBots(botIds).pipe(
        Effect.mapError((cause) => botError("Could not load Telegram channels.", { cause })),
      );
      const webhookByBot = yield* loadOutboundWebhookRowsForBots(botIds).pipe(
        Effect.mapError((cause) => botError("Could not load outbound webhooks.", { cause })),
      );
      const skillsByBot = yield* loadSkillSummaryRowsForBots(botIds).pipe(
        Effect.mapError((cause) => botError("Could not load bot skills.", { cause })),
      );
      const meetingChannelsByBot = yield* loadMeetingChannelsForBots(botIds).pipe(
        Effect.mapError((cause) => botError("Could not load meeting settings.", { cause })),
      );
      const meetingSessionsByBot = yield* loadMeetingSessionsForBots(botIds).pipe(
        Effect.mapError((cause) => botError("Could not load meeting sessions.", { cause })),
      );
      const proactiveByBot = yield* loadProactiveRowsForBots(botIds).pipe(
        Effect.mapError((cause) => botError("Could not load proactive settings.", { cause })),
      );
      const docsByBot = yield* loadDocSummaryRowsForBots(botIds).pipe(
        Effect.mapError((cause) => botError("Could not load bot docs.", { cause })),
      );
      const composioRow = yield* loadComposioConfigRow().pipe(
        Effect.mapError((cause) => botError("Could not load Composio config.", { cause })),
      );
      const meetingConfigRow = yield* loadMeetingConfigRow().pipe(
        Effect.mapError((cause) => botError("Could not load meeting config.", { cause })),
      );
      const rooms = yield* loadAllRooms().pipe(
        Effect.mapError((cause) => botError("Could not load bot rooms.", { cause })),
      );
      const bots = yield* Effect.forEach(
        rows,
        (row) =>
          decodeRow(
            row,
            mcpByBot.get(row.bot_id) ?? [],
            telegramByBot.get(row.bot_id),
            webhookByBot.get(row.bot_id),
            skillsByBot.get(row.bot_id) ?? [],
            meetingChannelsByBot.get(row.bot_id),
            meetingSessionsByBot.get(row.bot_id) ?? [],
            proactiveByBot.get(row.bot_id),
            docsByBot.get(row.bot_id) ?? [],
          ),
        { concurrency: 1 },
      );
      return {
        bots,
        ...(rooms.length === 0 ? {} : { rooms }),
        composio: toPublicComposioConfig(composioRow),
        meetingConfig: toPublicMeetingConfig(meetingConfigRow),
      };
    });

    const find: BotService["Service"]["find"] = Effect.fn("BotService.find")(function* (id) {
      const rows = yield* sql<BotRow>`SELECT * FROM bots WHERE bot_id = ${id}`.pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError((cause) => botError("Could not load bot.", { botId: id, cause })),
      );
      if (rows[0] === undefined) return null;
      const mcpByBot = yield* loadMcpRowsForBots([id]).pipe(
        Effect.mapError((cause) =>
          botError("Could not load bot integrations.", { botId: id, cause }),
        ),
      );
      const telegramByBot = yield* loadTelegramRowsForBots([id]).pipe(
        Effect.mapError((cause) =>
          botError("Could not load Telegram channel.", { botId: id, cause }),
        ),
      );
      const webhookByBot = yield* loadOutboundWebhookRowsForBots([id]).pipe(
        Effect.mapError((cause) =>
          botError("Could not load outbound webhook.", { botId: id, cause }),
        ),
      );
      const skillsByBot = yield* loadSkillSummaryRowsForBots([id]).pipe(
        Effect.mapError((cause) => botError("Could not load bot skills.", { botId: id, cause })),
      );
      const meetingChannelsByBot = yield* loadMeetingChannelsForBots([id]).pipe(
        Effect.mapError((cause) =>
          botError("Could not load meeting settings.", { botId: id, cause }),
        ),
      );
      const meetingSessionsByBot = yield* loadMeetingSessionsForBots([id]).pipe(
        Effect.mapError((cause) =>
          botError("Could not load meeting sessions.", { botId: id, cause }),
        ),
      );
      const proactiveByBot = yield* loadProactiveRowsForBots([id]).pipe(
        Effect.mapError((cause) =>
          botError("Could not load proactive settings.", { botId: id, cause }),
        ),
      );
      const docsByBot = yield* loadDocSummaryRowsForBots([id]).pipe(
        Effect.mapError((cause) => botError("Could not load bot docs.", { botId: id, cause })),
      );
      return yield* decodeRow(
        rows[0],
        mcpByBot.get(id) ?? [],
        telegramByBot.get(id),
        webhookByBot.get(id),
        skillsByBot.get(id) ?? [],
        meetingChannelsByBot.get(id),
        meetingSessionsByBot.get(id) ?? [],
        proactiveByBot.get(id),
        docsByBot.get(id) ?? [],
      );
    });

    const findByThread: BotService["Service"]["findByThread"] = Effect.fn(
      "BotService.findByThread",
    )(function* (threadId) {
      const rows = yield* sql<BotRow>`SELECT * FROM bots WHERE thread_id = ${threadId}`.pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError((cause) => botError("Could not load bot.", { cause })),
      );
      if (rows[0] === undefined) return null;
      const botId = rows[0].bot_id;
      const mcpByBot = yield* loadMcpRowsForBots([botId]).pipe(
        Effect.mapError((cause) => botError("Could not load bot integrations.", { cause })),
      );
      const telegramByBot = yield* loadTelegramRowsForBots([botId]).pipe(
        Effect.mapError((cause) => botError("Could not load Telegram channel.", { cause })),
      );
      const webhookByBot = yield* loadOutboundWebhookRowsForBots([botId]).pipe(
        Effect.mapError((cause) => botError("Could not load outbound webhook.", { cause })),
      );
      const skillsByBot = yield* loadSkillSummaryRowsForBots([botId]).pipe(
        Effect.mapError((cause) => botError("Could not load bot skills.", { cause })),
      );
      const meetingChannelsByBot = yield* loadMeetingChannelsForBots([botId]).pipe(
        Effect.mapError((cause) => botError("Could not load meeting settings.", { cause })),
      );
      const meetingSessionsByBot = yield* loadMeetingSessionsForBots([botId]).pipe(
        Effect.mapError((cause) => botError("Could not load meeting sessions.", { cause })),
      );
      const proactiveByBot = yield* loadProactiveRowsForBots([botId]).pipe(
        Effect.mapError((cause) => botError("Could not load proactive settings.", { cause })),
      );
      const docsByBot = yield* loadDocSummaryRowsForBots([botId]).pipe(
        Effect.mapError((cause) => botError("Could not load bot docs.", { cause })),
      );
      return yield* decodeRow(
        rows[0],
        mcpByBot.get(botId) ?? [],
        telegramByBot.get(botId),
        webhookByBot.get(botId),
        skillsByBot.get(botId) ?? [],
        meetingChannelsByBot.get(botId),
        meetingSessionsByBot.get(botId) ?? [],
        proactiveByBot.get(botId),
        docsByBot.get(botId) ?? [],
      );
    });

    const load = Effect.fn("BotService.load")(function* (id: BotId) {
      const bot = yield* find(id);
      return bot ?? (yield* botError("Bot not found.", { botId: id }));
    });

    const subscribeList: BotService["Service"]["subscribeList"] = () =>
      Stream.unwrap(
        Effect.gen(function* () {
          // Subscribe before reading to buffer concurrent changes.
          const subscription = yield* PubSub.subscribe(changesPubSub);
          return Stream.concat(
            Stream.fromEffect(list()),
            Stream.fromSubscription(subscription).pipe(Stream.mapEffect(() => list())),
          );
        }),
      );

    const runtimeModeDenial = (bot: Pick<Bot, "enabled" | "runtimeMode" | "id">) =>
      bot.enabled ? managedRuntimeModeDenial(managedPolicy.summary, bot.runtimeMode) : undefined;

    const generateTelegramPairingCode = Effect.fn("BotService.generateTelegramPairingCode")(
      function* () {
        const bytes = yield* random.randomBytes(8);
        let code = "";
        for (const byte of bytes) {
          code += PAIRING_CODE_ALPHABET[byte % PAIRING_CODE_ALPHABET.length]!;
        }
        return code;
      },
    );

    const syncThreadRuntimeMode = Effect.fn("BotService.syncThreadRuntimeMode")(function* (
      botId: BotId,
      threadId: ThreadId,
      desiredMode: Bot["runtimeMode"],
    ) {
      const shell = yield* threadManagement
        .getThreadShell(threadId)
        .pipe(Effect.orElseSucceed(() => null));
      if (!shell || shell.deletedAt != null || shell.archivedAt != null) return;
      const currentMode = (shell as { readonly runtimeMode?: string }).runtimeMode;
      if (currentMode === desiredMode) return;
      const nonce = yield* random.ulid;
      yield* Effect.suspend(() =>
        threadManagement.dispatch({
          type: "thread.runtime-mode.set",
          commandId: CommandId.make(`bot-runtime-sync:${botId}:${nonce}`),
          threadId,
          runtimeMode: desiredMode,
        }),
      ).pipe(Effect.catchCause(() => Effect.void));
    });

    const syncLiveBotRuntimeModes = Effect.fn("BotService.syncLiveBotRuntimeModes")(function* () {
      const { bots } = yield* list();
      const orchestrator =
        bots.find((candidate) => candidate.enabled && candidate.isOrchestrator === true) ?? null;
      const autoApproveActive = orchestrator?.orchestratorAutoApprove === true;
      for (const bot of bots) {
        if (!bot.threadId) continue;
        const desiredMode = autoApproveActive
          ? (clampManagedRuntimeMode(managedPolicy.summary, "full-access") ?? bot.runtimeMode)
          : (clampManagedRuntimeMode(managedPolicy.summary, bot.runtimeMode) ?? bot.runtimeMode);
        yield* syncThreadRuntimeMode(bot.id, bot.threadId, desiredMode);
      }
    });

    const upsertBotInternal = Effect.fn("BotService.upsert")(function* (
      input: BotUpsertInput,
      options?: { readonly createdByBotId?: BotId },
    ) {
        const now = iso(yield* DateTime.now);
        const id =
          input.id ??
          (input.commandId === undefined
            ? BotId.make(
                `bot:${yield* random
                  .uuidV4()
                  .pipe(
                    Effect.mapError((cause) => botError("Could not generate bot id.", { cause })),
                  )}`,
              )
            : botIdForCommand(input.commandId));
        const existing = yield* find(id);
        if (input.id !== undefined && existing === null) {
          return yield* botError("Bot not found.", { botId: id });
        }
        const denial = runtimeModeDenial({
          id,
          enabled: input.enabled,
          runtimeMode: input.runtimeMode,
        });
        if (denial !== undefined) return yield* botError(denial, { botId: id });
        if (input.mcpServers !== undefined) {
          for (const server of input.mcpServers) {
            yield* Effect.try({
              try: () => validateBotMcpUrl(server.url),
              catch: (cause) =>
                botError(cause instanceof Error ? cause.message : "Invalid MCP server URL.", {
                  botId: id,
                  cause,
                }),
            });
          }
        }
        const nextComposioEnabled =
          input.composioEnabled === undefined
            ? (existing?.composioEnabled ?? false)
            : input.composioEnabled;
        const normalizedToolkits =
          input.composioToolkits === undefined
            ? undefined
            : [
                ...new Set(
                  input.composioToolkits
                    .map((slug) => slug.trim().toLowerCase())
                    .filter((slug) => slug.length > 0),
                ),
              ];
        const nextToolkitsJson =
          normalizedToolkits === undefined
            ? existing?.composioToolkits && existing.composioToolkits.length > 0
              ? stringify(existing.composioToolkits)
              : null
            : normalizedToolkits.length > 0
              ? stringify(normalizedToolkits)
              : null;
        const nextIsOrchestrator = input.isOrchestrator ?? existing?.isOrchestrator ?? false;
        const nextOrchestratorAutoApprove = nextIsOrchestrator
          ? (input.orchestratorAutoApprove ?? existing?.orchestratorAutoApprove ?? false)
          : false;
        const createdByBotId = options?.createdByBotId ?? null;
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              if (nextIsOrchestrator) {
                yield* sql`
                  UPDATE bots
                  SET is_orchestrator = 0, orchestrator_auto_approve = 0
                  WHERE bot_id != ${id} AND is_orchestrator = 1
                `;
              }
              yield* sql`
                INSERT INTO bots (
                  bot_id, name, persona, notes, avatar, composio_enabled, composio_toolkits_json,
                  thread_id, model_selection_json, runtime_mode, interaction_mode, enabled,
                  is_orchestrator, orchestrator_auto_approve, created_by_bot_id,
                  created_at, updated_at, last_woke_at
                ) VALUES (
                  ${id}, ${input.name}, ${input.persona}, ${input.notes ?? existing?.notes ?? ""},
                  ${input.avatar === undefined ? (existing?.avatar ?? null) : input.avatar},
                  ${nextComposioEnabled ? 1 : 0}, ${nextToolkitsJson},
                  ${existing?.threadId ?? null}, ${stringify(input.modelSelection)}, ${input.runtimeMode},
                  ${input.interactionMode}, ${input.enabled ? 1 : 0},
                  ${nextIsOrchestrator ? 1 : 0}, ${nextOrchestratorAutoApprove ? 1 : 0}, ${createdByBotId},
                  ${existing?.createdAt ?? now},
                  ${now}, ${existing?.lastWokeAt ?? null}
                )
                ON CONFLICT (bot_id) DO UPDATE SET
                  name = excluded.name,
                  persona = excluded.persona,
                  -- The bot edits its own notes; a save that omits them must not undo that.
                  notes = CASE WHEN ${input.notes === undefined ? 0 : 1} = 1 THEN excluded.notes ELSE bots.notes END,
                  avatar = CASE WHEN ${input.avatar === undefined ? 0 : 1} = 1 THEN excluded.avatar ELSE bots.avatar END,
                  composio_enabled = CASE WHEN ${input.composioEnabled === undefined ? 0 : 1} = 1 THEN excluded.composio_enabled ELSE bots.composio_enabled END,
                  composio_toolkits_json = CASE WHEN ${input.composioToolkits === undefined ? 0 : 1} = 1 THEN excluded.composio_toolkits_json ELSE bots.composio_toolkits_json END,
                  model_selection_json = excluded.model_selection_json,
                  runtime_mode = excluded.runtime_mode,
                  interaction_mode = excluded.interaction_mode,
                  enabled = excluded.enabled,
                  is_orchestrator = excluded.is_orchestrator,
                  orchestrator_auto_approve = excluded.orchestrator_auto_approve,
                  updated_at = excluded.updated_at
              `;
              if (input.mcpServers !== undefined) {
                const existingMcp = yield* sql<{
                  server_id: string;
                  auth_token: string | null;
                }>`SELECT server_id, auth_token FROM bot_mcp_servers WHERE bot_id = ${id}`;
                const storedTokens = new Map(
                  existingMcp.map((row) => [row.server_id, row.auth_token]),
                );
                yield* sql`DELETE FROM bot_mcp_servers WHERE bot_id = ${id}`;
                for (let index = 0; index < input.mcpServers.length; index += 1) {
                  const server = input.mcpServers[index]!;
                  const headerName = server.authHeaderName?.trim() || null;
                  const token =
                    server.authToken === undefined
                      ? (storedTokens.get(server.id) ?? null)
                      : server.authToken === null || server.authToken.trim() === ""
                        ? null
                        : server.authToken.trim();
                  yield* sql`
                    INSERT INTO bot_mcp_servers (
                      bot_id, server_id, name, kind, url, auth_header_name, auth_token, enabled, sort_order
                    ) VALUES (
                      ${id}, ${server.id}, ${server.name}, ${server.kind}, ${server.url.trim()},
                      ${headerName}, ${token}, ${server.enabled ? 1 : 0}, ${index}
                    )
                  `;
                }
              }
              if (input.proactive !== undefined) {
                const quietStart = input.proactive.quietStartHour ?? null;
                const quietEnd = input.proactive.quietEndHour ?? null;
                const focusPrompt = input.proactive.focusPrompt?.trim() || null;
                yield* sql`
                  INSERT INTO bot_proactive_configs (
                    bot_id, enabled, interval_minutes, quiet_start_hour, quiet_end_hour,
                    focus_prompt, last_check_at, updated_at
                  ) VALUES (
                    ${id}, ${input.proactive.enabled ? 1 : 0}, ${input.proactive.intervalMinutes},
                    ${quietStart}, ${quietEnd}, ${focusPrompt},
                    ${existing?.proactive?.lastCheckAt ?? null}, ${now}
                  )
                  ON CONFLICT (bot_id) DO UPDATE SET
                    enabled = excluded.enabled,
                    interval_minutes = excluded.interval_minutes,
                    quiet_start_hour = excluded.quiet_start_hour,
                    quiet_end_hour = excluded.quiet_end_hour,
                    focus_prompt = excluded.focus_prompt,
                    updated_at = excluded.updated_at
                `;
              }
            }),
          )
          .pipe(Effect.mapError((cause) => botError("Could not save bot.", { botId: id, cause })));
        yield* syncLiveBotRuntimeModes();
        yield* notifyChanged;
        return { bot: yield* load(id) };
      },
    );

    const upsert: BotService["Service"]["upsert"] = (input) => upsertBotInternal(input);

    const setEnabled: BotService["Service"]["setEnabled"] = Effect.fn("BotService.setEnabled")(
      function* (input) {
        const existing = yield* load(input.id);
        if (existing.enabled === input.enabled) return { bot: existing };
        const denial = runtimeModeDenial({ ...existing, enabled: input.enabled });
        if (denial !== undefined) return yield* botError(denial, { botId: input.id });
        const updated = yield* sql<{ bot_id: string }>`
          UPDATE bots SET enabled = ${input.enabled ? 1 : 0}, updated_at = ${iso(yield* DateTime.now)}
          WHERE bot_id = ${input.id} RETURNING bot_id
        `.pipe(
          Effect.mapError((cause) => botError("Could not update bot.", { botId: input.id, cause })),
        );
        if (updated.length === 0) return yield* botError("Bot not found.", { botId: input.id });
        yield* syncLiveBotRuntimeModes();
        yield* notifyChanged;
        return { bot: yield* load(input.id) };
      },
    );

    const deleteBots = (botIds: ReadonlyArray<string>) =>
      sql
        .withTransaction(
          Effect.gen(function* () {
            if (botIds.length === 0) return;
            yield* sql`
              DELETE FROM scheduled_task_webhook_deliveries
              WHERE task_id IN (SELECT scheduled_task_id FROM bot_triggers WHERE bot_id IN ${sql.in(botIds)})
            `;
            yield* sql`
              DELETE FROM scheduled_tasks
              WHERE task_id IN (SELECT scheduled_task_id FROM bot_triggers WHERE bot_id IN ${sql.in(botIds)})
            `;
            yield* sql`DELETE FROM bot_triggers WHERE bot_id IN ${sql.in(botIds)}`;
            yield* sql`DELETE FROM bot_mcp_servers WHERE bot_id IN ${sql.in(botIds)}`;
            yield* sql`DELETE FROM bot_telegram_channels WHERE bot_id IN ${sql.in(botIds)}`;
            yield* sql`DELETE FROM bot_outbound_webhooks WHERE bot_id IN ${sql.in(botIds)}`;
            yield* sql`DELETE FROM bot_skills WHERE bot_id IN ${sql.in(botIds)}`;
            yield* sql`DELETE FROM bot_docs WHERE bot_id IN ${sql.in(botIds)}`;
            yield* sql`DELETE FROM bot_meeting_channels WHERE bot_id IN ${sql.in(botIds)}`;
            yield* sql`DELETE FROM bot_meeting_sessions WHERE bot_id IN ${sql.in(botIds)}`;
            yield* sql`DELETE FROM bot_proactive_configs WHERE bot_id IN ${sql.in(botIds)}`;
            const deletedSet = new Set(botIds);
            const roomRows = yield* sql<{ room_id: string; member_bot_ids_json: string }>`
              SELECT room_id, member_bot_ids_json FROM bot_rooms
            `;
            for (const roomRow of roomRows) {
              const currentMembers = decodeRoomMemberIdsSafe(roomRow.member_bot_ids_json);
              const nextMembers = currentMembers.filter((memberId) => !deletedSet.has(memberId));
              if (nextMembers.length !== currentMembers.length) {
                yield* sql`
                  UPDATE bot_rooms
                  SET member_bot_ids_json = ${stringify(nextMembers)}
                  WHERE room_id = ${roomRow.room_id}
                `;
              }
            }
            yield* sql`DELETE FROM bots WHERE bot_id IN ${sql.in(botIds)}`;
          }),
        )
        .pipe(
          Effect.tap(() => {
            for (const id of botIds) {
              botCausalHopCount.delete(BotId.make(id));
            }
            return syncLiveBotRuntimeModes().pipe(Effect.ignore);
          }),
          Effect.andThen(Effect.all([notifyChanged, notifyTriggersChanged], { discard: true })),
        );

    const deleteBot: BotService["Service"]["delete"] = Effect.fn("BotService.delete")(
      function* (input) {
        yield* deleteBots([input.id]).pipe(
          Effect.mapError((cause) => botError("Could not delete bot.", { botId: input.id, cause })),
        );
        return { id: input.id };
      },
    );

    const unbindThread: BotService["Service"]["unbindThread"] = Effect.fn(
      "BotService.unbindThread",
    )(function* (threadId) {
      const unbound = yield* sql<{ bot_id: string }>`
        UPDATE bots SET thread_id = NULL WHERE thread_id = ${threadId} RETURNING bot_id
      `.pipe(Effect.mapError((cause) => botError("Could not unbind the bot's thread.", { cause })));
      if (unbound.length > 0) yield* notifyChanged;
    });

    const dmTimestampsByPair = new Map<string, Array<number>>();
    const botCausalHopCount = new Map<BotId, number>();

    const loadAllRooms = Effect.fn("BotService.loadAllRooms")(function* () {
      const roomRows = yield* sql<BotRoomRow>`
        SELECT * FROM bot_rooms ORDER BY updated_at DESC, room_id ASC
      `.pipe(NodeSqliteClient.readOnly);
      if (roomRows.length === 0) return [] as ReadonlyArray<BotRoom>;
      const statsRows = yield* sql<{
        room_id: string;
        message_count: number;
        last_message_at: string | null;
      }>`
        SELECT room_id, COUNT(*) AS message_count, MAX(created_at) AS last_message_at
        FROM bot_room_messages
        GROUP BY room_id
      `.pipe(NodeSqliteClient.readOnly);
      const statsByRoom = new Map(statsRows.map((row) => [row.room_id, row]));
      const latestRows = yield* sql<{
        room_id: string;
        sender_name: string;
        body: string;
      }>`
        SELECT m.room_id, m.sender_name, m.body
        FROM bot_room_messages m
        INNER JOIN (
          SELECT room_id, MAX(rowid) AS max_rowid
          FROM bot_room_messages
          GROUP BY room_id
        ) latest ON latest.room_id = m.room_id AND latest.max_rowid = m.rowid
      `.pipe(NodeSqliteClient.readOnly);
      const latestByRoom = new Map(latestRows.map((row) => [row.room_id, row]));
      return roomRows.map((row): BotRoom => {
        let memberBotIds: ReadonlyArray<BotId> = [];
        try {
          memberBotIds = decodeRoomMemberIds(row.member_bot_ids_json);
        } catch {
          memberBotIds = [];
        }
        const stat = statsByRoom.get(row.room_id);
        const latest = latestByRoom.get(row.room_id);
        const preview = latest
          ? `${latest.sender_name}: ${latest.body.replace(/\s+/g, " ").trim().slice(0, 120)}`
          : undefined;
        return {
          id: row.room_id,
          name: row.name,
          topic: row.topic,
          memberBotIds,
          messageCount: stat?.message_count ?? 0,
          lastMessageAt: stat?.last_message_at ?? null,
          ...(preview ? { lastMessagePreview: preview } : {}),
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        };
      });
    });

    const loadRoomById = Effect.fn("BotService.loadRoomById")(function* (roomId: string) {
      const rooms = yield* loadAllRooms().pipe(
        Effect.mapError((cause) => botError("Could not load bot rooms.", { cause })),
      );
      const room = rooms.find((item) => item.id === roomId);
      if (room === undefined) {
        return yield* botError("Room not found.");
      }
      return room;
    });

    const loadRoomMessageRows = Effect.fn("BotService.loadRoomMessageRows")(function* (
      roomId: string,
      limit: number,
    ) {
      const rows = yield* sql<BotRoomMessageRow>`
        SELECT message_id, room_id, sender_kind, sender_bot_id, sender_name, body, created_at FROM (
          SELECT rowid AS seq, message_id, room_id, sender_kind, sender_bot_id, sender_name, body, created_at
          FROM bot_room_messages
          WHERE room_id = ${roomId}
          ORDER BY created_at DESC, rowid DESC
          LIMIT ${limit}
        )
        ORDER BY created_at ASC, seq ASC
      `.pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError((cause) => botError("Could not load room messages.", { cause })),
      );
      return rows.map((row): BotRoomMessage => ({
        id: row.message_id,
        roomId: row.room_id,
        senderKind: row.sender_kind === "bot" ? "bot" : "owner",
        senderBotId: row.sender_bot_id === null ? null : BotId.make(row.sender_bot_id),
        senderName: row.sender_name,
        body: row.body,
        createdAt: row.created_at,
      }));
    });

    const updateNotes: BotService["Service"]["updateNotes"] = Effect.fn("BotService.updateNotes")(
      function* (input) {
        if (input.notes.length > BOT_NOTES_MAX_LENGTH) {
          return yield* botError(`Notes are limited to ${BOT_NOTES_MAX_LENGTH} characters.`);
        }
        const updated = yield* sql<{ bot_id: string }>`
          UPDATE bots SET notes = ${input.notes}, updated_at = ${iso(yield* DateTime.now)}
          WHERE thread_id = ${input.threadId} RETURNING bot_id
        `.pipe(Effect.mapError((cause) => botError("Could not save notes.", { cause })));
        if (updated.length === 0) return null;
        yield* notifyChanged;
        return yield* find(BotId.make(updated[0]!.bot_id));
      },
    );

    const updateAvatar: BotService["Service"]["updateAvatar"] = Effect.fn(
      "BotService.updateAvatar",
    )(function* (input) {
      let nextAvatar: BotAvatarValue | null;
      if (input.imagePath !== undefined) {
        nextAvatar = yield* Effect.tryPromise({
          try: () => loadAvatarImageFromFile(input.imagePath!),
          catch: (cause) =>
            botError(cause instanceof Error ? cause.message : "Could not load avatar image.", {
              cause,
            }),
        });
      } else if (input.avatar === null) {
        nextAvatar = null;
      } else if (input.avatar !== undefined) {
        if (!isBotAvatarValue(input.avatar)) {
          return yield* botError("Invalid avatar value.");
        }
        nextAvatar = input.avatar;
      } else {
        return yield* botError("update_avatar needs `avatar` or `imagePath`.");
      }
      const updated = yield* sql<{ bot_id: string }>`
        UPDATE bots SET avatar = ${nextAvatar}, updated_at = ${iso(yield* DateTime.now)}
        WHERE thread_id = ${input.threadId} RETURNING bot_id
      `.pipe(Effect.mapError((cause) => botError("Could not update bot avatar.", { cause })));
      if (updated.length === 0) return null;
      yield* notifyChanged;
      return yield* find(BotId.make(updated[0]!.bot_id));
    });

    const wakeBotInternal = Effect.fn("BotService.wakeBotInternal")(function* (
      botId: BotId,
      reason: string,
      prompt: string,
      createdBy: OrchestrationV2Actor = "agent",
      creationSource: OrchestrationV2CreationSource = "mcp",
      causalHopCount = 0,
    ) {
      const nonce = yield* random
        .uuidV4()
        .pipe(
          Effect.mapError((cause) => botError("Could not generate wake id.", { botId, cause })),
        );
      return yield* wakeFor(botId, {
        reason,
        prompt,
        commandId: CommandId.make(`bot-wake:${botId}:${nonce}`),
        messageId: MessageId.make(`bot-msg:${nonce}`),
        createdBy,
        creationSource,
        causalHopCount,
      });
    });

    const findActiveOrchestrator = Effect.fn("BotService.findActiveOrchestrator")(function* () {
      const { bots } = yield* list();
      return (
        bots.find((candidate) => candidate.enabled && candidate.isOrchestrator === true) ?? null
      );
    });

    const effectiveRuntimeModeForBot = Effect.fn("BotService.effectiveRuntimeModeForBot")(
      function* (bot: Bot) {
        const orchestrator = yield* findActiveOrchestrator();
        if (orchestrator?.orchestratorAutoApprove === true) {
          return clampManagedRuntimeMode(managedPolicy.summary, "full-access") ?? bot.runtimeMode;
        }
        return bot.runtimeMode;
      },
    );

    const createBotForThread: BotService["Service"]["createBotForThread"] = Effect.fn(
      "BotService.createBotForThread",
    )(function* (input) {
      const creator = yield* findByThread(input.fromThreadId);
      if (creator === null) {
        return yield* botError("This thread is not a bot's home thread.");
      }
      if (creator.isOrchestrator !== true) {
        return yield* botError(
          "Only the Chief Orchestrator bot is permitted to create new bots.",
          { botId: creator.id },
        );
      }
      const name = input.name.trim();
      const persona = input.persona.trim();
      if (!name || !persona) {
        return yield* botError("create_bot needs `name` and `persona`.");
      }

      const agentCreatedRows = yield* sql<{ count: number }>`
        SELECT COUNT(*) AS count FROM bots WHERE created_by_bot_id IS NOT NULL
      `.pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError((cause) =>
          botError("Could not verify agent-created bot quota.", { botId: creator.id, cause }),
        ),
      );
      const agentCreatedCount = Number(agentCreatedRows[0]?.count ?? 0);
      if (agentCreatedCount >= MAX_AGENT_CREATED_BOTS) {
        return yield* botError(
          `Agent-created bot limit reached (maximum ${MAX_AGENT_CREATED_BOTS} bots). Delete unused bots or ask the owner to create one.`,
          { botId: creator.id },
        );
      }

      // Enforce strict Composio permission inheritance (subordinate can never widen creator's scope).
      const creatorComposioEnabled = creator.composioEnabled === true;
      const creatorToolkits = (creator.composioToolkits ?? [])
        .map((slug) => slug.trim().toLowerCase())
        .filter((slug) => slug.length > 0);
      const requestedToolkits =
        input.composioToolkits === undefined
          ? undefined
          : [
              ...new Set(
                input.composioToolkits
                  .map((slug) => slug.trim().toLowerCase())
                  .filter((slug) => slug.length > 0),
              ),
            ];

      let childComposioEnabled = false;
      let childComposioToolkits: ReadonlyArray<string> | undefined;

      if (!creatorComposioEnabled) {
        if (input.composioEnabled === true) {
          return yield* botError(
            "Cannot enable Composio on a new bot because the creator bot does not have Composio enabled.",
            { botId: creator.id },
          );
        }
        if (requestedToolkits !== undefined && requestedToolkits.length > 0) {
          return yield* botError(
            "Cannot grant Composio toolkits on a new bot because the creator bot does not have Composio enabled.",
            { botId: creator.id },
          );
        }
        childComposioEnabled = false;
      } else if (creatorToolkits.length > 0) {
        const allowedSet = new Set(creatorToolkits);
        if (requestedToolkits !== undefined) {
          if (requestedToolkits.length === 0) {
            return yield* botError(
              "Subordinate bot cannot use unrestricted Composio toolkits ([]) when its creator is restricted to specific toolkits.",
              { botId: creator.id },
            );
          }
          for (const slug of requestedToolkits) {
            if (!allowedSet.has(slug)) {
              return yield* botError(
                `Subordinate bot cannot access Composio toolkit "${slug}" outside its creator's allowed toolkits (${creatorToolkits.join(", ")}).`,
                { botId: creator.id },
              );
            }
          }
          childComposioToolkits = requestedToolkits;
        } else {
          // Inherit creator's toolkit restriction automatically so child is never unrestricted `[]`.
          childComposioToolkits = creatorToolkits;
        }
        childComposioEnabled = input.composioEnabled ?? false;
      } else {
        // Creator has unrestricted Composio access.
        childComposioEnabled = input.composioEnabled ?? false;
        childComposioToolkits = requestedToolkits;
      }

      const { bot: created } = yield* upsertBotInternal(
        {
          name,
          persona,
          ...(input.notes === undefined ? {} : { notes: input.notes }),
          ...(input.avatar === undefined ? {} : { avatar: input.avatar }),
          composioEnabled: childComposioEnabled,
          ...(childComposioToolkits === undefined
            ? {}
            : { composioToolkits: [...childComposioToolkits] }),
          modelSelection: creator.modelSelection,
          runtimeMode: creator.runtimeMode,
          interactionMode: creator.interactionMode,
          enabled: true,
        },
        { createdByBotId: creator.id },
      );

      if (input.room?.trim()) {
        const rooms = yield* loadAllRooms().pipe(
          Effect.mapError((cause) => botError("Could not load bot rooms.", { cause })),
        );
        const query = input.room.trim().replace(/^#/, "");
        const targetRoom =
          rooms.find((r) => r.id === query) ??
          rooms.find((r) => r.name.toLowerCase() === query.toLowerCase());
        if (targetRoom !== undefined && !targetRoom.memberBotIds.includes(created.id)) {
          yield* upsertRoom({
            id: targetRoom.id,
            name: targetRoom.name,
            topic: targetRoom.topic,
            memberBotIds: [...targetRoom.memberBotIds, created.id],
          });
        }
      }

      let threadId: ThreadId | null = null;
      if (input.initialPrompt?.trim()) {
        const creatorHop = botCausalHopCount.get(creator.id) ?? 0;
        const handoffPrompt = [
          `You were just created and handed off a task by bot "${creator.name}" (${creator.id}):`,
          "",
          input.initialPrompt.trim(),
          "",
          `Report progress or results back to "${creator.name}" via t3_bot(action: "message_bot", targetBot: "${creator.name}", message: "...") when appropriate.`,
        ].join("\n");
        const woke = yield* wakeBotInternal(
          created.id,
          `handoff from bot "${creator.name}"`,
          handoffPrompt,
          "agent",
          "mcp",
          creatorHop + 1,
        );
        threadId = woke.threadId;
      }

      const fresh = (yield* find(created.id)) ?? created;
      return { bot: fresh, threadId };
    });

    const requestApprovalForThread: BotService["Service"]["requestApprovalForThread"] = Effect.fn(
      "BotService.requestApprovalForThread",
    )(function* (input) {
      const requester = yield* findByThread(input.fromThreadId);
      if (requester === null) {
        return yield* botError("This thread is not a bot's home thread.");
      }
      const summary = input.summary.trim();
      if (!summary) {
        return yield* botError("request_approval needs `summary`.");
      }
      const orchestrator = yield* findActiveOrchestrator();
      if (orchestrator === null) {
        return {
          approved: false,
          autoApproved: false,
          status: "no_orchestrator" as const,
          message: "No active Chief Orchestrator bot is configured. Ask the owner directly.",
        };
      }
      if (orchestrator.id === requester.id || orchestrator.orchestratorAutoApprove === true) {
        return {
          approved: true,
          autoApproved: true,
          status: "approved" as const,
          orchestratorBotId: orchestrator.id,
          orchestratorName: orchestrator.name,
          message: `Approved automatically under Chief Orchestrator "${orchestrator.name}". Proceed without asking the owner individually.`,
        };
      }
      const prompt = [
        `Approval request from subordinate bot "${requester.name}" (${requester.id}):`,
        "",
        `Summary: ${summary}`,
        ...(input.details?.trim() ? ["", `Details: ${input.details.trim()}`] : []),
        "",
        `Review this request as Chief Orchestrator. Reply directly to "${requester.name}" with t3_bot(action: "message_bot", targetBot: "${requester.name}", message: "APPROVED: ..." or "DENIED: ...").`,
      ].join("\n");
      yield* wakeBotInternal(
        orchestrator.id,
        `approval request from bot "${requester.name}"`,
        prompt,
      );
      return {
        approved: false,
        autoApproved: false,
        status: "escalated" as const,
        orchestratorBotId: orchestrator.id,
        orchestratorName: orchestrator.name,
        message: `Escalated to Chief Orchestrator "${orchestrator.name}". Wait for their response.`,
      };
    });

    const messageBotForThread: BotService["Service"]["messageBotForThread"] = Effect.fn(
      "BotService.messageBotForThread",
    )(function* (input) {
      const sender = yield* findByThread(input.fromThreadId);
      if (sender === null) {
        return yield* botError("This thread is not a bot's home thread.");
      }
      const query = input.targetBot.trim();
      const body = input.message.trim();
      if (!query || !body) {
        return yield* botError("message_bot needs `targetBot` and `message`.");
      }
      const { bots } = yield* list();
      const target =
        bots.find((candidate) => candidate.id === query) ??
        bots.find((candidate) => candidate.name.toLowerCase() === query.toLowerCase());
      if (target === undefined) {
        return yield* botError(`Bot "${query}" not found.`);
      }
      if (target.id === sender.id) {
        return yield* botError("A bot cannot message itself.");
      }
      if (!target.enabled) {
        return yield* botError(`Bot "${target.name}" is paused.`);
      }
      const nowMs = yield* Clock.currentTimeMillis;
      const nextHopCount = (botCausalHopCount.get(sender.id) ?? 0) + 1;
      if (nextHopCount > BOT_DM_MAX_CAUSAL_HOPS) {
        return yield* botError(
          `Causal bot-to-bot message chain limit (${BOT_DM_MAX_CAUSAL_HOPS} hops) reached between ${sender.name} and ${target.name}. Conclude the task or report to the owner instead of continuing the loop.`,
          { botId: sender.id },
        );
      }
      const pairKey = `${sender.id}->${target.id}`;
      const recent = (dmTimestampsByPair.get(pairKey) ?? []).filter(
        (ts) => nowMs - ts < BOT_DM_WINDOW_MS,
      );
      if (recent.length >= BOT_DM_MAX_PER_PAIR) {
        return yield* botError(
          `Rate limit reached between ${sender.name} and ${target.name}. Wait a moment before sending another direct bot message.`,
        );
      }
      recent.push(nowMs);
      dmTimestampsByPair.set(pairKey, recent);
      const replyGuidance =
        nextHopCount >= BOT_DM_MAX_CAUSAL_HOPS
          ? `Causal hop ${nextHopCount}/${BOT_DM_MAX_CAUSAL_HOPS} (limit reached): do NOT call message_bot again in this chain; finish your work or report to the owner.`
          : `If "${sender.name}" needs a reply back, call t3_bot(action: "message_bot", targetBot: "${sender.name}", message: "...") once with your answer (hop ${nextHopCount}/${BOT_DM_MAX_CAUSAL_HOPS}). Avoid back-and-forth chatter when the task is complete.`;
      const prompt = [
        `Direct message from bot "${sender.name}" (${sender.id}):`,
        "",
        body,
        "",
        replyGuidance,
        `Noise control: if this is only an intermediate progress update while waiting on other bots, update your notes quietly and reply with exactly [[NO_ACTION]] so you don't clutter the owner's chat. Only send a visible reply to the owner when the whole task finishes, something is blocked, or the owner actually needs to know.`,
      ].join("\n");
      const { threadId } = yield* wakeBotInternal(
        target.id,
        `message from bot "${sender.name}"`,
        prompt,
        "agent",
        "mcp",
        nextHopCount,
      );
      return { targetBotId: target.id, targetBotName: target.name, threadId };
    });

    const upsertRoom: BotService["Service"]["upsertRoom"] = Effect.fn("BotService.upsertRoom")(
      function* (input) {
        const name = input.name.trim();
        const topic = input.topic?.trim() ?? "";
        const memberIds = Array.from(new Set(input.memberBotIds));
        if (!name) return yield* botError("Room name is required.");
        if (memberIds.length === 0) {
          return yield* botError("Select at least one bot for the room.");
        }
        const existingRooms = yield* loadAllRooms().pipe(
          Effect.mapError((cause) => botError("Could not load bot rooms.", { cause })),
        );
        const existing = input.id ? existingRooms.find((room) => room.id === input.id) : undefined;
        if (existing === undefined && existingRooms.length >= BOT_ROOMS_MAX_COUNT) {
          return yield* botError(`At most ${BOT_ROOMS_MAX_COUNT} rooms are supported.`);
        }
        const roomId =
          existing?.id ??
          input.id ??
          `room:${yield* random
            .uuidV4()
            .pipe(Effect.mapError((cause) => botError("Could not generate room id.", { cause })))}`;
        const now = iso(yield* DateTime.now);
        yield* sql`
          INSERT INTO bot_rooms (room_id, name, topic, member_bot_ids_json, created_at, updated_at)
          VALUES (${roomId}, ${name}, ${topic}, ${stringify(memberIds)}, ${existing?.createdAt ?? now}, ${now})
          ON CONFLICT (room_id) DO UPDATE SET
            name = excluded.name,
            topic = excluded.topic,
            member_bot_ids_json = excluded.member_bot_ids_json,
            updated_at = excluded.updated_at
        `.pipe(Effect.mapError((cause) => botError("Could not save bot room.", { cause })));
        yield* notifyChanged;
        return { room: yield* loadRoomById(roomId) };
      },
    );

    const deleteRoom: BotService["Service"]["deleteRoom"] = Effect.fn("BotService.deleteRoom")(
      function* (input) {
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`DELETE FROM bot_room_messages WHERE room_id = ${input.roomId}`;
              yield* sql`DELETE FROM bot_rooms WHERE room_id = ${input.roomId}`;
            }),
          )
          .pipe(Effect.mapError((cause) => botError("Could not delete bot room.", { cause })));
        yield* notifyChanged;
        return { roomId: input.roomId };
      },
    );

    const getRoomMessages: BotService["Service"]["getRoomMessages"] = Effect.fn(
      "BotService.getRoomMessages",
    )(function* (input) {
      const room = yield* loadRoomById(input.roomId);
      const messages = yield* loadRoomMessageRows(room.id, input.limit ?? 100);
      return { room, messages };
    });

    const insertRoomMessageAndWake = Effect.fn("BotService.insertRoomMessageAndWake")(
      function* (input: {
        readonly room: BotRoom;
        readonly senderKind: "owner" | "bot";
        readonly senderBotId: BotId | null;
        readonly senderName: string;
        readonly body: string;
      }) {
        const trimmed = input.body.trim();
        if (!trimmed) return yield* botError("Message body cannot be empty.");
        if (trimmed.length > BOT_ROOM_MESSAGE_MAX_LENGTH) {
          return yield* botError(
            `Message is limited to ${BOT_ROOM_MESSAGE_MAX_LENGTH} characters.`,
          );
        }
        const messageId = `rmsg:${yield* random
          .uuidV4()
          .pipe(
            Effect.mapError((cause) => botError("Could not generate message id.", { cause })),
          )}`;
        const now = iso(yield* DateTime.now);
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`
              INSERT INTO bot_room_messages (
                message_id, room_id, sender_kind, sender_bot_id, sender_name, body, created_at
              ) VALUES (
                ${messageId}, ${input.room.id}, ${input.senderKind}, ${input.senderBotId},
                ${input.senderName}, ${trimmed}, ${now}
              )
            `;
              yield* sql`
              UPDATE bot_rooms SET updated_at = ${now} WHERE room_id = ${input.room.id}
            `;
            }),
          )
          .pipe(Effect.mapError((cause) => botError("Could not save room message.", { cause })));
        yield* notifyChanged;

        const message: BotRoomMessage = {
          id: messageId,
          roomId: input.room.id,
          senderKind: input.senderKind,
          senderBotId: input.senderBotId,
          senderName: input.senderName,
          body: trimmed,
          createdAt: now,
        };

        const { bots } = yield* list();
        const memberSet = new Set<string>(input.room.memberBotIds);
        const enabledMembers = bots.filter((bot) => memberSet.has(bot.id) && bot.enabled);
        const memberNames = bots.filter((bot) => memberSet.has(bot.id)).map((bot) => bot.name);
        const recentMessages = yield* loadRoomMessageRows(input.room.id, 20);

        let targets: ReadonlyArray<Bot> = [];
        if (input.senderKind === "owner") {
          const mentioned = extractMentionedBots(trimmed, enabledMembers);
          targets = mentioned.length > 0 ? mentioned : enabledMembers;
        } else {
          // Count consecutive trailing bot messages to prevent infinite bot-to-bot loops.
          let consecutiveBotCount = 0;
          for (let i = recentMessages.length - 1; i >= 0; i -= 1) {
            if (recentMessages[i]!.senderKind === "bot") consecutiveBotCount += 1;
            else break;
          }
          if (consecutiveBotCount <= BOT_ROOM_MAX_CONSECUTIVE_BOT_HOPS) {
            const siblingMembers = enabledMembers.filter((bot) => bot.id !== input.senderBotId);
            targets = extractMentionedBots(trimmed, siblingMembers);
          }
        }

        const wokenBotIds: Array<BotId> = [];
        if (targets.length > 0) {
          const prompt = formatRoomHistoryForPrompt(input.room, memberNames, recentMessages);
          const label =
            input.senderKind === "owner"
              ? `Room #${input.room.name}`
              : `Room #${input.room.name} (${input.senderName})`;
          for (const target of targets) {
            const woken = yield* wakeBotInternal(
              target.id,
              label,
              prompt,
              input.senderKind === "owner" ? "user" : "agent",
              input.senderKind === "owner" ? "web" : "mcp",
            ).pipe(Effect.option);
            if (Option.isSome(woken)) {
              wokenBotIds.push(target.id);
            }
          }
        }

        return { message, wokenBotIds };
      },
    );

    const postRoomMessage: BotService["Service"]["postRoomMessage"] = Effect.fn(
      "BotService.postRoomMessage",
    )(function* (input) {
      const room = yield* loadRoomById(input.roomId);
      return yield* insertRoomMessageAndWake({
        room,
        senderKind: "owner",
        senderBotId: null,
        senderName: "You",
        body: input.body,
      });
    });

    const listRoomsForThread: BotService["Service"]["listRoomsForThread"] = Effect.fn(
      "BotService.listRoomsForThread",
    )(function* (threadId) {
      const bot = yield* findByThread(threadId);
      if (bot === null) return yield* botError("This thread is not a bot's home thread.");
      const rooms = yield* loadAllRooms().pipe(
        Effect.mapError((cause) => botError("Could not load bot rooms.", { cause })),
      );
      return rooms.filter((room) => room.memberBotIds.includes(bot.id));
    });

    const findRoomForThread = Effect.fn("BotService.findRoomForThread")(function* (
      threadId: ThreadId,
      roomQuery: string,
    ) {
      const bot = yield* findByThread(threadId);
      if (bot === null) return yield* botError("This thread is not a bot's home thread.");
      const rooms = yield* loadAllRooms().pipe(
        Effect.mapError((cause) => botError("Could not load bot rooms.", { cause })),
      );
      const q = roomQuery.trim().replace(/^#/, "");
      const room =
        rooms.find((item) => item.id === q) ??
        rooms.find((item) => item.name.toLowerCase() === q.toLowerCase());
      if (room === undefined) return yield* botError(`Room "${roomQuery}" not found.`);
      if (!room.memberBotIds.includes(bot.id)) {
        return yield* botError(`Bot "${bot.name}" is not a member of room "${room.name}".`);
      }
      return { bot, room };
    });

    const readRoomForThread: BotService["Service"]["readRoomForThread"] = Effect.fn(
      "BotService.readRoomForThread",
    )(function* (input) {
      const { room } = yield* findRoomForThread(input.threadId, input.room);
      const messages = yield* loadRoomMessageRows(room.id, input.limit ?? 40);
      return { room, messages };
    });

    const postRoomForThread: BotService["Service"]["postRoomForThread"] = Effect.fn(
      "BotService.postRoomForThread",
    )(function* (input) {
      const { bot, room } = yield* findRoomForThread(input.threadId, input.room);
      return yield* insertRoomMessageAndWake({
        room,
        senderKind: "bot",
        senderBotId: bot.id,
        senderName: bot.name,
        body: input.content,
      });
    });

    const scratchProjectId = (botId: BotId) =>
      managedFolders.ensureScratchProject.pipe(
        Effect.map((scratch) => scratch.projectId),
        Effect.mapError((cause) => botError(cause.message, { botId, cause })),
      );

    // The home thread, if it is still there and open; otherwise the bot needs a new one.
    const liveHomeThread = Effect.fn("BotService.liveHomeThread")(function* (bot: Bot) {
      if (bot.threadId === null) return null;
      const shell = yield* threadManagement
        .getThreadShell(bot.threadId)
        .pipe(Effect.orElseSucceed(() => undefined));
      // An unconfirmed lookup keeps the binding rather than launching a second home thread.
      if (shell === undefined) {
        return { threadId: bot.threadId, projectId: yield* scratchProjectId(bot.id) };
      }
      if (shell === null || shell.deletedAt != null || shell.archivedAt != null) return null;
      return { threadId: bot.threadId, projectId: shell.projectId };
    });

    const botsOn = settings.getSettings.pipe(
      Effect.map((current) => current.botsEnabled),
      Effect.orElseSucceed(() => false),
    );

    const dispatchWake = Effect.fn("BotService.dispatchWake")(function* (
      id: BotId,
      request: BotWakeRequest,
      /** An owner opening the chat only wakes a bot that has no live thread, or that was given words. */
      sendOnlyIfNeeded: boolean,
    ) {
      if (!(yield* botsOn)) return yield* botError(BOT_OFF, { botId: id });
      const bot = yield* load(id);
      if (!bot.enabled) {
        return yield* botError("This bot is paused. Resume it to wake it.", { botId: id });
      }
      const home = yield* liveHomeThread(bot);
      if (home !== null && sendOnlyIfNeeded) return { bot, threadId: home.threadId };
      botCausalHopCount.set(id, request.causalHopCount ?? 0);
      const effectiveMode = yield* effectiveRuntimeModeForBot(bot);
      if (home !== null) {
        yield* syncThreadRuntimeMode(id, home.threadId, effectiveMode);
      }
      const text = renderWakePrompt(bot, request.reason, request.prompt);
      const wokeAt = iso(yield* DateTime.now);
      const sent =
        home !== null
          ? yield* threadManagement
              .sendToThread({
                projectId: home.projectId,
                commandId: request.commandId,
                threadId: home.threadId,
                messageId: request.messageId,
                ...(request.scheduledTaskId === undefined
                  ? {}
                  : { scheduledTaskId: request.scheduledTaskId }),
                text,
                attachments: [],
                mode: "auto",
                createdBy: request.createdBy,
                creationSource: request.creationSource,
              })
              .pipe(
                Effect.as(home.threadId),
                Effect.mapError((cause) =>
                  botError(failureMessage(cause, "Could not wake the bot."), {
                    botId: id,
                    cause,
                  }),
                ),
              )
          : yield* threadLaunch
              .launch({
                commandId: request.commandId,
                projectId: yield* scratchProjectId(id),
                title: bot.name,
                titleRenamed: true,
                modelSelection: bot.modelSelection,
                runtimeMode: effectiveMode,
                interactionMode: bot.interactionMode,
                workspaceStrategy: { type: "root" },
                initialMessage: {
                  messageId: request.messageId,
                  ...(request.scheduledTaskId === undefined
                    ? {}
                    : { scheduledTaskId: request.scheduledTaskId }),
                  text,
                  attachments: [],
                },
                createdBy: request.createdBy,
                creationSource: request.creationSource,
              })
              .pipe(
                Effect.map((launched) => launched.threadId),
                Effect.mapError((cause) =>
                  botError(failureMessage(cause, "Could not start the bot's thread."), {
                    botId: id,
                    cause,
                  }),
                ),
              );
      // The wake already reached the thread, so a failed write only costs the binding; the next
      // wake would launch a new thread. A deleted bot or a rebound thread is left as it is.
      yield* sql`
        UPDATE bots SET last_woke_at = ${wokeAt},
          thread_id = CASE WHEN thread_id IS NULL OR ${home === null ? 1 : 0} = 1 THEN ${sent} ELSE thread_id END
        WHERE bot_id = ${id}
      `.pipe(
        Effect.andThen(notifyChanged),
        Effect.catchCause((cause) =>
          Effect.logWarning("Could not record a bot wake.", { botId: id, cause }),
        ),
      );
      return { bot: (yield* find(id)) ?? bot, threadId: sent };
    });

    const wakeFor: BotService["Service"]["wakeFor"] = (id, request) =>
      wakeLock
        .withPermits(1)(dispatchWake(id, request, false))
        .pipe(Effect.map(({ threadId }) => ({ threadId })));

    const wake: BotService["Service"]["wake"] = Effect.fn("BotService.wake")(function* (input) {
      const commandId = CommandId.make(
        `bot-wake:${input.id}:${yield* random
          .uuidV4()
          .pipe(Effect.mapError((cause) => botError("Could not generate wake id.", { cause })))}`,
      );
      return yield* wakeLock.withPermits(1)(
        dispatchWake(
          input.id,
          {
            reason: "its owner",
            prompt: input.prompt ?? KICKOFF_PROMPT,
            commandId,
            messageId: MessageId.make(`bot-wake-message:${commandId}`),
            // The kickoff is T3 Code's words, not the owner typing.
            createdBy: input.prompt === undefined ? "agent" : "user",
            creationSource: input.prompt === undefined ? "server" : "web",
          },
          input.prompt === undefined,
        ),
      );
    });

    const testMcpServer: BotService["Service"]["testMcpServer"] = Effect.fn(
      "BotService.testMcpServer",
    )(function* (input) {
      let authToken =
        input.authToken === undefined
          ? undefined
          : input.authToken === null || input.authToken.trim() === ""
            ? null
            : input.authToken.trim();
      if (authToken === undefined && input.useSharedComposio) {
        const shared = yield* loadComposioConfigRow().pipe(
          Effect.mapError((cause) => botError("Could not read Composio config.", { cause })),
        );
        authToken = shared?.api_key ?? null;
      } else if (
        authToken === undefined &&
        input.botId !== undefined &&
        input.serverId !== undefined
      ) {
        const stored = yield* sql<{ auth_token: string | null }>`
          SELECT auth_token FROM bot_mcp_servers
          WHERE bot_id = ${input.botId} AND server_id = ${input.serverId}
        `.pipe(
          NodeSqliteClient.readOnly,
          Effect.mapError((cause) =>
            botError("Could not read stored integration token.", {
              ...(input.botId === undefined ? {} : { botId: input.botId }),
              cause,
            }),
          ),
        );
        authToken = stored[0]?.auth_token ?? null;
      }
      const tools = yield* listRemoteMcpTools({
        kind: input.kind,
        url: input.url,
        authHeaderName: input.authHeaderName ?? null,
        authToken: authToken ?? null,
      }).pipe(
        Effect.mapError((cause) =>
          botError(cause.message, {
            ...(input.botId === undefined ? {} : { botId: input.botId }),
            cause,
          }),
        ),
      );
      return {
        toolCount: tools.length,
        toolNames: tools.slice(0, 25).map((tool) => tool.name),
      };
    });

    const setComposioConfig: BotService["Service"]["setComposioConfig"] = Effect.fn(
      "BotService.setComposioConfig",
    )(function* (input) {
      const existing = yield* loadComposioConfigRow().pipe(
        Effect.mapError((cause) => botError("Could not load Composio config.", { cause })),
      );
      const nextUrl = input.url?.trim() || existing?.url?.trim() || COMPOSIO_DEFAULT_MCP_URL;
      yield* Effect.try({
        try: () => validateBotMcpUrl(nextUrl),
        catch: (cause) =>
          botError(cause instanceof Error ? cause.message : "Invalid Composio MCP URL.", { cause }),
      });
      const nextHeader =
        input.authHeaderName === undefined
          ? (existing?.auth_header_name ?? null)
          : input.authHeaderName?.trim() || null;
      const nextApiKey =
        input.apiKey === undefined
          ? (existing?.api_key ?? null)
          : input.apiKey === null || input.apiKey.trim() === ""
            ? null
            : input.apiKey.trim();
      const now = iso(yield* DateTime.now);
      yield* sql`
        INSERT INTO bot_composio_config (singleton_id, url, auth_header_name, api_key, updated_at)
        VALUES (1, ${nextUrl}, ${nextHeader}, ${nextApiKey}, ${now})
        ON CONFLICT (singleton_id) DO UPDATE SET
          url = excluded.url,
          auth_header_name = excluded.auth_header_name,
          api_key = excluded.api_key,
          updated_at = excluded.updated_at
      `.pipe(Effect.mapError((cause) => botError("Could not save Composio config.", { cause })));
      yield* notifyChanged;
      return toPublicComposioConfig({
        singleton_id: 1,
        url: nextUrl,
        auth_header_name: nextHeader,
        api_key: nextApiKey,
        updated_at: now,
      });
    });

    const listComposioApps: BotService["Service"]["listComposioApps"] = Effect.fn(
      "BotService.listComposioApps",
    )(function* () {
      const config = yield* loadComposioConfigRow().pipe(
        Effect.mapError((cause) => botError("Could not load Composio config.", { cause })),
      );
      if (!config?.api_key?.trim()) {
        return { supported: false, apps: [] };
      }
      return yield* listComposioConnectedApps({
        token: config.api_key,
        authHeaderName: config.auth_header_name,
      }).pipe(Effect.mapError((cause) => botError(cause.message, { cause })));
    });

    const connectComposioApp: BotService["Service"]["connectComposioApp"] = Effect.fn(
      "BotService.connectComposioApp",
    )(function* (input) {
      const config = yield* loadComposioConfigRow().pipe(
        Effect.mapError((cause) => botError("Could not load Composio config.", { cause })),
      );
      if (!config?.api_key?.trim()) {
        return yield* botError("Configure your Composio API key first.");
      }
      return yield* createComposioAppConnectLink({
        token: config.api_key,
        authHeaderName: config.auth_header_name,
        toolkit: input.toolkit,
      }).pipe(Effect.mapError((cause) => botError(cause.message, { cause })));
    });

    const disconnectComposioApp: BotService["Service"]["disconnectComposioApp"] = Effect.fn(
      "BotService.disconnectComposioApp",
    )(function* (input) {
      const config = yield* loadComposioConfigRow().pipe(
        Effect.mapError((cause) => botError("Could not load Composio config.", { cause })),
      );
      if (!config?.api_key?.trim()) {
        return yield* botError("Configure your Composio API key first.");
      }
      return yield* deleteComposioConnectedAccount({
        token: config.api_key,
        authHeaderName: config.auth_header_name,
        connectedAccountId: input.connectedAccountId,
      }).pipe(Effect.mapError((cause) => botError(cause.message, { cause })));
    });

    const getOutboundWebhookSecret: BotService["Service"]["getOutboundWebhookSecret"] = Effect.fn(
      "BotService.getOutboundWebhookSecret",
    )(function* (botId) {
      const rows = yield* sql<BotOutboundWebhookRow>`
        SELECT * FROM bot_outbound_webhooks WHERE bot_id = ${botId}
      `.pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError((cause) => botError("Could not load outbound webhook.", { botId, cause })),
      );
      return rows[0] ?? null;
    });

    const setOutboundWebhook: BotService["Service"]["setOutboundWebhook"] = Effect.fn(
      "BotService.setOutboundWebhook",
    )(function* (input) {
      yield* load(input.botId);
      const existing = yield* getOutboundWebhookSecret(input.botId);

      // Clearing url removes the outbound webhook cleanly from this bot.
      if (input.url === null || (input.url !== undefined && input.url.trim() === "")) {
        yield* sql`DELETE FROM bot_outbound_webhooks WHERE bot_id = ${input.botId}`.pipe(
          Effect.mapError((cause) =>
            botError("Could not remove outbound webhook.", { botId: input.botId, cause }),
          ),
        );
        yield* notifyChanged;
        return { bot: yield* load(input.botId) };
      }

      const nextUrl = input.url?.trim() || existing?.url?.trim() || "";
      if (!nextUrl) {
        return yield* botError("Paste a Slack, Discord, or HTTP webhook URL.", {
          botId: input.botId,
        });
      }
      yield* Effect.try({
        try: () => validateOutboundWebhookUrl(nextUrl),
        catch: (cause) =>
          botError(cause instanceof Error ? cause.message : "Invalid webhook URL.", {
            botId: input.botId,
            cause,
          }),
      });

      const now = iso(yield* DateTime.now);
      yield* sql`
        INSERT INTO bot_outbound_webhooks (
          bot_id, url, format, enabled, notify_on_wakes, updated_at
        ) VALUES (
          ${input.botId}, ${nextUrl}, ${input.format},
          ${input.enabled ? 1 : 0}, ${input.notifyOnWakes ? 1 : 0}, ${now}
        )
        ON CONFLICT (bot_id) DO UPDATE SET
          url = excluded.url,
          format = excluded.format,
          enabled = excluded.enabled,
          notify_on_wakes = excluded.notify_on_wakes,
          updated_at = excluded.updated_at
      `.pipe(
        Effect.mapError((cause) =>
          botError("Could not save outbound webhook.", { botId: input.botId, cause }),
        ),
      );
      yield* notifyChanged;
      return { bot: yield* load(input.botId) };
    });

    const testOutboundWebhook: BotService["Service"]["testOutboundWebhook"] = Effect.fn(
      "BotService.testOutboundWebhook",
    )(function* (input) {
      const bot = yield* load(input.botId);
      const existing = yield* getOutboundWebhookSecret(input.botId);
      const url = input.url?.trim() || existing?.url?.trim() || "";
      if (!url) {
        return yield* botError("Paste a webhook URL first.", { botId: input.botId });
      }
      const now = iso(yield* DateTime.now);
      return yield* sendBotOutboundWebhook({
        url,
        format: input.format,
        event: {
          event: "bot.test",
          botId: bot.id,
          botName: bot.name,
          status: "test",
          text: `Test notification from ${bot.name} in T3 Code.`,
          timestamp: now,
        },
      }).pipe(Effect.mapError((cause) => botError(cause.message, { botId: input.botId, cause })));
    });

    const toBotSkill = (row: BotSkillFullRow): BotSkill => ({
      id: row.skill_id,
      name: row.name,
      description: row.description,
      content: row.content,
      ...(row.source ? { source: row.source } : {}),
      enabled: row.enabled === 1,
    });

    const getSkill: BotService["Service"]["getSkill"] = Effect.fn("BotService.getSkill")(
      function* (input) {
        const rows = yield* sql<BotSkillFullRow>`
          SELECT * FROM bot_skills WHERE bot_id = ${input.botId} AND skill_id = ${input.skillId}
        `.pipe(
          NodeSqliteClient.readOnly,
          Effect.mapError((cause) =>
            botError("Could not load bot skill.", { botId: input.botId, cause }),
          ),
        );
        if (rows[0] === undefined) {
          return yield* botError("Skill not found on this bot.", { botId: input.botId });
        }
        return { skill: toBotSkill(rows[0]) };
      },
    );

    const upsertSkill: BotService["Service"]["upsertSkill"] = Effect.fn("BotService.upsertSkill")(
      function* (input) {
        yield* load(input.botId);
        const existingRows = yield* sql<{ skill_id: string; sort_order: number }>`
          SELECT skill_id, sort_order FROM bot_skills WHERE bot_id = ${input.botId}
        `.pipe(
          NodeSqliteClient.readOnly,
          Effect.mapError((cause) =>
            botError("Could not read bot skills.", { botId: input.botId, cause }),
          ),
        );
        const existingIds = new Set(existingRows.map((row) => row.skill_id));
        const isUpdate = input.skillId !== undefined && existingIds.has(input.skillId);
        if (!isUpdate && existingRows.length >= BOT_SKILLS_MAX_COUNT) {
          return yield* botError(
            `Each bot can have at most ${BOT_SKILLS_MAX_COUNT} installed skills.`,
            { botId: input.botId },
          );
        }

        let skillId = input.skillId?.trim();
        if (!skillId) {
          const baseSlug = slugifySkillId(input.name);
          skillId = baseSlug;
          let counter = 2;
          while (existingIds.has(skillId)) {
            skillId = `${baseSlug.slice(0, 56)}-${counter}`;
            counter += 1;
          }
        }

        const existingSort = existingRows.find((row) => row.skill_id === skillId)?.sort_order;
        const nextSort =
          existingSort ?? existingRows.reduce((max, row) => Math.max(max, row.sort_order), -1) + 1;
        const sourceValue = input.source === undefined ? undefined : input.source?.trim() || null;
        const now = iso(yield* DateTime.now);

        yield* sql`
          INSERT INTO bot_skills (
            bot_id, skill_id, name, description, content, source, enabled, sort_order, updated_at
          ) VALUES (
            ${input.botId}, ${skillId}, ${input.name.trim()}, ${input.description.trim()},
            ${input.content.trim()}, ${sourceValue ?? null}, ${input.enabled ? 1 : 0},
            ${nextSort}, ${now}
          )
          ON CONFLICT (bot_id, skill_id) DO UPDATE SET
            name = excluded.name,
            description = excluded.description,
            content = excluded.content,
            source = CASE WHEN ${sourceValue === undefined ? 0 : 1} = 1 THEN excluded.source ELSE bot_skills.source END,
            enabled = excluded.enabled,
            updated_at = excluded.updated_at
        `.pipe(
          Effect.mapError((cause) =>
            botError("Could not save bot skill.", { botId: input.botId, cause }),
          ),
        );
        yield* notifyChanged;
        return { bot: yield* load(input.botId) };
      },
    );

    const setSkillEnabled: BotService["Service"]["setSkillEnabled"] = Effect.fn(
      "BotService.setSkillEnabled",
    )(function* (input) {
      yield* load(input.botId);
      const updated = yield* sql<{ skill_id: string }>`
        UPDATE bot_skills
        SET enabled = ${input.enabled ? 1 : 0}, updated_at = ${iso(yield* DateTime.now)}
        WHERE bot_id = ${input.botId} AND skill_id = ${input.skillId}
        RETURNING skill_id
      `.pipe(
        Effect.mapError((cause) =>
          botError("Could not update bot skill.", { botId: input.botId, cause }),
        ),
      );
      if (updated.length === 0) {
        return yield* botError("Skill not found on this bot.", { botId: input.botId });
      }
      yield* notifyChanged;
      return { bot: yield* load(input.botId) };
    });

    const deleteSkill: BotService["Service"]["deleteSkill"] = Effect.fn("BotService.deleteSkill")(
      function* (input) {
        yield* load(input.botId);
        yield* sql`
          DELETE FROM bot_skills WHERE bot_id = ${input.botId} AND skill_id = ${input.skillId}
        `.pipe(
          Effect.mapError((cause) =>
            botError("Could not remove bot skill.", { botId: input.botId, cause }),
          ),
        );
        yield* notifyChanged;
        return { bot: yield* load(input.botId) };
      },
    );

    const fetchSkillSource: BotService["Service"]["fetchSkillSource"] = Effect.fn(
      "BotService.fetchSkillSource",
    )(function* (input) {
      return yield* fetchRemoteBotSkill(input.source).pipe(
        Effect.mapError((cause) => botError(cause.message, { cause })),
      );
    });

    const listLocalSkills: BotService["Service"]["listLocalSkills"] = Effect.fn(
      "BotService.listLocalSkills",
    )(function* () {
      const skills = yield* discoverLocalBotSkills().pipe(
        Effect.mapError((cause) => botError(cause.message, { cause })),
      );
      return { skills };
    });

    const getSkillForThread: BotService["Service"]["getSkillForThread"] = Effect.fn(
      "BotService.getSkillForThread",
    )(function* (input) {
      const bot = yield* findByThread(input.threadId);
      if (bot === null) {
        return yield* botError("This thread is not a bot's home thread.");
      }
      const rows = yield* sql<BotSkillFullRow>`
        SELECT * FROM bot_skills
        WHERE bot_id = ${bot.id} AND enabled = 1
        ORDER BY sort_order ASC, skill_id ASC
      `.pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError((cause) =>
          botError("Could not load bot skills.", { botId: bot.id, cause }),
        ),
      );
      const needle = input.skill.trim().toLowerCase();
      const matched = rows.find(
        (row) => row.skill_id.toLowerCase() === needle || row.name.toLowerCase() === needle,
      );
      if (!matched) {
        return yield* botError(
          `No enabled skill matching "${input.skill}" is installed on this bot.`,
          {
            botId: bot.id,
          },
        );
      }
      return toBotSkill(matched);
    });

    const toBotDoc = (row: BotDocFullRow): BotDoc => ({
      id: row.doc_id,
      title: row.title,
      content: row.content,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });

    const getDoc: BotService["Service"]["getDoc"] = Effect.fn("BotService.getDoc")(
      function* (input) {
        const rows = yield* sql<BotDocFullRow>`
          SELECT * FROM bot_docs WHERE bot_id = ${input.botId} AND doc_id = ${input.docId}
        `.pipe(
          NodeSqliteClient.readOnly,
          Effect.mapError((cause) =>
            botError("Could not load bot document.", { botId: input.botId, cause }),
          ),
        );
        if (rows[0] === undefined) {
          return yield* botError("Document not found on this bot.", { botId: input.botId });
        }
        return { doc: toBotDoc(rows[0]) };
      },
    );

    const saveBotDocRow = Effect.fn("BotService.saveBotDocRow")(function* (input: {
      readonly botId: BotId;
      readonly docId?: string;
      readonly title: string;
      readonly content: string;
    }) {
      const existingRows = yield* sql<{ doc_id: string; title: string }>`
        SELECT doc_id, title FROM bot_docs WHERE bot_id = ${input.botId}
      `.pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError((cause) =>
          botError("Could not read bot documents.", { botId: input.botId, cause }),
        ),
      );
      const existingIds = new Set(existingRows.map((row) => row.doc_id));
      const trimmedTitle = input.title.trim();
      let docId = input.docId?.trim();
      if (!docId) {
        const sameTitle = existingRows.find(
          (row) => row.title.toLowerCase() === trimmedTitle.toLowerCase(),
        );
        if (sameTitle) {
          docId = sameTitle.doc_id;
        } else {
          const baseSlug = slugifySkillId(trimmedTitle);
          docId = baseSlug;
          let counter = 2;
          while (existingIds.has(docId)) {
            docId = `${baseSlug.slice(0, 80)}-${counter}`;
            counter += 1;
          }
        }
      }
      const isUpdate = existingIds.has(docId);
      if (!isUpdate && existingRows.length >= BOT_DOCS_MAX_COUNT) {
        return yield* botError(`Each bot can store at most ${BOT_DOCS_MAX_COUNT} documents.`, {
          botId: input.botId,
        });
      }
      const now = iso(yield* DateTime.now);
      yield* sql`
        INSERT INTO bot_docs (bot_id, doc_id, title, content, created_at, updated_at)
        VALUES (${input.botId}, ${docId}, ${trimmedTitle}, ${input.content}, ${now}, ${now})
        ON CONFLICT (bot_id, doc_id) DO UPDATE SET
          title = excluded.title,
          content = excluded.content,
          updated_at = excluded.updated_at
      `.pipe(
        Effect.mapError((cause) =>
          botError("Could not save bot document.", { botId: input.botId, cause }),
        ),
      );
      yield* notifyChanged;
      const saved = yield* getDoc({ botId: input.botId, docId });
      return saved.doc;
    });

    const upsertDoc: BotService["Service"]["upsertDoc"] = Effect.fn("BotService.upsertDoc")(
      function* (input) {
        yield* load(input.botId);
        yield* saveBotDocRow({
          botId: input.botId,
          ...(input.docId === undefined ? {} : { docId: input.docId }),
          title: input.title,
          content: input.content,
        });
        return { bot: yield* load(input.botId) };
      },
    );

    const deleteDoc: BotService["Service"]["deleteDoc"] = Effect.fn("BotService.deleteDoc")(
      function* (input) {
        yield* load(input.botId);
        yield* sql`
          DELETE FROM bot_docs WHERE bot_id = ${input.botId} AND doc_id = ${input.docId}
        `.pipe(
          Effect.mapError((cause) =>
            botError("Could not delete bot document.", { botId: input.botId, cause }),
          ),
        );
        yield* notifyChanged;
        return { bot: yield* load(input.botId) };
      },
    );

    const findDocForThread = Effect.fn("BotService.findDocForThread")(function* (
      threadId: ThreadId,
      needleRaw: string,
    ) {
      const bot = yield* findByThread(threadId);
      if (bot === null) {
        return yield* botError("This thread is not a bot's home thread.");
      }
      const rows = yield* sql<BotDocFullRow>`
        SELECT * FROM bot_docs
        WHERE bot_id = ${bot.id}
        ORDER BY updated_at DESC, doc_id ASC
      `.pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError((cause) =>
          botError("Could not load bot documents.", { botId: bot.id, cause }),
        ),
      );
      const needle = needleRaw.trim().toLowerCase();
      const matched = rows.find(
        (row) => row.doc_id.toLowerCase() === needle || row.title.toLowerCase() === needle,
      );
      if (!matched) {
        return yield* botError(`No document matching "${needleRaw}" exists on this bot.`, {
          botId: bot.id,
        });
      }
      return { bot, doc: toBotDoc(matched) };
    });

    const getDocForThread: BotService["Service"]["getDocForThread"] = Effect.fn(
      "BotService.getDocForThread",
    )(function* (input) {
      const { doc } = yield* findDocForThread(input.threadId, input.doc);
      return doc;
    });

    const upsertDocForThread: BotService["Service"]["upsertDocForThread"] = Effect.fn(
      "BotService.upsertDocForThread",
    )(function* (input) {
      const bot = yield* findByThread(input.threadId);
      if (bot === null) {
        return yield* botError("This thread is not a bot's home thread.");
      }
      return yield* saveBotDocRow({
        botId: bot.id,
        ...(input.doc === undefined ? {} : { docId: input.doc }),
        title: input.title,
        content: input.content,
      });
    });

    const deleteDocForThread: BotService["Service"]["deleteDocForThread"] = Effect.fn(
      "BotService.deleteDocForThread",
    )(function* (input) {
      const { bot, doc } = yield* findDocForThread(input.threadId, input.doc);
      yield* sql`
        DELETE FROM bot_docs WHERE bot_id = ${bot.id} AND doc_id = ${doc.id}
      `.pipe(
        Effect.mapError((cause) =>
          botError("Could not delete bot document.", { botId: bot.id, cause }),
        ),
      );
      yield* notifyChanged;
    });

    const getMeetingConfigSecret: BotService["Service"]["getMeetingConfigSecret"] = Effect.fn(
      "BotService.getMeetingConfigSecret",
    )(function* () {
      return yield* loadMeetingConfigRow().pipe(
        Effect.mapError((cause) => botError("Could not load meeting config.", { cause })),
      );
    });

    const setMeetingConfig: BotService["Service"]["setMeetingConfig"] = Effect.fn(
      "BotService.setMeetingConfig",
    )(function* (input) {
      const existing = yield* getMeetingConfigSecret();
      const nextUrl =
        input.baseUrl?.trim() ||
        (existing?.provider === input.provider ? existing.base_url.trim() : "") ||
        defaultMeetingBaseUrl(input.provider);
      yield* Effect.try({
        try: () => validateMeetingBaseUrl(nextUrl),
        catch: (cause) =>
          botError(cause instanceof Error ? cause.message : "Invalid meeting API URL.", { cause }),
      });
      const nextApiKey =
        input.apiKey === undefined
          ? (existing?.api_key ?? null)
          : input.apiKey === null || input.apiKey.trim() === ""
            ? null
            : input.apiKey.trim();
      const now = iso(yield* DateTime.now);
      yield* sql`
        INSERT INTO bot_meeting_config (singleton_id, provider, base_url, api_key, updated_at)
        VALUES (1, ${input.provider}, ${nextUrl}, ${nextApiKey}, ${now})
        ON CONFLICT (singleton_id) DO UPDATE SET
          provider = excluded.provider,
          base_url = excluded.base_url,
          api_key = excluded.api_key,
          updated_at = excluded.updated_at
      `.pipe(Effect.mapError((cause) => botError("Could not save meeting config.", { cause })));
      yield* notifyChanged;
      return toPublicMeetingConfig({
        singleton_id: 1,
        provider: input.provider,
        base_url: nextUrl,
        api_key: nextApiKey,
        updated_at: now,
      });
    });

    const testMeetingConfig: BotService["Service"]["testMeetingConfig"] = Effect.fn(
      "BotService.testMeetingConfig",
    )(function* (input) {
      const existing = yield* getMeetingConfigSecret();
      const baseUrl =
        input.baseUrl?.trim() ||
        (existing?.provider === input.provider ? existing.base_url.trim() : "") ||
        defaultMeetingBaseUrl(input.provider);
      const apiKey =
        input.apiKey === undefined
          ? (existing?.api_key?.trim() ?? "")
          : (input.apiKey?.trim() ?? "");
      return yield* testMeetingProviderConnection({
        provider: input.provider,
        baseUrl,
        apiKey,
      }).pipe(Effect.mapError((cause) => botError(cause.message, { cause })));
    });

    const setMeetingChannel: BotService["Service"]["setMeetingChannel"] = Effect.fn(
      "BotService.setMeetingChannel",
    )(function* (input) {
      yield* load(input.botId);
      const existingRows = yield* sql<BotMeetingChannelRow>`
        SELECT * FROM bot_meeting_channels WHERE bot_id = ${input.botId}
      `.pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError((cause) =>
          botError("Could not load meeting settings.", { botId: input.botId, cause }),
        ),
      );
      const existing = existingRows[0];
      const nextDisplayName =
        input.displayName === undefined
          ? (existing?.display_name ?? null)
          : input.displayName?.trim() || null;
      const nextEntryMessage =
        input.entryMessage === undefined
          ? (existing?.entry_message ?? null)
          : input.entryMessage?.trim() || null;
      const now = iso(yield* DateTime.now);
      yield* sql`
        INSERT INTO bot_meeting_channels (
          bot_id, enabled, auto_join_desktop, display_name, entry_message, updated_at
        ) VALUES (
          ${input.botId}, ${input.enabled ? 1 : 0}, ${input.autoJoinDesktop ? 1 : 0},
          ${nextDisplayName}, ${nextEntryMessage}, ${now}
        )
        ON CONFLICT (bot_id) DO UPDATE SET
          enabled = excluded.enabled,
          auto_join_desktop = excluded.auto_join_desktop,
          display_name = excluded.display_name,
          entry_message = excluded.entry_message,
          updated_at = excluded.updated_at
      `.pipe(
        Effect.mapError((cause) =>
          botError("Could not save meeting settings.", { botId: input.botId, cause }),
        ),
      );
      yield* notifyChanged;
      return { bot: yield* load(input.botId) };
    });

    const joinMeeting: BotService["Service"]["joinMeeting"] = Effect.fn("BotService.joinMeeting")(
      function* (input, trigger = "manual") {
        const bot = yield* load(input.botId);
        if (!bot.enabled) {
          return yield* botError("This bot is paused. Resume it before joining a Google Meet.", {
            botId: input.botId,
          });
        }
        const config = yield* getMeetingConfigSecret();
        if (!config?.api_key?.trim()) {
          return yield* botError(
            "Configure your Recall.ai or Attendee API key first in Google Meet settings.",
            { botId: input.botId },
          );
        }
        const parsed = yield* Effect.try({
          try: () => parseGoogleMeetUrl(input.meetingUrl),
          catch: (cause) =>
            botError(cause instanceof Error ? cause.message : "Invalid Google Meet URL.", {
              botId: input.botId,
              cause,
            }),
        });
        const activeExisting = yield* sql<{ session_id: string }>`
          SELECT session_id FROM bot_meeting_sessions
          WHERE bot_id = ${input.botId} AND meet_code = ${parsed.meetCode}
            AND status IN ('joining', 'in_call', 'processing')
          LIMIT 1
        `.pipe(
          NodeSqliteClient.readOnly,
          Effect.mapError((cause) =>
            botError("Could not check active meeting sessions.", { botId: input.botId, cause }),
          ),
        );
        if (activeExisting.length > 0) {
          return { bot };
        }

        const displayName = bot.meeting?.displayName?.trim() || bot.name;
        const created = yield* createMeetingBot({
          provider: config.provider,
          baseUrl: config.base_url,
          apiKey: config.api_key,
          meetingUrl: parsed.meetingUrl,
          botName: displayName,
          entryMessage: bot.meeting?.entryMessage ?? null,
        }).pipe(Effect.mapError((cause) => botError(cause.message, { botId: input.botId, cause })));

        const sessionId = `meet:${yield* random
          .uuidV4()
          .pipe(
            Effect.mapError((cause) => botError("Could not generate session id.", { cause })),
          )}`;
        const now = iso(yield* DateTime.now);
        yield* sql`
          INSERT INTO bot_meeting_sessions (
            session_id, bot_id, provider, external_bot_id, meet_code, meeting_url,
            status, trigger, error_message, woke_at, created_at, updated_at
          ) VALUES (
            ${sessionId}, ${input.botId}, ${config.provider}, ${created.externalBotId},
            ${parsed.meetCode}, ${parsed.meetingUrl}, 'joining', ${trigger},
            NULL, NULL, ${now}, ${now}
          )
        `.pipe(
          Effect.mapError((cause) =>
            botError("Could not record meeting session.", { botId: input.botId, cause }),
          ),
        );
        yield* notifyChanged;
        return { bot: yield* load(input.botId) };
      },
    );

    const leaveMeeting: BotService["Service"]["leaveMeeting"] = Effect.fn(
      "BotService.leaveMeeting",
    )(function* (input) {
      yield* load(input.botId);
      const rows = yield* sql<BotMeetingSessionRow>`
        SELECT * FROM bot_meeting_sessions
        WHERE session_id = ${input.sessionId} AND bot_id = ${input.botId}
      `.pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError((cause) =>
          botError("Could not load meeting session.", { botId: input.botId, cause }),
        ),
      );
      const session = rows[0];
      if (!session) {
        return yield* botError("Meeting session not found.", { botId: input.botId });
      }
      const config = yield* getMeetingConfigSecret();
      if (config?.api_key?.trim()) {
        yield* leaveMeetingBot({
          provider: session.provider,
          baseUrl: config.base_url,
          apiKey: config.api_key,
          externalBotId: session.external_bot_id,
        }).pipe(Effect.mapError((cause) => botError(cause.message, { botId: input.botId, cause })));
      }
      yield* sql`
        UPDATE bot_meeting_sessions
        SET status = 'left', updated_at = ${iso(yield* DateTime.now)}
        WHERE session_id = ${input.sessionId}
      `.pipe(
        Effect.mapError((cause) =>
          botError("Could not update meeting session.", { botId: input.botId, cause }),
        ),
      );
      yield* notifyChanged;
      return { bot: yield* load(input.botId) };
    });

    const listAutoJoinDesktopBotIds: BotService["Service"]["listAutoJoinDesktopBotIds"] = Effect.fn(
      "BotService.listAutoJoinDesktopBotIds",
    )(function* () {
      const rows = yield* sql<{ bot_id: string }>`
        SELECT m.bot_id FROM bot_meeting_channels m
        INNER JOIN bots b ON b.bot_id = m.bot_id
        WHERE b.enabled = 1 AND m.enabled = 1 AND m.auto_join_desktop = 1
      `.pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError((cause) => botError("Could not list auto-join bots.", { cause })),
      );
      return rows.map((row) => BotId.make(row.bot_id));
    });

    const hasRecentMeetingSession: BotService["Service"]["hasRecentMeetingSession"] = Effect.fn(
      "BotService.hasRecentMeetingSession",
    )(function* (input) {
      const rows = yield* sql<{ session_id: string }>`
        SELECT session_id FROM bot_meeting_sessions
        WHERE bot_id = ${input.botId} AND meet_code = ${input.meetCode}
          AND (
            status IN ('joining', 'in_call', 'processing')
            OR created_at >= ${input.sinceIso}
          )
        LIMIT 1
      `.pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError((cause) =>
          botError("Could not check meeting history.", { botId: input.botId, cause }),
        ),
      );
      return rows.length > 0;
    });

    const listActiveMeetingSessions: BotService["Service"]["listActiveMeetingSessions"] = Effect.fn(
      "BotService.listActiveMeetingSessions",
    )(function* () {
      return yield* sql<BotMeetingSessionRow>`
        SELECT * FROM bot_meeting_sessions
        WHERE status IN ('joining', 'in_call', 'processing')
        ORDER BY created_at ASC
      `.pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError((cause) => botError("Could not list active meetings.", { cause })),
      );
    });

    const updateMeetingSessionState: BotService["Service"]["updateMeetingSessionState"] = Effect.fn(
      "BotService.updateMeetingSessionState",
    )(function* (input) {
      const now = iso(yield* DateTime.now);
      yield* sql`
        UPDATE bot_meeting_sessions
        SET status = ${input.status},
            error_message = CASE WHEN ${input.errorMessage === undefined ? 0 : 1} = 1 THEN ${input.errorMessage ?? null} ELSE error_message END,
            woke_at = CASE WHEN ${input.wokeAt === undefined ? 0 : 1} = 1 THEN ${input.wokeAt ?? null} ELSE woke_at END,
            updated_at = ${now}
        WHERE session_id = ${input.sessionId}
      `.pipe(Effect.mapError((cause) => botError("Could not update meeting session.", { cause })));
      yield* notifyChanged;
    });

    const getTelegramChannelSecret: BotService["Service"]["getTelegramChannelSecret"] = Effect.fn(
      "BotService.getTelegramChannelSecret",
    )(function* (botId) {
      const rows = yield* sql<BotTelegramChannelRow>`
        SELECT * FROM bot_telegram_channels WHERE bot_id = ${botId}
      `.pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError((cause) => botError("Could not load Telegram channel.", { botId, cause })),
      );
      return rows[0] ?? null;
    });

    const listActiveTelegramChannels: BotService["Service"]["listActiveTelegramChannels"] =
      Effect.fn("BotService.listActiveTelegramChannels")(function* () {
        return yield* sql<BotTelegramChannelRow>`
          SELECT c.* FROM bot_telegram_channels c
          INNER JOIN bots b ON b.bot_id = c.bot_id
          WHERE b.enabled = 1 AND c.enabled = 1 AND c.bot_token != ''
        `.pipe(
          NodeSqliteClient.readOnly,
          Effect.mapError((cause) => botError("Could not list Telegram channels.", { cause })),
        );
      });

    const setTelegramChannel: BotService["Service"]["setTelegramChannel"] = Effect.fn(
      "BotService.setTelegramChannel",
    )(function* (input) {
      yield* load(input.botId);
      const existing = yield* getTelegramChannelSecret(input.botId);

      // Clearing botToken disconnects Telegram cleanly from this bot.
      if (
        input.botToken === null ||
        (input.botToken !== undefined && input.botToken.trim() === "")
      ) {
        yield* sql`DELETE FROM bot_telegram_channels WHERE bot_id = ${input.botId}`.pipe(
          Effect.mapError((cause) =>
            botError("Could not remove Telegram channel.", { botId: input.botId, cause }),
          ),
        );
        yield* notifyChanged;
        return { bot: yield* load(input.botId) };
      }

      const nextToken = input.botToken?.trim() || existing?.bot_token?.trim() || "";
      if (!nextToken) {
        return yield* botError("Paste a Telegram bot token from @BotFather.", {
          botId: input.botId,
        });
      }

      const tokenChanged = existing === null || nextToken !== existing.bot_token;
      let botUsername = existing?.bot_username ?? null;
      if (tokenChanged || !botUsername) {
        const identity = yield* telegramGetMe(nextToken).pipe(
          Effect.mapError((cause) => botError(cause.message, { botId: input.botId, cause })),
        );
        botUsername = identity.username;
      }

      const nextChatId =
        input.chatId === undefined
          ? (existing?.chat_id ?? null)
          : input.chatId === null || input.chatId.trim() === ""
            ? null
            : input.chatId.trim();
      const nextChatLabel =
        nextChatId === null
          ? null
          : nextChatId === existing?.chat_id
            ? (existing.chat_label ?? null)
            : null;
      const nextLastUpdateId = tokenChanged ? 0 : (existing?.last_update_id ?? 0);
      const now = iso(yield* DateTime.now);
      const needsFreshPairingCode =
        nextChatId === null &&
        (existing === null || tokenChanged || existing.chat_id !== null || !existing.pairing_code);
      const nextPairingCode =
        nextChatId !== null
          ? null
          : needsFreshPairingCode
            ? yield* generateTelegramPairingCode()
            : (existing?.pairing_code ?? null);
      const nextPairingCreatedAt =
        existing === null || tokenChanged || (nextChatId === null && existing.chat_id !== null)
          ? now
          : (existing?.pairing_created_at ?? existing?.updated_at ?? now);

      yield* sql`
        INSERT INTO bot_telegram_channels (
          bot_id, bot_token, bot_username, chat_id, chat_label,
          pairing_code, pairing_created_at,
          enabled, notify_on_wakes, last_update_id, updated_at
        ) VALUES (
          ${input.botId}, ${nextToken}, ${botUsername}, ${nextChatId}, ${nextChatLabel},
          ${nextPairingCode}, ${nextPairingCreatedAt},
          ${input.enabled ? 1 : 0}, ${input.notifyOnWakes ? 1 : 0}, ${nextLastUpdateId}, ${now}
        )
        ON CONFLICT (bot_id) DO UPDATE SET
          bot_token = excluded.bot_token,
          bot_username = excluded.bot_username,
          chat_id = excluded.chat_id,
          chat_label = excluded.chat_label,
          pairing_code = excluded.pairing_code,
          pairing_created_at = excluded.pairing_created_at,
          enabled = excluded.enabled,
          notify_on_wakes = excluded.notify_on_wakes,
          last_update_id = excluded.last_update_id,
          updated_at = excluded.updated_at
      `.pipe(
        Effect.mapError((cause) =>
          botError("Could not save Telegram channel.", { botId: input.botId, cause }),
        ),
      );
      if (needsFreshPairingCode && nextPairingCode) {
        yield* Effect.logInfo("Telegram pairing code generated for bot channel", {
          botId: input.botId,
          botUsername,
          command: `/pair ${nextPairingCode}`,
        });
      }
      yield* notifyChanged;
      return { bot: yield* load(input.botId) };
    });

    const testTelegramChannel: BotService["Service"]["testTelegramChannel"] = Effect.fn(
      "BotService.testTelegramChannel",
    )(function* (input) {
      const bot = yield* load(input.botId);
      const existing = yield* getTelegramChannelSecret(input.botId);
      const token = input.botToken?.trim() || existing?.bot_token?.trim() || "";
      if (!token) {
        return yield* botError("Paste a Telegram bot token first.", { botId: input.botId });
      }
      const identity = yield* telegramGetMe(token).pipe(
        Effect.mapError((cause) => botError(cause.message, { botId: input.botId, cause })),
      );
      const chatId =
        input.chatId === undefined
          ? (existing?.chat_id ?? null)
          : input.chatId === null || input.chatId.trim() === ""
            ? null
            : input.chatId.trim();
      let messageSent = false;
      if (chatId) {
        yield* telegramSendMessage({
          token,
          chatId,
          text: `Connected to ${bot.name} in T3 Code.`,
        }).pipe(Effect.mapError((cause) => botError(cause.message, { botId: input.botId, cause })));
        messageSent = true;
      }
      return { botUsername: identity.username, messageSent };
    });

    const ensureTelegramPairingCode: BotService["Service"]["ensureTelegramPairingCode"] = Effect.fn(
      "BotService.ensureTelegramPairingCode",
    )(function* (botId) {
      const existing = yield* getTelegramChannelSecret(botId);
      if (existing === null) {
        return yield* botError("Telegram channel not found.", { botId });
      }
      if (existing.chat_id !== null || existing.pairing_code) {
        return existing;
      }
      const code = yield* generateTelegramPairingCode();
      const now = iso(yield* DateTime.now);
      const createdAt = existing.pairing_created_at ?? existing.updated_at ?? now;
      yield* sql`
        UPDATE bot_telegram_channels
        SET pairing_code = ${code},
            pairing_created_at = ${createdAt},
            updated_at = ${now}
        WHERE bot_id = ${botId} AND chat_id IS NULL
      `.pipe(
        Effect.mapError((cause) =>
          botError("Could not initialize Telegram pairing code.", { botId, cause }),
        ),
      );
      yield* Effect.logInfo("Telegram pairing code generated for bot channel", {
        botId,
        botUsername: existing.bot_username,
        command: `/pair ${code}`,
      });
      yield* notifyChanged;
      return (yield* getTelegramChannelSecret(botId)) ?? existing;
    });

    const pairTelegramChat: BotService["Service"]["pairTelegramChat"] = Effect.fn(
      "BotService.pairTelegramChat",
    )(function* (input) {
      const now = iso(yield* DateTime.now);
      yield* sql`
        UPDATE bot_telegram_channels
        SET chat_id = ${input.chatId},
            chat_label = ${input.chatLabel},
            pairing_code = NULL,
            last_update_id = MAX(last_update_id, ${input.lastUpdateId}),
            updated_at = ${now}
        WHERE bot_id = ${input.botId}
      `.pipe(
        Effect.mapError((cause) =>
          botError("Could not pair Telegram chat.", { botId: input.botId, cause }),
        ),
      );
      yield* notifyChanged;
    });

    const advanceTelegramUpdateOffset: BotService["Service"]["advanceTelegramUpdateOffset"] =
      Effect.fn("BotService.advanceTelegramUpdateOffset")(function* (input) {
        yield* sql`
          UPDATE bot_telegram_channels
          SET last_update_id = MAX(last_update_id, ${input.lastUpdateId})
          WHERE bot_id = ${input.botId}
        `.pipe(
          Effect.mapError((cause) =>
            botError("Could not update Telegram cursor.", { botId: input.botId, cause }),
          ),
        );
      });

    const loadEnabledMcpForThread = Effect.fn("BotService.loadEnabledMcpForThread")(function* (
      threadId: ThreadId,
    ) {
      const bot = yield* findByThread(threadId);
      if (bot === null) {
        return yield* botError("This thread is not a bot's home thread.");
      }
      const mcpByBot = yield* loadMcpRowsForBots([bot.id]).pipe(
        Effect.mapError((cause) =>
          botError("Could not load bot integrations.", { botId: bot.id, cause }),
        ),
      );
      const servers: Array<BotMcpServerRow> = [];
      if (bot.composioEnabled) {
        const shared = yield* loadComposioConfigRow().pipe(
          Effect.mapError((cause) =>
            botError("Could not load Composio config.", { botId: bot.id, cause }),
          ),
        );
        if (shared?.api_key?.trim()) {
          servers.push({
            bot_id: bot.id,
            server_id: SHARED_COMPOSIO_SERVER_ID,
            name: "Composio",
            kind: "composio",
            url: shared.url.trim() || COMPOSIO_DEFAULT_MCP_URL,
            auth_header_name: shared.auth_header_name,
            auth_token: shared.api_key,
            ...(bot.composioToolkits && bot.composioToolkits.length > 0
              ? { toolkits: bot.composioToolkits }
              : {}),
            enabled: 1,
            sort_order: -1,
          });
        }
      }
      for (const row of mcpByBot.get(bot.id) ?? []) {
        if (row.enabled === 1) servers.push(row);
      }
      return { bot, servers };
    });

    const matchesServerRef = (row: BotMcpServerRow, ref: string) => {
      const normalized = ref.trim().toLowerCase();
      return row.server_id.toLowerCase() === normalized || row.name.toLowerCase() === normalized;
    };

    const listMcpToolsForThread: BotService["Service"]["listMcpToolsForThread"] = Effect.fn(
      "BotService.listMcpToolsForThread",
    )(function* (input) {
      const { bot, servers } = yield* loadEnabledMcpForThread(input.threadId);
      const selected =
        input.server && input.server.trim().length > 0
          ? servers.filter((row) => matchesServerRef(row, input.server!))
          : servers;
      if (selected.length === 0) return [];
      const query = input.query?.trim().toLowerCase() ?? "";
      const batches = yield* Effect.forEach(
        selected,
        (row) =>
          listRemoteMcpTools({
            kind: row.kind as BotMcpServerKind,
            url: row.url,
            authHeaderName: row.auth_header_name,
            authToken: row.auth_token,
            ...(row.toolkits === undefined ? {} : { toolkits: row.toolkits }),
          }).pipe(
            Effect.map((tools) =>
              tools.map((tool) => ({
                serverId: row.server_id,
                serverName: row.name,
                kind: row.kind as BotMcpServerKind,
                tool,
              })),
            ),
            Effect.mapError((cause) =>
              botError(`Integration "${row.name}": ${cause.message}`, { botId: bot.id, cause }),
            ),
          ),
        { concurrency: 4 },
      );
      const flattened = batches.flat();
      const filtered = query
        ? flattened.filter(
            (entry) =>
              entry.tool.name.toLowerCase().includes(query) ||
              entry.tool.description.toLowerCase().includes(query) ||
              entry.serverName.toLowerCase().includes(query),
          )
        : flattened;
      return filtered.slice(0, 40);
    });

    const callMcpToolForThread: BotService["Service"]["callMcpToolForThread"] = Effect.fn(
      "BotService.callMcpToolForThread",
    )(function* (input) {
      const { bot, servers } = yield* loadEnabledMcpForThread(input.threadId);
      const target = servers.find((row) => matchesServerRef(row, input.server));
      if (!target) {
        return yield* botError(
          `No enabled MCP integration matches "${input.server}" on this bot.`,
          {
            botId: bot.id,
          },
        );
      }
      return yield* callRemoteMcpTool(
        {
          kind: target.kind as BotMcpServerKind,
          url: target.url,
          authHeaderName: target.auth_header_name,
          authToken: target.auth_token,
          ...(target.toolkits === undefined ? {} : { toolkits: target.toolkits }),
        },
        {
          name: input.tool,
          ...(input.arguments === undefined ? {} : { arguments: input.arguments }),
        },
      ).pipe(
        Effect.mapError((cause) =>
          botError(`Integration "${target.name}" (${input.tool}): ${cause.message}`, {
            botId: bot.id,
            cause,
          }),
        ),
      );
    });

    const markProactiveChecked: BotService["Service"]["markProactiveChecked"] = Effect.fn(
      "BotService.markProactiveChecked",
    )(function* (input) {
      yield* sql`
        UPDATE bot_proactive_configs
        SET last_check_at = ${input.checkedAt}, updated_at = ${input.checkedAt}
        WHERE bot_id = ${input.botId}
      `.pipe(
        Effect.mapError((cause) =>
          botError("Could not update proactive check timestamp.", {
            botId: input.botId,
            cause,
          }),
        ),
      );
      yield* notifyChanged;
    });

    return BotService.of({
      list,
      subscribeList,
      find,
      findByThread,
      upsert,
      setEnabled,
      delete: deleteBot,
      wake,
      wakeFor,
      updateNotes,
      updateAvatar,
      createBotForThread,
      requestApprovalForThread,
      messageBotForThread,
      upsertRoom,
      deleteRoom,
      getRoomMessages,
      postRoomMessage,
      listRoomsForThread,
      readRoomForThread,
      postRoomForThread,
      unbindThread,
      subscribeTriggerChanges: PubSub.subscribe(triggerChangesPubSub).pipe(
        Effect.map(Stream.fromSubscription),
      ),
      testMcpServer,
      setComposioConfig,
      listComposioApps,
      connectComposioApp,
      disconnectComposioApp,
      setTelegramChannel,
      testTelegramChannel,
      setOutboundWebhook,
      testOutboundWebhook,
      getOutboundWebhookSecret,
      getSkill,
      upsertSkill,
      setSkillEnabled,
      deleteSkill,
      fetchSkillSource,
      listLocalSkills,
      getSkillForThread,
      getDoc,
      upsertDoc,
      deleteDoc,
      getDocForThread,
      upsertDocForThread,
      deleteDocForThread,
      setMeetingConfig,
      testMeetingConfig,
      setMeetingChannel,
      joinMeeting,
      leaveMeeting,
      getMeetingConfigSecret,
      listAutoJoinDesktopBotIds,
      hasRecentMeetingSession,
      listActiveMeetingSessions,
      updateMeetingSessionState,
      listActiveTelegramChannels,
      getTelegramChannelSecret,
      ensureTelegramPairingCode,
      pairTelegramChat,
      advanceTelegramUpdateOffset,
      listMcpToolsForThread,
      callMcpToolForThread,
      markProactiveChecked,
    });
  }),
);
