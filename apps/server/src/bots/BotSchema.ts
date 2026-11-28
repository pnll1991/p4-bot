import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

/**
 * Not an upstream migration: a fork id in that chain collides with a future upstream one.
 * Idempotent DDL with its own version row; never alters an upstream table.
 */
const BOT_SCHEMA_VERSION = 4;

export const ensureBotSchema = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE IF NOT EXISTS bot_schema_version (version INTEGER NOT NULL)`;
  yield* sql`
    CREATE TABLE IF NOT EXISTS bots (
      bot_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      persona TEXT NOT NULL,
      notes TEXT NOT NULL,
      avatar TEXT,
      thread_id TEXT,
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
  yield* sql`
    CREATE TABLE IF NOT EXISTS bot_mcp_servers (
      bot_id TEXT NOT NULL,
      server_id TEXT NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      url TEXT NOT NULL,
      auth_header_name TEXT,
      auth_token TEXT,
      enabled INTEGER NOT NULL,
      sort_order INTEGER NOT NULL,
      PRIMARY KEY (bot_id, server_id)
    )
  `;
  yield* sql`CREATE INDEX IF NOT EXISTS bot_triggers_bot ON bot_triggers (bot_id)`;
  yield* sql`CREATE INDEX IF NOT EXISTS bot_mcp_servers_bot ON bot_mcp_servers (bot_id, sort_order)`;
  yield* sql`
    CREATE INDEX IF NOT EXISTS bots_thread ON bots (thread_id) WHERE thread_id IS NOT NULL
  `;
  // v1 tied bots to a project; v2 decouples them onto T3 Code's Scratch home folder.
  const columns = yield* sql<{ name: string }>`PRAGMA table_info(bots)`;
  if (columns.some((column) => column.name === "project_id")) {
    yield* sql.withTransaction(
      Effect.gen(function* () {
        yield* sql`
          CREATE TABLE bots_v2 (
            bot_id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            persona TEXT NOT NULL,
            notes TEXT NOT NULL,
            avatar TEXT,
            thread_id TEXT,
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
          INSERT INTO bots_v2 (
            bot_id, name, persona, notes, avatar, thread_id, model_selection_json,
            runtime_mode, interaction_mode, enabled, created_at, updated_at, last_woke_at
          )
          SELECT
            bot_id, name, persona, notes, NULL, thread_id, model_selection_json,
            runtime_mode, interaction_mode, enabled, created_at, updated_at, last_woke_at
          FROM bots
        `;
        yield* sql`DROP TABLE bots`;
        yield* sql`ALTER TABLE bots_v2 RENAME TO bots`;
        yield* sql`
          CREATE INDEX IF NOT EXISTS bots_thread ON bots (thread_id) WHERE thread_id IS NOT NULL
        `;
      }),
    );
  } else if (!columns.some((column) => column.name === "avatar")) {
    yield* sql`ALTER TABLE bots ADD COLUMN avatar TEXT`;
  }
  const versions = yield* sql<{ version: number }>`SELECT version FROM bot_schema_version`;
  if (versions.length === 0) {
    yield* sql`INSERT INTO bot_schema_version (version) VALUES (${BOT_SCHEMA_VERSION})`;
  } else if (versions[0]!.version < BOT_SCHEMA_VERSION) {
    yield* sql`UPDATE bot_schema_version SET version = ${BOT_SCHEMA_VERSION}`;
  }
  // Links of deleted tasks are dead weight; reads ignore them and this sweeps them.
  yield* sql`
    DELETE FROM bot_triggers
    WHERE scheduled_task_id NOT IN (SELECT task_id FROM scheduled_tasks)
  `.pipe(Effect.ignore);
});
