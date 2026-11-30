import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import * as BotService from "../../../bots/BotService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { BOT_MCP_READ_ACTIONS, BOT_READ_ACTIONS, BotToolkit } from "./tools.ts";

const invalid = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });
const refused = (error: { readonly message: string }) => invalid(error.message);
const notABot = () => invalid("This thread is not a bot's home thread.");
const isRead = (action: string): action is (typeof BOT_READ_ACTIONS)[number] =>
  (BOT_READ_ACTIONS as ReadonlyArray<string>).includes(action);
const isMcpRead = (action: string): action is (typeof BOT_MCP_READ_ACTIONS)[number] =>
  (BOT_MCP_READ_ACTIONS as ReadonlyArray<string>).includes(action);

const handlers = {
  t3_bot: McpToolAccess.either(
    (input) => isRead(input.action),
    McpToolAccess.readsAsCaller((input) =>
      Effect.gen(function* () {
        const bots = yield* BotService.BotService;
        if (input.action === "list") {
          const { bots: all } = yield* bots.list().pipe(Effect.mapError(refused));
          return {
            bots: all.map(({ id, name, enabled }) => ({
              id,
              name,
              enabled,
            })),
          };
        }
        const scope = yield* McpInvocationContext.McpInvocationContext;
        if (input.action === "get_skill") {
          if (scope.thread === undefined) return yield* notABot();
          if (!input.skill?.trim()) {
            return yield* invalid("get_skill needs `skill` (the skill id or name).");
          }
          const skill = yield* bots
            .getSkillForThread({ threadId: scope.thread.threadId, skill: input.skill })
            .pipe(Effect.mapError(refused));
          return {
            skill: {
              id: skill.id,
              name: skill.name,
              description: skill.description,
              content: skill.content,
            },
          };
        }
        const bot =
          scope.thread === undefined
            ? null
            : yield* bots.findByThread(scope.thread.threadId).pipe(Effect.mapError(refused));
        if (bot === null) return yield* notABot();
        if (input.action === "list_skills") {
          return {
            skills: (bot.skills ?? [])
              .filter((skill) => skill.enabled)
              .map(({ id, name, description }) => ({ id, name, description })),
          };
        }
        return { bot: { name: bot.name, persona: bot.persona, notes: bot.notes } };
      }),
    ),
    McpToolAccess.actsAsCaller((input) =>
      Effect.gen(function* () {
        const bots = yield* BotService.BotService;
        const scope = yield* McpInvocationContext.McpInvocationContext;
        if (input.notes === undefined) return yield* invalid("update_notes needs `notes`.");
        const bot =
          scope.thread === undefined
            ? null
            : yield* bots
                .updateNotes({ threadId: scope.thread.threadId, notes: input.notes })
                .pipe(Effect.mapError(refused));
        if (bot === null) return yield* notABot();
        return { bot: { name: bot.name, persona: bot.persona, notes: bot.notes } };
      }),
    ),
  ),
  t3_bot_mcp: McpToolAccess.either(
    (input) => isMcpRead(input.action),
    McpToolAccess.readsAsCaller((input) =>
      Effect.gen(function* () {
        const bots = yield* BotService.BotService;
        const scope = yield* McpInvocationContext.McpInvocationContext;
        if (scope.thread === undefined) return yield* notABot();
        if (input.action === "servers") {
          const bot = yield* bots
            .findByThread(scope.thread.threadId)
            .pipe(Effect.mapError(refused));
          if (bot === null) return yield* notABot();
          return {
            servers: (bot.mcpServers ?? [])
              .filter((server) => server.enabled)
              .map(({ id, name, kind }) => ({ id, name, kind })),
          };
        }
        const tools = yield* bots
          .listMcpToolsForThread({
            threadId: scope.thread.threadId,
            ...(input.server === undefined ? {} : { server: input.server }),
            ...(input.query === undefined ? {} : { query: input.query }),
          })
          .pipe(Effect.mapError(refused));
        return {
          tools: tools.map(({ serverId, serverName, kind, tool }) => ({
            serverId,
            serverName,
            kind,
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema,
          })),
        };
      }),
    ),
    McpToolAccess.actsAsCaller((input) =>
      Effect.gen(function* () {
        const bots = yield* BotService.BotService;
        const scope = yield* McpInvocationContext.McpInvocationContext;
        if (scope.thread === undefined) return yield* notABot();
        if (!input.server?.trim() || !input.tool?.trim()) {
          return yield* invalid("call_tool needs `server` and `tool`.");
        }
        const result = yield* bots
          .callMcpToolForThread({
            threadId: scope.thread.threadId,
            server: input.server,
            tool: input.tool,
            ...(input.arguments === undefined ? {} : { arguments: input.arguments }),
          })
          .pipe(Effect.mapError(refused));
        return { result };
      }),
    ),
  ),
} satisfies McpToolAccess.Handlers<typeof BotToolkit.tools>;

export const layer = McpToolAccess.toLayer(BotToolkit, handlers);
