# This fork

T3 Code plus **Bots** — long-lived, autonomous assistants with their own chat, memory, Markdown docs,
custom avatars, shared rooms, and multi-bot orchestration (see
[docs/user/bots.md](../docs/user/bots.md)). Upstream is `upstream` = pingdotgg/t3code; this folder
only exists here, so upstream never conflicts with it.

## What this fork adds

- **Clean bot chat:** Multi-bubble conversational UI with per-bubble quote/reply, mandatory clickable
  question selectors, parallel subagent orchestration, and collapsible bot-to-bot coordination rows
  so sibling chatter never floods your chat.
- **Custom avatars & self-updates:** Upload any PNG/JPG/WebP/GIF image (auto center-cropped and
  compressed) per bot from the UI, or tell a bot to update its own avatar via
  `t3_bot(action: "update_avatar")`.
- **Per-bot Markdown Docs:** Named reports, plans, audits, and drafts stored per bot (`Docs` button
  in the chat header and bot editor; `list_docs`, `read_doc`, `write_doc`, `delete_doc` in
  `t3_bot`) so long outputs stay organized outside chat.
- **Bot Rooms & bot-to-bot messaging:** Create shared **Rooms** (`#channel`) with multiple bots,
  mention `@BotName` (or message everyone in the room), and let bots coordinate directly via
  `message_bot`, `list_rooms`, `read_room`, and `post_room` with built-in anti-loop safeguards.
- **Bot creation handoff & Chief Orchestrator:** Ask any bot to spin up a new bot and hand off its
  first task (`create_bot`), and designate one bot as the **Chief Orchestrator** with optional
  **Auto-approve subordinate bots** so subordinate bots inherit approval automatically or escalate
  via `request_approval`.
- **Proactive check-ins & self-follow-ups:** Configurable heartbeat intervals with quiet hours,
  silent `[[NO_ACTION]]` suppression, and bot self-scheduled reminders (`schedule_followup`,
  `list_followups`, `cancel_followup`).
- **Skills & Integrations:** Per-bot reusable skills (`SKILL.md`), shared/per-bot Composio & custom
  HTTP MCP servers, 2-way Telegram channels, outbound Slack/Discord/JSON webhooks, and Google Meet
  integration.

## Running it

```sh
fork/deploy.sh
```

Installs the fork as both a native Electron desktop launcher (`~/.local/bin/t3code-bots`, overriding
the user's `T3 Code` desktop entry at `~/.local/share/applications/t3code.desktop` against your real
`~/.t3` data, safe from AUR/pacman updates to `/opt/t3code-bin`) and a standalone background server
(`t3-bots` user service on http://localhost:3790 with isolated data in `~/.t3-bots`). Code lives in
a separate checkout at `~/.local/share/t3-bots/app`. Unpackaged Electron and foreground `serve` never
self-update, so official releases cannot replace them. `fork/deploy.sh <revision>` rolls back, and
`rm ~/.local/share/applications/t3code.desktop` returns your desktop launcher to the official app.

It also enables the `t3-bots-update` timer: every Monday `fork/auto-update.sh` syncs, redeploys
only if every check passes, pushes the branch, and sends a desktop notification either way (log in
`~/.t3-bots/update.log`). `systemctl --user disable --now t3-bots-update.timer` turns it off.

Official mobile and desktop apps can connect to this server, but only this server's web page shows
bots.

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
