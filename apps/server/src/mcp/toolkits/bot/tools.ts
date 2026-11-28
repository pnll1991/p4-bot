import { BOT_NOTES_MAX_LENGTH, BotId, OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as BotService from "../../../bots/BotService.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

export const BOT_READ_ACTIONS = ["get", "list"] as const;

const BotTool = Tool.make("t3_bot", {
  description:
    "In a bot's home thread: get your name, persona and notes; update_notes replaces your notes (your memory) with `notes`, whole. list: bots here.",
  parameters: Schema.Struct({
    action: Schema.Literals([...BOT_READ_ACTIONS, "update_notes"]),
    notes: Schema.optional(Schema.String.check(Schema.isMaxLength(BOT_NOTES_MAX_LENGTH))),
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
          projectId: Schema.String,
          enabled: Schema.Boolean,
        }),
      ),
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

export const BotToolkit = Toolkit.make(BotTool);
