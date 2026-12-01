# Bots

A bot (Labs) is a named assistant with its own chat and memory. You tell it who it is and what it does, pick a model, and it keeps one chat thread in its own workspace folder (not tied to any project). Triggers wake it on a schedule, and each wake arrives in that same chat, so the bot sees what it did before. When it needs to work inside a repository, it can use T3 Code's project and thread tools.

Use a **scheduled task** for a single prompt on a timer; use a **bot** when you want the same assistant to come back to the work with its own instructions and notes; use a **workflow** for multi-stage pipelines.

## Enable bots

Turn on **Settings → Labs → Bots** on the server that will run them (or set `"botsEnabled": true` in `~/.t3/userdata/settings.json` on headless servers). While it is off, bots and their triggers do not wake. On mobile, the toggle is under Labs and bots appear in **Settings → Bots**.

## Create a bot

Choose **+** in the **Bots** section of the sidebar, or open **Bots** from the sidebar footer or command palette and choose **New bot**. Give it a name and describe who it is and what it does in plain words. Clicking a bot in the sidebar (or **Open chat** on its page) opens its thread: on the first open the bot introduces itself and asks what you want it to do.

## Wake it on a schedule

On the bot's page, **New trigger** adds a schedule (at a time, once, or every interval) with a message telling the bot what to do. The run lands in the bot's chat. Triggers use the bot's model and permissions, and they are managed on the bot's page rather than under Scheduled tasks.

## Notes and Docs

**Notes** are the bot's short memory. The bot keeps them current itself with `t3_bot`, and every wake includes them. You can read and edit them on the bot's page; your edits only replace the notes when you change that field.

**Docs** hold longer Markdown outputs (reports, plans, audits, meeting summaries, drafts) so chat stays concise. Open **Docs** from the bot's chat header or editor to view, edit, copy, or delete documents.

## Custom avatars

Each bot has 12 built-in mascots plus custom image upload (`PNG`, `JPG`, `WebP`, or `GIF`), available when creating or editing a bot (or by clicking the bot's avatar in the editor header). You can also ask a bot directly in chat to change its own avatar.

## Bot-to-bot messaging and Rooms

- **Direct messages:** Bots can message sibling bots by name or ID to delegate work or share status. Internal bot-to-bot updates collapse into a compact expandable row in chat so your conversation stays uncluttered.
- **Rooms:** Open **Bots → New room** to create a shared channel with multiple bots. Mention `@BotName` to wake specific bots, or post without mentions to wake every enabled bot in the room. Bots can reply in the room and hand off to each other with `@BotName`.

## Creating bots from chat and Chief Orchestrator

- **Bot creation handoff:** Tell any bot to create a new specialized bot; it creates the bot, optionally adds it to a room, and immediately hands off its first task.
- **Chief Orchestrator:** Mark one bot as the **Chief Orchestrator** on its editor page. When **Auto-approve subordinate bots** is enabled, subordinate bots inherit approval automatically without pausing for individual confirmations; when off, approval requests escalate to the Chief Orchestrator.

## Proactive check-ins and integrations

On the bot's page you can enable **Proactive check-ins** (periodic heartbeats with quiet hours that stay completely silent when nothing needs your attention), install per-bot **Skills**, and connect **Composio / HTTP MCP servers**, **Telegram**, **Outbound webhooks**, and **Google Meet**.

## Pause and delete

**Pause** stops triggers from waking the bot until you resume it. **Delete** removes the bot and its triggers; its chat thread stays in the sidebar.
