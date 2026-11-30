import {
  BOT_NOTES_MAX_LENGTH,
  BotId,
  BotMcpServerKind,
  OrchestratorMcpFailure,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as BotService from "../../../bots/BotService.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

export const BOT_READ_ACTIONS = ["get", "list", "list_skills", "get_skill"] as const;
export const BOT_MCP_READ_ACTIONS = ["servers", "list_tools"] as const;

const BotTool = Tool.make("t3_bot", {
  description:
    "In a bot's home thread: get your name, persona and notes; update_notes replaces your notes (your memory) with `notes`, whole; list_skills lists skills installed on this bot; get_skill returns the full instructions of one installed skill by `skill` id or name. list: bots here.",
  parameters: Schema.Struct({
    action: Schema.Literals([...BOT_READ_ACTIONS, "update_notes"]),
    notes: Schema.optional(Schema.String.check(Schema.isMaxLength(BOT_NOTES_MAX_LENGTH))),
    skill: Schema.optional(Schema.String),
  }),
  success: Schema.Struct({
    bot: Schema.optional(
      Schema.Struct({
        name: Schema.String,
        persona: Schema.String,
        notes: Schema.String,
      }),
    ),
    bots: Schema.optional(
      Schema.Array(
        Schema.Struct({
          id: BotId,
          name: Schema.String,
          enabled: Schema.Boolean,
        }),
      ),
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
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    BotService.BotService,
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
