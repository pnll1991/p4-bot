import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    CREATE TABLE bots (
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
  // A scheduled task with a bot_id is one of that bot's triggers.
  yield* sql`ALTER TABLE scheduled_tasks ADD COLUMN bot_id TEXT`;
  yield* sql`CREATE INDEX scheduled_tasks_bot ON scheduled_tasks (bot_id) WHERE bot_id IS NOT NULL`;
  yield* sql`CREATE INDEX bots_thread ON bots (thread_id) WHERE thread_id IS NOT NULL`;
});
