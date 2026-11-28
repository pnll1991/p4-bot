# This fork

T3 Code plus **Bots** (named assistants with their own chat, notes and schedule triggers; see
[docs/user/bots.md](../docs/user/bots.md)). Upstream is `upstream` = pingdotgg/t3code; this folder
only exists here, so upstream never conflicts with it.

## Updating to the latest T3 Code

```sh
fork/sync-upstream.sh
```

It rebases the fork's commits onto `upstream/main`, rebuilds the files that always conflict (the
web route tree, the translation catalogs, whose bot translations live in `fork/i18n/`, and the
measured `agentContextBudget.json`), installs
dependencies and runs `vp run check:changed`. The branch before the sync is kept as
`<branch>-before-sync`; `git reset --hard <branch>-before-sync` undoes it. Git remembers how you
resolved a conflict (`rerere`), so the same conflict resolves itself next time.

If it stops on a real conflict, it lists the files. Resolve them (or ask an agent to, pointing it
at this file), `git add` them, `git rebase --continue`, and run the script again.

After changing bot copy, run `vp run i18n:generate` in `apps/web` / `apps/mobile`, translate the
new keys in every locale, then `node fork/i18n-overlay.mjs save web` (and `mobile`).

## Rules that keep updates safe

- **No upstream migrations.** Never add a file to `apps/server/src/persistence/Migrations/`. The
  migrator skips every id up to the highest recorded, so a fork migration breaks the database the day
  upstream ships the same id. Bot tables are created by `apps/server/src/bots/BotSchema.ts`
  (`CREATE TABLE IF NOT EXISTS`, own `bot_schema_version`); add bot schema changes there.
- **Never alter upstream tables.** Link to them from bot-owned tables instead (`bot_triggers`).
- **Keep bot code in bot folders** (`apps/server/src/bots`, `apps/web/src/components/bots`,
  `apps/mobile/src/features/bots`, `packages/contracts/src/bot.ts`). Upstream files only get small
  hooks, so conflicts stay small.
- New wire fields stay optional so older clients and servers keep working.
