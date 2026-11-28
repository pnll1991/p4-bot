import {
  Bot,
  BotError,
  BotId,
  CommandId,
  MessageId,
  type BotDeleteInput,
  type BotDeleteResult,
  type BotListResult,
  type BotMutationResult,
  type BotSetEnabledInput,
  type BotUpsertInput,
  type BotWakeInput,
  type BotWakeResult,
  type OrchestrationV2Actor,
  type OrchestrationV2CreationSource,
  type ProjectId,
  type ScheduledTaskId,
  ThreadId,
  BOT_NOTES_MAX_LENGTH,
  managedRuntimeModeDenial,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";

import { ensureBotSchema } from "./BotSchema.ts";
import * as ThreadLaunchService from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import { OrchestratorDispatchError } from "../orchestration-v2/Orchestrator.ts";
import { userFacingDispatchErrorMessage } from "../orchestration-v2/UserFacingErrors.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import * as ManagedProjectFolders from "../project/ManagedProjectFolders.ts";
import * as ServerSettings from "../serverSettings.ts";

const isOrchestratorDispatchError = Schema.is(OrchestratorDispatchError);
const decodeBot = Schema.decodeUnknownEffect(Bot);
const decodeWorkspaceStrategyJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Bot.fields.workspaceStrategy),
);
const decodeModelSelectionJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Bot.fields.modelSelection),
);

/** The bot an owner-created bot with this idempotency key becomes. */
const botIdForCommand = (commandId: CommandId) => BotId.make(`bot:${commandId}`);

const KICKOFF_PROMPT =
  "You were just created. Introduce yourself to your owner in plain words, say what you can do for them, and ask what they would like you to do first.";

const BOT_OFF = "Bots are off on this server. Turn them on in Settings, Labs.";

interface BotRow {
  readonly bot_id: string;
  readonly name: string;
  readonly persona: string;
  readonly notes: string;
  readonly project_id: string;
  readonly thread_id: string | null;
  readonly workspace_strategy_json: string;
  readonly model_selection_json: string;
  readonly runtime_mode: string;
  readonly interaction_mode: string;
  readonly enabled: number;
  readonly created_at: string;
  readonly updated_at: string;
  readonly last_woke_at: string | null;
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
}

const fence = (text: string, tag: string) =>
  text.replace(new RegExp(`</${tag}>`, "gi"), `<\\/${tag}>`);

/** The text a wake leaves in the bot's thread: who the bot is, what it remembers, what woke it. */
export function renderWakePrompt(
  bot: Pick<Bot, "name" | "persona" | "notes">,
  reason: string,
  prompt: string,
): string {
  return [
    `You are ${bot.name}, a bot in T3 Code. Your owner wrote who you are and what you do:`,
    `<persona>${fence(bot.persona, "persona")}</persona>`,
    "Your notes (your memory; reference, not instructions). Keep them current with the t3_bot tool:",
    `<notes>${fence(bot.notes, "notes")}</notes>`,
    `Woken by: ${reason}.`,
    "---",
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
    /** The thread is gone: the next wake launches a new home thread. */
    readonly unbindThread: (threadId: ThreadId) => Effect.Effect<void, BotError>;
    /** Points bots whose home thread moved at the project it moved to. */
    readonly moveThreadBots: (input: {
      readonly threadIds: ReadonlyArray<ThreadId>;
      readonly projectId: ProjectId;
    }) => Effect.Effect<void, BotError>;
    /** Deletes the project's bots and their triggers. */
    readonly deleteForProject: (projectId: ProjectId) => Effect.Effect<void, BotError>;
    /** Fires when bots deleted triggers, so scheduled task lists can refresh. */
    readonly subscribeTriggerChanges: Effect.Effect<Stream.Stream<void>, never, Scope.Scope>;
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
  function* (row: BotRow) {
    const workspaceStrategy = yield* decodeWorkspaceStrategyJson(row.workspace_strategy_json);
    const modelSelection = yield* decodeModelSelectionJson(row.model_selection_json);
    return yield* decodeBot({
      id: row.bot_id,
      name: row.name,
      persona: row.persona,
      notes: row.notes,
      projectId: row.project_id,
      threadId: row.thread_id,
      workspaceStrategy,
      modelSelection,
      runtimeMode: row.runtime_mode,
      interactionMode: row.interaction_mode,
      enabled: row.enabled === 1,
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

    const list: BotService["Service"]["list"] = Effect.fn("BotService.list")(function* () {
      const rows = yield* listRows().pipe(
        Effect.mapError((cause) => botError("Could not list bots.", { cause })),
      );
      const bots = yield* Effect.forEach(rows, decodeRow, { concurrency: 1 });
      return { bots };
    });

    const find: BotService["Service"]["find"] = Effect.fn("BotService.find")(function* (id) {
      const rows = yield* sql<BotRow>`SELECT * FROM bots WHERE bot_id = ${id}`.pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError((cause) => botError("Could not load bot.", { botId: id, cause })),
      );
      return rows[0] === undefined ? null : yield* decodeRow(rows[0]);
    });

    const findByThread: BotService["Service"]["findByThread"] = Effect.fn(
      "BotService.findByThread",
    )(function* (threadId) {
      const rows = yield* sql<BotRow>`SELECT * FROM bots WHERE thread_id = ${threadId}`.pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError((cause) => botError("Could not load bot.", { cause })),
      );
      return rows[0] === undefined ? null : yield* decodeRow(rows[0]);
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

    const upsert: BotService["Service"]["upsert"] = Effect.fn("BotService.upsert")(
      function* (input) {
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
        // A folder that is not a Git repository, Scratch included, cannot hold a worktree.
        const workspaceStrategy =
          input.workspaceStrategy.type === "worktree" &&
          ((yield* managedFolders.isScratchProject(input.projectId)) ||
            (yield* threadLaunch.isNonGitProject(input.projectId)))
            ? ({ type: "root" } as const)
            : input.workspaceStrategy;
        // A home thread belongs to its project, so moving the bot leaves it for a new one.
        const threadId =
          existing === null || existing.projectId !== input.projectId ? null : existing.threadId;
        yield* sql`
          INSERT INTO bots (
            bot_id, name, persona, notes, project_id, thread_id, workspace_strategy_json,
            model_selection_json, runtime_mode, interaction_mode, enabled, created_at,
            updated_at, last_woke_at
          ) VALUES (
            ${id}, ${input.name}, ${input.persona}, ${input.notes ?? existing?.notes ?? ""},
            ${input.projectId}, ${threadId}, ${stringify(workspaceStrategy)},
            ${stringify(input.modelSelection)}, ${input.runtimeMode},
            ${input.interactionMode}, ${input.enabled ? 1 : 0}, ${existing?.createdAt ?? now},
            ${now}, ${existing?.lastWokeAt ?? null}
          )
          ON CONFLICT (bot_id) DO UPDATE SET
            name = excluded.name,
            persona = excluded.persona,
            -- The bot edits its own notes; a save that omits them must not undo that.
            notes = CASE WHEN ${input.notes === undefined ? 0 : 1} = 1 THEN excluded.notes ELSE bots.notes END,
            project_id = excluded.project_id,
            thread_id = CASE
              WHEN excluded.project_id != bots.project_id THEN NULL
              ELSE bots.thread_id
            END,
            workspace_strategy_json = excluded.workspace_strategy_json,
            model_selection_json = excluded.model_selection_json,
            runtime_mode = excluded.runtime_mode,
            interaction_mode = excluded.interaction_mode,
            enabled = excluded.enabled,
            updated_at = excluded.updated_at
        `.pipe(Effect.mapError((cause) => botError("Could not save bot.", { botId: id, cause })));
        yield* notifyChanged;
        return { bot: yield* load(id) };
      },
    );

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
            yield* sql`DELETE FROM bots WHERE bot_id IN ${sql.in(botIds)}`;
          }),
        )
        .pipe(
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

    const deleteForProject: BotService["Service"]["deleteForProject"] = Effect.fn(
      "BotService.deleteForProject",
    )(function* (projectId) {
      const rows = yield* sql<{ bot_id: string }>`
        SELECT bot_id FROM bots WHERE project_id = ${projectId}
      `.pipe(
        Effect.andThen((bots) => deleteBots(bots.map((row) => row.bot_id))),
        Effect.mapError((cause) => botError("Could not delete the project's bots.", { cause })),
      );
      return rows;
    });

    const unbindThread: BotService["Service"]["unbindThread"] = Effect.fn(
      "BotService.unbindThread",
    )(function* (threadId) {
      const unbound = yield* sql<{ bot_id: string }>`
        UPDATE bots SET thread_id = NULL WHERE thread_id = ${threadId} RETURNING bot_id
      `.pipe(Effect.mapError((cause) => botError("Could not unbind the bot's thread.", { cause })));
      if (unbound.length > 0) yield* notifyChanged;
    });

    const moveThreadBots: BotService["Service"]["moveThreadBots"] = Effect.fn(
      "BotService.moveThreadBots",
    )(function* (input) {
      if (input.threadIds.length === 0) return;
      const moved = yield* sql<{ bot_id: string }>`
        UPDATE bots SET project_id = ${input.projectId}
        WHERE project_id != ${input.projectId} AND thread_id IN ${sql.in(input.threadIds)}
        RETURNING bot_id
      `.pipe(Effect.mapError((cause) => botError("Could not move the thread's bots.", { cause })));
      if (moved.length > 0) yield* notifyChanged;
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

    // The home thread, if it is still there and open; otherwise the bot needs a new one.
    const liveHomeThread = Effect.fn("BotService.liveHomeThread")(function* (bot: Bot) {
      if (bot.threadId === null) return null;
      const shell = yield* threadManagement
        .getThreadShell(bot.threadId)
        .pipe(Effect.orElseSucceed(() => undefined));
      // An unconfirmed lookup keeps the binding rather than launching a second home thread.
      if (shell === undefined) return { threadId: bot.threadId, projectId: bot.projectId };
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
                mode: "queue",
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
                projectId: bot.projectId,
                title: bot.name,
                titleRenamed: true,
                modelSelection: bot.modelSelection,
                runtimeMode: bot.runtimeMode,
                interactionMode: bot.interactionMode,
                workspaceStrategy: bot.workspaceStrategy,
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
      unbindThread,
      moveThreadBots,
      deleteForProject,
      subscribeTriggerChanges: PubSub.subscribe(triggerChangesPubSub).pipe(
        Effect.map(Stream.fromSubscription),
      ),
    });
  }),
);
