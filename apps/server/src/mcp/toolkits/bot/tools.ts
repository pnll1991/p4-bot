import {
  BOT_DOC_CONTENT_MAX_LENGTH,
  BOT_NAME_MAX_LENGTH,
  BOT_NOTES_MAX_LENGTH,
  BOT_PERSONA_MAX_LENGTH,
  BOT_ROOM_MESSAGE_MAX_LENGTH,
  BotAvatarValue,
  BotId,
  BotMcpServerKind,
  OrchestratorMcpFailure,
  ScheduledTaskId,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as BotService from "../../../bots/BotService.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ScheduledTaskService from "../../../scheduledTasks/ScheduledTaskService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

export const BOT_READ_ACTIONS = [
  "get",
  "list",
  "list_skills",
  "get_skill",
  "list_followups",
  "list_docs",
  "read_doc",
  "list_rooms",
  "read_room",
] as const;
export const BOT_MCP_READ_ACTIONS = ["servers", "list_tools"] as const;

const BotTool = Tool.make("t3_bot", {
  description:
    "In a bot's home thread: get your name/persona/notes; update_notes replaces your memory; update_avatar changes your avatar (mascot id, data URL, null, or imagePath); create_bot creates a new bot (name, persona, optional avatar/room/initialPrompt for handoff); request_approval asks the Chief Orchestrator bot for delegated approval; message_bot DMs another bot; list_rooms/read_room/post_room collaborate in shared rooms; list_skills/get_skill; list_docs/read_doc/write_doc/delete_doc; schedule_followup/list_followups/cancel_followup. list: bots here.",
  parameters: Schema.Struct({
    action: Schema.Literals([
      ...BOT_READ_ACTIONS,
      "update_notes",
      "update_avatar",
      "create_bot",
      "request_approval",
      "message_bot",
      "post_room",
      "schedule_followup",
      "cancel_followup",
      "write_doc",
      "delete_doc",
    ]),
    notes: Schema.optional(Schema.String.check(Schema.isMaxLength(BOT_NOTES_MAX_LENGTH))),
    name: Schema.optional(Schema.String.check(Schema.isMaxLength(BOT_NAME_MAX_LENGTH))),
    persona: Schema.optional(Schema.String.check(Schema.isMaxLength(BOT_PERSONA_MAX_LENGTH))),
    composioEnabled: Schema.optional(Schema.Boolean),
    composioToolkits: Schema.optional(Schema.Array(Schema.String.check(Schema.isMaxLength(64)))),
    initialPrompt: Schema.optional(Schema.String.check(Schema.isMaxLength(4000))),
    summary: Schema.optional(Schema.String.check(Schema.isMaxLength(400))),
    details: Schema.optional(Schema.String.check(Schema.isMaxLength(4000))),
    avatar: Schema.optional(Schema.NullOr(BotAvatarValue)),
    imagePath: Schema.optional(Schema.String.check(Schema.isMaxLength(1024))),
    targetBot: Schema.optional(Schema.String.check(Schema.isMaxLength(120))),
    message: Schema.optional(Schema.String.check(Schema.isMaxLength(BOT_ROOM_MESSAGE_MAX_LENGTH))),
    room: Schema.optional(Schema.String.check(Schema.isMaxLength(120))),
    skill: Schema.optional(Schema.String),
    doc: Schema.optional(Schema.String.check(Schema.isMaxLength(140))),
    title: Schema.optional(Schema.String.check(Schema.isMaxLength(140))),
    content: Schema.optional(Schema.String.check(Schema.isMaxLength(BOT_DOC_CONTENT_MAX_LENGTH))),
    prompt: Schema.optional(Schema.String.check(Schema.isMaxLength(4000))),
    delayMinutes: Schema.optional(
      Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 43_200 })),
    ),
    runAt: Schema.optional(Schema.String.check(Schema.isMaxLength(64))),
    timeOfDay: Schema.optional(
      Schema.String.check(Schema.isPattern(/^([01]?\d|2[0-3]):([0-5]\d)$/)),
    ),
    weekdays: Schema.optional(
      Schema.Array(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 6 }))),
    ),
    everyMinutes: Schema.optional(
      Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10_080 })),
    ),
    followupId: Schema.optional(ScheduledTaskId),
  }),
  success: Schema.Struct({
    bot: Schema.optional(
      Schema.Struct({
        name: Schema.String,
        persona: Schema.String,
        notes: Schema.String,
        avatar: Schema.optional(Schema.NullOr(Schema.String)),
      }),
    ),
    bots: Schema.optional(
      Schema.Array(
        Schema.Struct({
          id: BotId,
          name: Schema.String,
          enabled: Schema.Boolean,
          isOrchestrator: Schema.optional(Schema.Boolean),
        }),
      ),
    ),
    createdBot: Schema.optional(
      Schema.Struct({
        id: BotId,
        name: Schema.String,
        threadId: Schema.NullOr(Schema.String),
      }),
    ),
    approval: Schema.optional(
      Schema.Struct({
        approved: Schema.Boolean,
        autoApproved: Schema.Boolean,
        status: Schema.Literals(["approved", "escalated", "no_orchestrator"]),
        orchestratorBotId: Schema.optional(BotId),
        orchestratorName: Schema.optional(Schema.String),
        message: Schema.String,
      }),
    ),
    messagedBot: Schema.optional(
      Schema.Struct({
        targetBotId: BotId,
        targetBotName: Schema.String,
        threadId: Schema.String,
      }),
    ),
    rooms: Schema.optional(
      Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          topic: Schema.String,
          memberBotIds: Schema.Array(BotId),
          messageCount: Schema.Int,
        }),
      ),
    ),
    room: Schema.optional(
      Schema.Struct({
        id: Schema.String,
        name: Schema.String,
        topic: Schema.String,
        messages: Schema.Array(
          Schema.Struct({
            id: Schema.String,
            senderKind: Schema.String,
            senderName: Schema.String,
            body: Schema.String,
            createdAt: Schema.String,
          }),
        ),
      }),
    ),
    postedMessage: Schema.optional(
      Schema.Struct({
        id: Schema.String,
        roomId: Schema.String,
        wokenBotIds: Schema.Array(BotId),
      }),
    ),
    skills: Schema.optional(
      Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          description: Schema.String,
        }),
      ),
    ),
    skill: Schema.optional(
      Schema.Struct({
        id: Schema.String,
        name: Schema.String,
        description: Schema.String,
        content: Schema.String,
      }),
    ),
    docs: Schema.optional(
      Schema.Array(
        Schema.Struct({
          id: Schema.String,
          title: Schema.String,
          updatedAt: Schema.String,
        }),
      ),
    ),
    doc: Schema.optional(
      Schema.Struct({
        id: Schema.String,
        title: Schema.String,
        content: Schema.optional(Schema.String),
        updatedAt: Schema.String,
      }),
    ),
    followups: Schema.optional(
      Schema.Array(
        Schema.Struct({
          id: ScheduledTaskId,
          title: Schema.String,
          enabled: Schema.Boolean,
          nextRunAt: Schema.NullOr(Schema.String),
          prompt: Schema.String,
        }),
      ),
    ),
    followup: Schema.optional(
      Schema.Struct({
        id: ScheduledTaskId,
        title: Schema.String,
        nextRunAt: Schema.NullOr(Schema.String),
      }),
    ),
    deleted: Schema.optional(Schema.Boolean),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    BotService.BotService,
    ScheduledTaskService.ScheduledTaskService,
  ],
})
  .annotate(Tool.Title, "Bot")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenUnlessBotsOn);

const BotMcpTool = Tool.make("t3_bot_mcp", {
  description:
    "In a bot's home thread: inspect and call external MCP servers (Composio or custom HTTP MCPs) enabled on this bot. Actions: servers, list_tools (optional server/query), call_tool (server, tool, optional arguments).",
  parameters: Schema.Struct({
    action: Schema.Literals([...BOT_MCP_READ_ACTIONS, "call_tool"]),
    server: Schema.optional(Schema.String),
    query: Schema.optional(Schema.String),
    tool: Schema.optional(Schema.String),
    arguments: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  }),
  success: Schema.Struct({
    servers: Schema.optional(
      Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          kind: BotMcpServerKind,
        }),
      ),
    ),
    tools: Schema.optional(
      Schema.Array(
        Schema.Struct({
          serverId: Schema.String,
          serverName: Schema.String,
          kind: BotMcpServerKind,
          name: Schema.String,
          description: Schema.String,
          inputSchema: Schema.Unknown,
        }),
      ),
    ),
    result: Schema.optional(
      Schema.Struct({
        isError: Schema.Boolean,
        text: Schema.String,
        structuredContent: Schema.optional(Schema.Unknown),
      }),
    ),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    BotService.BotService,
  ],
})
  .annotate(Tool.Title, "Bot MCP")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenUnlessBotsOn);

export const BotToolkit = Toolkit.make(BotTool, BotMcpTool);
