import { expect, it } from "@effect/vitest";
import {
  type Bot,
  BotId,
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as BotService from "../../../bots/BotService.ts";
import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { liveThreadShell } from "../../McpToolAccess.testkit.ts";
import * as BotHandlers from "./handlers.ts";
import { BotToolkit } from "./tools.ts";

const homeThread = ThreadId.make("thread:bot-home");
const otherThread = ThreadId.make("thread:not-a-bot");

const bot: Bot = {
  id: BotId.make("bot:ada"),
  name: "Ada",
  persona: "Watches builds.",
  notes: "seen #1",
  projectId: ProjectId.make("project:mcp-test"),
  threadId: homeThread,
  workspaceStrategy: { type: "root" },
  modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5" },
  runtimeMode: "full-access",
  interactionMode: "default",
  enabled: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  lastWokeAt: null,
};

const layerFor = (threadId: ThreadId) =>
  Layer.mergeAll(
    Layer.succeed(McpInvocationContext.McpInvocationContext, {
      environmentId: EnvironmentId.make("environment:bot"),
      requestNamespace: "provider:bot",
      thread: {
        threadId,
        providerSessionId: "provider:bot",
        providerInstanceId: ProviderInstanceId.make("codex"),
      },
      client: undefined,
      capabilities: new Set(["orchestration" as const]),
      issuedAt: 0,
      bots: true,
    }),
    Layer.mock(ThreadManagement.ThreadManagementService)({
      getThreadShell: () => Effect.succeed(liveThreadShell(threadId)),
    }),
    Layer.mock(BotService.BotService)({
      list: () => Effect.succeed({ bots: [bot] }),
      findByThread: (id) => Effect.succeed(id === homeThread ? bot : null),
      updateNotes: ({ threadId: id, notes }) =>
        Effect.succeed(id === homeThread ? { ...bot, notes } : null),
    }),
  );

const callAll = (threadId: ThreadId, calls: ReadonlyArray<Record<string, unknown>>) =>
  Effect.gen(function* () {
    const toolkit = yield* BotToolkit;
    const results: Array<unknown> = [];
    for (const params of calls) {
      results.push(
        yield* toolkit.handle("t3_bot", params as never).pipe(
          Stream.unwrap,
          Stream.runCollect,
          Effect.map((parts) => parts.at(-1)?.result),
        ),
      );
    }
    return results;
  }).pipe(
    Effect.provide(
      McpToolAccess.HandlersLayer.layer(BotHandlers.layer).pipe(
        Layer.provideMerge(layerFor(threadId)),
      ),
    ),
  );

it.effect("a bot's home thread reads and rewrites its own notes", () =>
  Effect.gen(function* () {
    const results = yield* callAll(homeThread, [
      { action: "get" },
      { action: "update_notes", notes: "seen #2" },
      { action: "update_notes" },
      { action: "list" },
    ]);
    expect(results[0]).toEqual({
      bot: { name: "Ada", persona: "Watches builds.", notes: "seen #1" },
    });
    expect(results[1]).toEqual({
      bot: { name: "Ada", persona: "Watches builds.", notes: "seen #2" },
    });
    expect(results[2]).toMatchObject({ code: "invalid_request" });
    expect(results[3]).toEqual({
      bots: [{ id: bot.id, name: "Ada", projectId: bot.projectId, enabled: true }],
    });
  }),
);

it.effect("any other thread is told it is not a bot's home thread", () =>
  Effect.gen(function* () {
    const expected = {
      code: "invalid_request",
      message: "This thread is not a bot's home thread.",
    };
    const results = yield* callAll(otherThread, [
      { action: "get" },
      { action: "update_notes", notes: "x" },
    ]);
    expect(results[0]).toMatchObject(expected);
    expect(results[1]).toMatchObject(expected);
  }),
);
