import { expect, it } from "@effect/vitest";
import { type Bot, BotId, EnvironmentId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as BotService from "../../../bots/BotService.ts";
import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ScheduledTaskService from "../../../scheduledTasks/ScheduledTaskService.ts";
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
  mcpServers: [
    {
      id: "composio-1",
      name: "Composio",
      kind: "composio",
      url: "https://connect.composio.dev/mcp",
      authHeaderName: "x-api-key",
      hasAuthToken: true,
      enabled: true,
    },
  ],
  skills: [
    {
      id: "release-checklist",
      name: "Release Checklist",
      description: "Verify changelogs before tagging.",
      enabled: true,
      contentLength: 32,
    },
    {
      id: "disabled-skill",
      name: "Disabled",
      description: "Not active.",
      enabled: false,
      contentLength: 10,
    },
  ],
  threadId: homeThread,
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
    Layer.mock(ScheduledTaskService.ScheduledTaskService)({
      list: () =>
        Effect.succeed({
          tasks: [
            {
              id: "scheduled-task:followup-1" as never,
              title: "Check Barbara reply",
              prompt: "Check Gmail for Barbara",
              enabled: true,
              schedule: { type: "once", runAt: "2026-01-01T02:00:00.000Z" } as never,
              projectId: "project:scratch" as never,
              threadId: null,
              workspaceStrategy: { type: "root" },
              modelSelection: bot.modelSelection,
              runtimeMode: bot.runtimeMode,
              interactionMode: bot.interactionMode,
              createdBy: "agent",
              creationSource: "mcp",
              createdAt: "2026-01-01T00:00:00.000Z" as never,
              updatedAt: "2026-01-01T00:00:00.000Z" as never,
              nextRunAt: "2026-01-01T02:00:00.000Z" as never,
              lastRunAt: null,
              lastRunStatus: "never",
              lastRunError: null,
              runCount: 0,
              botId: bot.id,
            },
            {
              id: "scheduled-task:other-bot" as never,
              title: "Other bot task",
              prompt: "Should stay hidden",
              enabled: true,
              schedule: { type: "once", runAt: "2026-01-01T03:00:00.000Z" } as never,
              projectId: "project:scratch" as never,
              threadId: null,
              workspaceStrategy: { type: "root" },
              modelSelection: bot.modelSelection,
              runtimeMode: bot.runtimeMode,
              interactionMode: bot.interactionMode,
              createdBy: "agent",
              creationSource: "mcp",
              createdAt: "2026-01-01T00:00:00.000Z" as never,
              updatedAt: "2026-01-01T00:00:00.000Z" as never,
              nextRunAt: "2026-01-01T03:00:00.000Z" as never,
              lastRunAt: null,
              lastRunStatus: "never",
              lastRunError: null,
              runCount: 0,
              botId: BotId.make("bot:other"),
            },
          ],
        }),
      upsert: (input) =>
        Effect.succeed({
          task: {
            id: "scheduled-task:followup-1" as never,
            title: input.title,
            prompt: input.prompt,
            enabled: input.enabled,
            schedule: input.schedule as never,
            projectId: input.projectId,
            threadId: null,
            workspaceStrategy: input.workspaceStrategy,
            modelSelection: input.modelSelection,
            runtimeMode: input.runtimeMode,
            interactionMode: input.interactionMode,
            createdBy: "agent",
            creationSource: "mcp",
            createdAt: "2026-01-01T00:00:00.000Z" as never,
            updatedAt: "2026-01-01T00:00:00.000Z" as never,
            nextRunAt: "2026-01-01T02:00:00.000Z" as never,
            lastRunAt: null,
            lastRunStatus: "never",
            lastRunError: null,
            runCount: 0,
            botId: input.botId,
          },
        }),
      delete: ({ id }) => Effect.succeed({ id }),
    }),
    Layer.mock(BotService.BotService)({
      list: () => Effect.succeed({ bots: [bot] }),
      findByThread: (id) => Effect.succeed(id === homeThread ? bot : null),
      updateNotes: ({ threadId: id, notes }) =>
        Effect.succeed(id === homeThread ? { ...bot, notes } : null),
      listMcpToolsForThread: ({ threadId: id }) =>
        id === homeThread
          ? Effect.succeed([
              {
                serverId: "composio-1",
                serverName: "Composio",
                kind: "composio" as const,
                tool: {
                  name: "GITHUB_LIST_ISSUES",
                  description: "List GitHub issues",
                  inputSchema: { type: "object", properties: {} },
                },
              },
            ])
          : Effect.fail(
              new (class extends Error {
                override message = "This thread is not a bot's home thread.";
              })() as never,
            ),
      callMcpToolForThread: ({ server, tool }) =>
        Effect.succeed({ isError: false, text: `ok:${server}:${tool}` }),
      getSkillForThread: ({ threadId: id, skill }) =>
        id === homeThread && skill === "release-checklist"
          ? Effect.succeed({
              id: "release-checklist",
              name: "Release Checklist",
              description: "Verify changelogs before tagging.",
              content: "1. Run tests\n2. Check changelog",
              enabled: true,
            })
          : Effect.fail(
              new (class extends Error {
                override message = "Skill not found.";
              })() as never,
            ),
      getDocForThread: ({ threadId: id, doc }) =>
        id === homeThread && doc === "plan-mayo"
          ? Effect.succeed({
              id: "plan-mayo",
              title: "Plan Mayo",
              content: "# Plan\n\n- Paso 1",
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
            })
          : Effect.fail(
              new (class extends Error {
                override message = "Document not found.";
              })() as never,
            ),
      upsertDocForThread: ({ title, content }) =>
        Effect.succeed({
          id: "plan-mayo",
          title,
          content,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        }),
      deleteDocForThread: () => Effect.void,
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
      bots: [{ id: bot.id, name: "Ada", enabled: true }],
    });

    const skillResults = yield* callAll(homeThread, [
      { action: "list_skills" },
      { action: "get_skill", skill: "release-checklist" },
      { action: "get_skill" },
    ]);
    expect(skillResults[0]).toEqual({
      skills: [
        {
          id: "release-checklist",
          name: "Release Checklist",
          description: "Verify changelogs before tagging.",
        },
      ],
    });
    expect(skillResults[1]).toEqual({
      skill: {
        id: "release-checklist",
        name: "Release Checklist",
        description: "Verify changelogs before tagging.",
        content: "1. Run tests\n2. Check changelog",
      },
    });
    expect(skillResults[2]).toMatchObject({ code: "invalid_request" });

    const followupResults = yield* callAll(homeThread, [
      {
        action: "schedule_followup",
        title: "Check Barbara reply",
        prompt: "Check Gmail for Barbara",
        delayMinutes: 120,
      },
      {
        action: "schedule_followup",
        title: "Missing timing",
        prompt: "Should fail",
      },
      { action: "list_followups" },
      { action: "cancel_followup", followupId: "scheduled-task:followup-1" },
      { action: "cancel_followup", followupId: "scheduled-task:other-bot" },
    ]);
    expect(followupResults[0]).toEqual({
      followup: {
        id: "scheduled-task:followup-1",
        title: "Check Barbara reply",
        nextRunAt: "2026-01-01T02:00:00.000Z",
      },
    });
    expect(followupResults[1]).toMatchObject({ code: "invalid_request" });
    expect(followupResults[2]).toEqual({
      followups: [
        {
          id: "scheduled-task:followup-1",
          title: "Check Barbara reply",
          enabled: true,
          nextRunAt: "2026-01-01T02:00:00.000Z",
          prompt: "Check Gmail for Barbara",
        },
      ],
    });
    expect(followupResults[3]).toEqual({ deleted: true });
    expect(followupResults[4]).toMatchObject({ code: "invalid_request" });

    const docResults = yield* callAll(homeThread, [
      { action: "write_doc", title: "Plan Mayo", content: "# Plan\n\n- Paso 1" },
      { action: "read_doc", doc: "plan-mayo" },
      { action: "list_docs" },
      { action: "delete_doc", doc: "plan-mayo" },
    ]);
    expect(docResults[0]).toEqual({
      doc: {
        id: "plan-mayo",
        title: "Plan Mayo",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    });
    expect(docResults[1]).toEqual({
      doc: {
        id: "plan-mayo",
        title: "Plan Mayo",
        content: "# Plan\n\n- Paso 1",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    });
    expect(docResults[2]).toEqual({ docs: [] });
    expect(docResults[3]).toEqual({ deleted: true });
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

it.effect("t3_bot_mcp lists and calls configured MCP servers for a bot thread", () =>
  Effect.gen(function* () {
    const toolkit = yield* BotToolkit;
    const run = (params: Record<string, unknown>) =>
      toolkit.handle("t3_bot_mcp", params as never).pipe(
        Stream.unwrap,
        Stream.runCollect,
        Effect.map((parts) => parts.at(-1)?.result),
      );
    const servers = yield* run({ action: "servers" });
    expect(servers).toEqual({
      servers: [{ id: "composio-1", name: "Composio", kind: "composio" }],
    });
    const tools = yield* run({ action: "list_tools" });
    expect(tools).toMatchObject({
      tools: [{ serverName: "Composio", name: "GITHUB_LIST_ISSUES" }],
    });
    const called = yield* run({
      action: "call_tool",
      server: "Composio",
      tool: "GITHUB_LIST_ISSUES",
    });
    expect(called).toEqual({
      result: { isError: false, text: "ok:Composio:GITHUB_LIST_ISSUES" },
    });
  }).pipe(
    Effect.provide(
      McpToolAccess.HandlersLayer.layer(BotHandlers.layer).pipe(
        Layer.provideMerge(layerFor(homeThread)),
      ),
    ),
  ),
);
