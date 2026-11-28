import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import * as BotService from "../../../bots/BotService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { BOT_READ_ACTIONS, BotToolkit } from "./tools.ts";

const invalid = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });
const refused = (error: { readonly message: string }) => invalid(error.message);
const notABot = () => invalid("This thread is not a bot's home thread.");
const isRead = (action: string): action is (typeof BOT_READ_ACTIONS)[number] =>
  (BOT_READ_ACTIONS as ReadonlyArray<string>).includes(action);

const handlers = {
  t3_bot: McpToolAccess.either(
    (input) => isRead(input.action),
    McpToolAccess.readsAsCaller((input) =>
      Effect.gen(function* () {
        const bots = yield* BotService.BotService;
        if (input.action === "list") {
          const { bots: all } = yield* bots.list().pipe(Effect.mapError(refused));
          return {
            bots: all.map(({ id, name, projectId, enabled }) => ({
              id,
              name,
              projectId,
              enabled,
            })),
          };
        }
        const scope = yield* McpInvocationContext.McpInvocationContext;
        const bot =
          scope.thread === undefined
            ? null
            : yield* bots.findByThread(scope.thread.threadId).pipe(Effect.mapError(refused));
        if (bot === null) return yield* notABot();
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
} satisfies McpToolAccess.Handlers<typeof BotToolkit.tools>;

export const layer = McpToolAccess.toLayer(BotToolkit, handlers);
