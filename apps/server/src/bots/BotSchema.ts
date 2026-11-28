import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

/**
 * Not an upstream migration: a fork id in that chain collides with a future upstream one.
 * Idempotent DDL with its own version row; never alters an upstream table.
 */
const BOT_SCHEMA_VERSION = 1;

export const ensureBotSchema = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE IF NOT EXISTS bot_schema_version (version INTEGER NOT NULL)`;
  yield* sql`
    CREATE TABLE IF NOT EXISTS bots (
      bot_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      persona TEXT NOT NULL,
      notes TEXT NOT NULL,
      project_id TEXT NOT NULL,
      thread_id TEXT,
      workspace_strategy_json TEXT NOT NULL,
      model_selection_json TEXT NOT NULL,
      runtime_mode TEXT NOT NULL,
      interaction_mode TEXT NOT NULL,
      enabled INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_woke_at TEXT
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS bot_triggers (
      scheduled_task_id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL
    )
  `;
  yield* sql`CREATE INDEX IF NOT EXISTS bot_triggers_bot ON bot_triggers (bot_id)`;
  yield* sql`
    CREATE INDEX IF NOT EXISTS bots_thread ON bots (thread_id) WHERE thread_id IS NOT NULL
  `;
  const versions = yield* sql<{ version: number }>`SELECT version FROM bot_schema_version`;
  if (versions.length === 0) {
    yield* sql`INSERT INTO bot_schema_version (version) VALUES (${BOT_SCHEMA_VERSION})`;
  }
  // Future bot schema changes: branch on the stored version here, then update the row.
  // Links of deleted tasks are dead weight; reads ignore them and this sweeps them.
  yield* sql`
    DELETE FROM bot_triggers
    WHERE scheduled_task_id NOT IN (SELECT task_id FROM scheduled_tasks)
  `.pipe(Effect.ignore);
});
