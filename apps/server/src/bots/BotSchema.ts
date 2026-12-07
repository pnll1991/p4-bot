import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

/**
 * Not an upstream migration: a fork id in that chain collides with a future upstream one.
 * Idempotent DDL with its own version row; never alters an upstream table.
 */
const BOT_SCHEMA_VERSION = 14;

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
      composio_enabled INTEGER NOT NULL DEFAULT 0,
      composio_toolkits_json TEXT,
      thread_id TEXT,
      model_selection_json TEXT NOT NULL,
      runtime_mode TEXT NOT NULL,
      interaction_mode TEXT NOT NULL,
      enabled INTEGER NOT NULL,
      is_orchestrator INTEGER NOT NULL DEFAULT 0,
      orchestrator_auto_approve INTEGER NOT NULL DEFAULT 0,
      created_by_bot_id TEXT,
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
  yield* sql`
    CREATE TABLE IF NOT EXISTS bot_composio_config (
      singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
      url TEXT NOT NULL,
      auth_header_name TEXT,
      api_key TEXT,
      updated_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS bot_telegram_channels (
      bot_id TEXT PRIMARY KEY,
      bot_token TEXT NOT NULL,
      bot_username TEXT,
      chat_id TEXT,
      chat_label TEXT,
      pairing_code TEXT,
      pairing_created_at TEXT,
      enabled INTEGER NOT NULL DEFAULT 1,
      notify_on_wakes INTEGER NOT NULL DEFAULT 1,
      last_update_id INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS bot_outbound_webhooks (
      bot_id TEXT PRIMARY KEY,
      url TEXT NOT NULL,
      format TEXT NOT NULL DEFAULT 'auto',
      enabled INTEGER NOT NULL DEFAULT 1,
      notify_on_wakes INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS bot_skills (
      bot_id TEXT NOT NULL,
      skill_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      content TEXT NOT NULL,
      source TEXT,
      enabled INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (bot_id, skill_id)
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS bot_meeting_config (
      singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
      provider TEXT NOT NULL DEFAULT 'recall',
      base_url TEXT NOT NULL,
      api_key TEXT,
      updated_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS bot_meeting_channels (
      bot_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 0,
      auto_join_desktop INTEGER NOT NULL DEFAULT 0,
      display_name TEXT,
      entry_message TEXT,
      updated_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS bot_meeting_sessions (
      session_id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      external_bot_id TEXT NOT NULL,
      meet_code TEXT NOT NULL,
      meeting_url TEXT NOT NULL,
      status TEXT NOT NULL,
      trigger TEXT NOT NULL DEFAULT 'manual',
      error_message TEXT,
      woke_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS bot_proactive_configs (
      bot_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 0,
      interval_minutes INTEGER NOT NULL DEFAULT 60,
      quiet_start_hour INTEGER,
      quiet_end_hour INTEGER,
      focus_prompt TEXT,
      last_check_at TEXT,
      updated_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS bot_docs (
      bot_id TEXT NOT NULL,
      doc_id TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (bot_id, doc_id)
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS bot_rooms (
      room_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      topic TEXT NOT NULL DEFAULT '',
      member_bot_ids_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS bot_room_messages (
      message_id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL,
      sender_kind TEXT NOT NULL,
      sender_bot_id TEXT,
      sender_name TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `;
  yield* sql`CREATE INDEX IF NOT EXISTS bot_triggers_bot ON bot_triggers (bot_id)`;
  yield* sql`CREATE INDEX IF NOT EXISTS bot_mcp_servers_bot ON bot_mcp_servers (bot_id, sort_order)`;
  yield* sql`CREATE INDEX IF NOT EXISTS bot_skills_bot ON bot_skills (bot_id, sort_order)`;
  yield* sql`CREATE INDEX IF NOT EXISTS bot_docs_bot ON bot_docs (bot_id, updated_at DESC)`;
  yield* sql`CREATE INDEX IF NOT EXISTS bot_room_messages_room ON bot_room_messages (room_id, created_at ASC)`;
  yield* sql`CREATE INDEX IF NOT EXISTS bot_meeting_sessions_bot ON bot_meeting_sessions (bot_id, created_at DESC)`;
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
            composio_enabled INTEGER NOT NULL DEFAULT 0,
            composio_toolkits_json TEXT,
            thread_id TEXT,
            model_selection_json TEXT NOT NULL,
            runtime_mode TEXT NOT NULL,
            interaction_mode TEXT NOT NULL,
            enabled INTEGER NOT NULL,
            is_orchestrator INTEGER NOT NULL DEFAULT 0,
            orchestrator_auto_approve INTEGER NOT NULL DEFAULT 0,
            created_by_bot_id TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            last_woke_at TEXT
          )
        `;
        yield* sql`
          INSERT INTO bots_v2 (
            bot_id, name, persona, notes, avatar, composio_enabled, composio_toolkits_json,
            thread_id, model_selection_json, runtime_mode, interaction_mode, enabled,
            created_at, updated_at, last_woke_at
          )
          SELECT
            bot_id, name, persona, notes, NULL, 0, NULL, thread_id, model_selection_json,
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
  } else {
    if (!columns.some((column) => column.name === "avatar")) {
      yield* sql`ALTER TABLE bots ADD COLUMN avatar TEXT`;
    }
    if (!columns.some((column) => column.name === "composio_enabled")) {
      yield* sql`ALTER TABLE bots ADD COLUMN composio_enabled INTEGER NOT NULL DEFAULT 0`;
    }
    if (!columns.some((column) => column.name === "composio_toolkits_json")) {
      yield* sql`ALTER TABLE bots ADD COLUMN composio_toolkits_json TEXT`;
    }
    if (!columns.some((column) => column.name === "is_orchestrator")) {
      yield* sql`ALTER TABLE bots ADD COLUMN is_orchestrator INTEGER NOT NULL DEFAULT 0`;
    }
    if (!columns.some((column) => column.name === "orchestrator_auto_approve")) {
      yield* sql`ALTER TABLE bots ADD COLUMN orchestrator_auto_approve INTEGER NOT NULL DEFAULT 0`;
    }
    if (!columns.some((column) => column.name === "created_by_bot_id")) {
      yield* sql`ALTER TABLE bots ADD COLUMN created_by_bot_id TEXT`;
    }
  }
  const telegramColumns = yield* sql<{ name: string }>`PRAGMA table_info(bot_telegram_channels)`;
  if (!telegramColumns.some((column) => column.name === "pairing_code")) {
    yield* sql`ALTER TABLE bot_telegram_channels ADD COLUMN pairing_code TEXT`;
  }
  if (!telegramColumns.some((column) => column.name === "pairing_created_at")) {
    yield* sql`ALTER TABLE bot_telegram_channels ADD COLUMN pairing_created_at TEXT`;
  }
  const versions = yield* sql<{ version: number }>`SELECT version FROM bot_schema_version`;
  const previousVersion = versions[0]?.version ?? 0;
  // One-time v5 convenience: promote an existing per-bot Composio key into the shared config if empty.
  if (previousVersion > 0 && previousVersion < 5) {
    const existingShared = yield* sql<{ singleton_id: number }>`
      SELECT singleton_id FROM bot_composio_config WHERE singleton_id = 1
    `;
    if (existingShared.length === 0) {
      const existingComposio = yield* sql<{
        url: string;
        auth_header_name: string | null;
        auth_token: string;
      }>`
        SELECT url, auth_header_name, auth_token FROM bot_mcp_servers
        WHERE kind = 'composio' AND auth_token IS NOT NULL AND auth_token != ''
        ORDER BY enabled DESC, sort_order ASC
        LIMIT 1
      `;
      const seed = existingComposio[0];
      if (seed !== undefined) {
        yield* sql`
          INSERT INTO bot_composio_config (singleton_id, url, auth_header_name, api_key, updated_at)
          VALUES (1, ${seed.url}, ${seed.auth_header_name}, ${seed.auth_token}, CURRENT_TIMESTAMP)
        `;
      }
    }
  }
  if (versions.length === 0) {
    yield* sql`INSERT INTO bot_schema_version (version) VALUES (${BOT_SCHEMA_VERSION})`;
  } else if (previousVersion < BOT_SCHEMA_VERSION) {
    yield* sql`UPDATE bot_schema_version SET version = ${BOT_SCHEMA_VERSION}`;
  }
  // Links of deleted tasks are dead weight; reads ignore them and this sweeps them.
  yield* sql`
    DELETE FROM bot_triggers
    WHERE scheduled_task_id NOT IN (SELECT task_id FROM scheduled_tasks)
  `.pipe(Effect.ignore);
});
