import { OrchestratorMcpFailure, type ScheduledTaskUpsertSchedule } from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import * as BotService from "../../../bots/BotService.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ScheduledTaskService from "../../../scheduledTasks/ScheduledTaskService.ts";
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
            bots: all.map(({ id, name, enabled, isOrchestrator }) => ({
              id,
              name,
              enabled,
              ...(isOrchestrator ? { isOrchestrator: true } : {}),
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
        if (scope.thread === undefined) return yield* notABot();
        const threadId = scope.thread.threadId;
        const bot = yield* bots.findByThread(threadId).pipe(Effect.mapError(refused));
        if (bot === null) return yield* notABot();
        if (input.action === "list_skills") {
          return {
            skills: (bot.skills ?? [])
              .filter((skill) => skill.enabled)
              .map(({ id, name, description }) => ({ id, name, description })),
          };
        }
        if (input.action === "list_docs") {
          return {
            docs: (bot.docs ?? []).map(({ id, title, updatedAt }) => ({ id, title, updatedAt })),
          };
        }
        if (input.action === "read_doc") {
          if (!input.doc?.trim()) {
            return yield* invalid("read_doc needs `doc` (the document id or title).");
          }
          const doc = yield* bots
            .getDocForThread({ threadId, doc: input.doc })
            .pipe(Effect.mapError(refused));
          return {
            doc: {
              id: doc.id,
              title: doc.title,
              content: doc.content,
              updatedAt: doc.updatedAt,
            },
          };
        }
        if (input.action === "list_rooms") {
          const rooms = yield* bots.listRoomsForThread(threadId).pipe(Effect.mapError(refused));
          return {
            rooms: rooms.map(({ id, name, topic, memberBotIds, messageCount }) => ({
              id,
              name,
              topic,
              memberBotIds,
              messageCount,
            })),
          };
        }
        if (input.action === "read_room") {
          if (!input.room?.trim()) {
            return yield* invalid("read_room needs `room` (the room id or name).");
          }
          const { room, messages } = yield* bots
            .readRoomForThread({ threadId, room: input.room })
            .pipe(Effect.mapError(refused));
          return {
            room: {
              id: room.id,
              name: room.name,
              topic: room.topic,
              messages: messages.map(({ id, senderKind, senderName, body, createdAt }) => ({
                id,
                senderKind,
                senderName,
                body,
                createdAt,
              })),
            },
          };
        }
        if (input.action === "list_followups") {
          const scheduledTasks = yield* ScheduledTaskService.ScheduledTaskService;
          const { tasks } = yield* scheduledTasks.list().pipe(Effect.mapError(refused));
          return {
            followups: tasks
              .filter((task) => task.botId === bot.id)
              .map((task) => ({
                id: task.id,
                title: task.title,
                enabled: task.enabled,
                nextRunAt: task.nextRunAt,
                prompt: task.prompt,
              })),
          };
        }
        return { bot: { name: bot.name, persona: bot.persona, notes: bot.notes } };
      }),
    ),
    McpToolAccess.actsAsCaller((input) =>
      Effect.gen(function* () {
        const bots = yield* BotService.BotService;
        const scope = yield* McpInvocationContext.McpInvocationContext;
        if (scope.thread === undefined) return yield* notABot();

        if (input.action === "create_bot") {
          if (!input.name?.trim() || !input.persona?.trim()) {
            return yield* invalid("create_bot needs `name` and `persona`.");
          }
          const result = yield* bots
            .createBotForThread({
              fromThreadId: scope.thread.threadId,
              name: input.name,
              persona: input.persona,
              ...(input.avatar === undefined ? {} : { avatar: input.avatar }),
              ...(input.notes === undefined ? {} : { notes: input.notes }),
              ...(input.composioEnabled === undefined
                ? {}
                : { composioEnabled: input.composioEnabled }),
              ...(input.composioToolkits === undefined
                ? {}
                : { composioToolkits: input.composioToolkits }),
              ...(input.room === undefined ? {} : { room: input.room }),
              ...(input.initialPrompt === undefined ? {} : { initialPrompt: input.initialPrompt }),
            })
            .pipe(Effect.mapError(refused));
          return {
            createdBot: {
              id: result.bot.id,
              name: result.bot.name,
              threadId: result.threadId,
            },
          };
        }

        if (input.action === "request_approval") {
          if (!input.summary?.trim()) {
            return yield* invalid("request_approval needs `summary`.");
          }
          const approval = yield* bots
            .requestApprovalForThread({
              fromThreadId: scope.thread.threadId,
              summary: input.summary,
              ...(input.details === undefined ? {} : { details: input.details }),
            })
            .pipe(Effect.mapError(refused));
          return { approval };
        }

        if (input.action === "update_avatar") {
          if (input.avatar === undefined && input.imagePath === undefined) {
            return yield* invalid("update_avatar needs `avatar` or `imagePath`.");
          }
          const updated = yield* bots
            .updateAvatar({
              threadId: scope.thread.threadId,
              ...(input.avatar === undefined ? {} : { avatar: input.avatar }),
              ...(input.imagePath === undefined ? {} : { imagePath: input.imagePath }),
            })
            .pipe(Effect.mapError(refused));
          if (updated === null) return yield* notABot();
          return {
            bot: {
              name: updated.name,
              persona: updated.persona,
              notes: updated.notes,
              avatar: updated.avatar ?? null,
            },
          };
        }

        if (input.action === "message_bot") {
          if (!input.targetBot?.trim() || !input.message?.trim()) {
            return yield* invalid("message_bot needs `targetBot` and `message`.");
          }
          const result = yield* bots
            .messageBotForThread({
              fromThreadId: scope.thread.threadId,
              targetBot: input.targetBot,
              message: input.message,
            })
            .pipe(Effect.mapError(refused));
          return { messagedBot: result };
        }

        if (input.action === "post_room") {
          if (!input.room?.trim() || !input.content?.trim()) {
            return yield* invalid("post_room needs `room` and `content`.");
          }
          const result = yield* bots
            .postRoomForThread({
              threadId: scope.thread.threadId,
              room: input.room,
              content: input.content,
            })
            .pipe(Effect.mapError(refused));
          return {
            postedMessage: {
              id: result.message.id,
              roomId: result.message.roomId,
              wokenBotIds: result.wokenBotIds,
            },
          };
        }

        if (input.action === "write_doc") {
          const title = input.title?.trim() ?? "";
          if (!title || input.content === undefined) {
            return yield* invalid("write_doc needs `title` and `content`.");
          }
          const doc = yield* bots
            .upsertDocForThread({
              threadId: scope.thread.threadId,
              ...(input.doc?.trim() ? { doc: input.doc.trim() } : {}),
              title,
              content: input.content,
            })
            .pipe(Effect.mapError(refused));
          return {
            doc: {
              id: doc.id,
              title: doc.title,
              updatedAt: doc.updatedAt,
            },
          };
        }

        if (input.action === "delete_doc") {
          if (!input.doc?.trim()) {
            return yield* invalid("delete_doc needs `doc` (the document id or title).");
          }
          yield* bots
            .deleteDocForThread({ threadId: scope.thread.threadId, doc: input.doc })
            .pipe(Effect.mapError(refused));
          return { deleted: true };
        }

        if (input.action === "schedule_followup") {
          const bot = yield* bots
            .findByThread(scope.thread.threadId)
            .pipe(Effect.mapError(refused));
          if (bot === null) return yield* notABot();
          const title = input.title?.trim() ?? "";
          const prompt = input.prompt?.trim() ?? "";
          if (!title || !prompt) {
            return yield* invalid("schedule_followup needs `title` and `prompt`.");
          }
          let schedule: ScheduledTaskUpsertSchedule;
          if (input.delayMinutes !== undefined) {
            const nowMs = yield* Clock.currentTimeMillis;
            const runAt = DateTime.formatIso(
              DateTime.makeUnsafe(nowMs + input.delayMinutes * 60_000),
            );
            schedule = { type: "once", runAt };
          } else if (input.runAt?.trim()) {
            schedule = { type: "once", runAt: input.runAt.trim() };
          } else if (input.timeOfDay?.trim()) {
            schedule = {
              type: "fixed_time",
              timeOfDay: input.timeOfDay.trim(),
              ...(input.weekdays ? { weekdays: input.weekdays } : {}),
            };
          } else if (input.everyMinutes !== undefined) {
            schedule = { type: "interval", everyMs: input.everyMinutes * 60_000 };
          } else {
            return yield* invalid(
              "schedule_followup needs one timing field: delayMinutes, runAt, timeOfDay, or everyMinutes.",
            );
          }
          const threads = yield* ThreadManagementService.ThreadManagementService;
          const shell = yield* threads
            .getThreadShell(scope.thread.threadId)
            .pipe(Effect.mapError((cause) => invalid(String(cause))));
          if (shell === null) return yield* notABot();
          const scheduledTasks = yield* ScheduledTaskService.ScheduledTaskService;
          const { task } = yield* scheduledTasks
            .upsert({
              title,
              prompt,
              enabled: true,
              schedule,
              projectId: shell.projectId,
              workspaceStrategy: { type: "root" },
              modelSelection: bot.modelSelection,
              runtimeMode: bot.runtimeMode,
              interactionMode: bot.interactionMode,
              createdBy: "agent",
              creationSource: "mcp",
              botId: bot.id,
            })
            .pipe(Effect.mapError(refused));
          return {
            followup: {
              id: task.id,
              title: task.title,
              nextRunAt: task.nextRunAt,
            },
          };
        }

        if (input.action === "cancel_followup") {
          const bot = yield* bots
            .findByThread(scope.thread.threadId)
            .pipe(Effect.mapError(refused));
          if (bot === null) return yield* notABot();
          if (input.followupId === undefined) {
            return yield* invalid("cancel_followup needs `followupId`.");
          }
          const scheduledTasks = yield* ScheduledTaskService.ScheduledTaskService;
          const { tasks } = yield* scheduledTasks.list().pipe(Effect.mapError(refused));
          const owned = tasks.find((task) => task.id === input.followupId && task.botId === bot.id);
          if (owned === undefined) {
            return yield* invalid("Follow-up not found for this bot.");
          }
          yield* scheduledTasks.delete({ id: input.followupId }).pipe(Effect.mapError(refused));
          return { deleted: true };
        }

        if (input.notes === undefined) return yield* invalid("update_notes needs `notes`.");
        const bot = yield* bots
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
