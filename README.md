<div align="center">

# P4 Bot

**Open-source persistent AI bots with their own chat, memory, Markdown Docs, shared Rooms, integrations, and multi-bot orchestration — powered by your own coding agent subscriptions.**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Built on T3 Code](https://img.shields.io/badge/Upstream-T3%20Code-111111.svg)](https://github.com/pingdotgg/t3code)
[![Surfaces](https://img.shields.io/badge/Surfaces-Desktop%20%C2%B7%20Web%20%C2%B7%20Mobile-4f46e5.svg)](#quick-start--local-deployment)
[![MCP Ready](https://img.shields.io/badge/Protocol-MCP%20%2B%20Composio-0ea5e9.svg)](#integrations--channels)

[Showcase](#see-p4-bot-in-action) · [Features](#everything-included-today) · [Architecture](#how-p4-bot-works) · [Integrations](#integrations--channels) · [Bot Tools](#bot-mcp-toolkit) · [Quick Start](#quick-start--local-deployment) · [Upstream Sync](#syncing-with-upstream-t3-code)

</div>

<br />

<div align="center">
  <img src="./fork/assets/p4bot-hero.png" alt="P4 Bot — Multi-bubble bot chat with Chief Orchestrator Atlas, mascot sidebar, Docs badge, and collapsed bot-to-bot coordination row" width="100%" />
  <br />
  <sub><em>Clean WhatsApp-style multi-bubble chat with Chief Orchestrator <strong>Atlas</strong>, mascot sidebar, per-bot <strong>Docs</strong>, and collapsible internal bot-to-bot coordination rows.</em></sub>
</div>

<br />

> [!NOTE]
> **Unofficial fork.** P4 Bot is an unofficial, community-maintained fork built on the open-source codebase of [T3 Code](https://github.com/pingdotgg/t3code). It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. "T3 Code", "T3 Connect", and their logos are trademarks of T3 Tools, Inc. — see [TRADEMARK.md](./TRADEMARK.md).

---

## Why P4 Bot?

Coding agents are great for single tasks, but real work is ongoing: watching releases, triaging alerts, prepping briefings, taking meeting notes, and coordinating across specialists.

**P4 Bot** turns T3 Code's bring-your-own-subscription agent runtime (**Claude Code**, **Codex**, **Cursor**, **Grok**, **OpenCode**, **Antigravity**, **Kiro**, **Pi**, **Muse Code**, and **fx**) into a team of **long-lived, autonomous bots** that live outside any single repository, remember context across wakes, collaborate with each other in shared Rooms, write structured Markdown Docs, and plug into your real tools.

---

## See P4 Bot in Action

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="./fork/assets/p4bot-rooms.png" alt="P4 Bot shared Room #launch-ops with Atlas, Release Guard, and Ops Watcher collaborating via @mentions" width="100%" />
      <br />
      <strong>Shared Bot Rooms (<code>#channels</code>)</strong><br />
      <sub>Group multiple bots in one channel, ping <code>@BotName</code> (or everyone), and watch specialists coordinate with built-in anti-loop safeguards.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./fork/assets/p4bot-hub.png" alt="P4 Bot directory showing Rooms, Chief Orchestrator badge, specialist bots, and Composio connection" width="100%" />
      <br />
      <strong>Bots &amp; Rooms Hub</strong><br />
      <sub>Manage every bot and shared Room in one place, connect a shared Composio account, and spin up bots from ready-made templates.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./fork/assets/p4bot-editor.png" alt="P4 Bot Studio showing 12 mascot avatars, custom image upload, persona, persistent Notes, and Chief Orchestrator toggles" width="100%" />
      <br />
      <strong>Bot Studio &amp; Chief Orchestrator</strong><br />
      <sub>Pick from 12 mascots or upload custom avatars, edit persistent Notes memory, and promote one bot to <strong>Chief Orchestrator</strong> with delegated auto-approvals.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./fork/assets/p4bot-integrations.png" alt="P4 Bot proactive check-ins with quiet hours, scheduled and webhook triggers, and per-bot Skills" width="100%" />
      <br />
      <strong>Proactive Check-ins, Triggers &amp; Skills</strong><br />
      <sub>Configure heartbeats with quiet hours and silent <code>[[NO_ACTION]]</code> suppression, incoming webhooks, schedules, and per-bot <code>SKILL.md</code> skills.</sub>
    </td>
  </tr>
</table>

---

## How P4 Bot Works

```mermaid
flowchart LR
    Inputs["You, Schedules, Webhooks, Telegram & Meet"] --> Orchestrator["Chief Orchestrator Bot"]
    Orchestrator <--> Rooms["Shared Bot Rooms & Bot-to-Bot DMs"]
    Rooms <--> Specialists["Specialist Bots"]
    Orchestrator --> Memory["Persistent Notes & Markdown Docs"]
    Specialists --> Memory
    Specialists --> Tools["Skills, Composio, HTTP MCP & Subagents"]
    Orchestrator --> Outputs["Multi-Bubble Chat, Telegram & Slack/Discord"]
```

---

## Everything Included Today

### Clean, Noise-Free Bot Chat

- **Multi-bubble WhatsApp-style replies:** Bot answers automatically split into crisp, scannable paragraph bubbles while keeping fenced code blocks intact, gluing headings/lead-ins to lists, and filtering markdown divider clutter.
- **Built-in brevity & chief-of-staff mindset:** Bots stay concise in chat by default and route detailed audits, checklists, and reports into **Docs**.
- **Quote individual bubbles:** Reply directly to any specific bubble inside a multi-bubble bot message.
- **Interactive question selectors:** Whenever a bot offers choices or asks what to do next, it presents clickable structured options instead of long text menus.
- **Always-steer home threads:** Sending a new message while a bot is mid-turn immediately steers the active run instead of making you wait in a queue.
- **Collapsible bot-to-bot coordination:** Internal bot DMs and room pings fold into compact expandable rows (`Bot update · <Bot>`) so sibling coordination never floods your main chat.
- **Folded wake preambles:** System persona and memory context injected on each wake stay tucked neatly out of the way.

### Multi-Bot Orchestration & Shared Rooms

- **Bot Rooms (`#channels`):** Create shared rooms with multiple bots, mention `@BotName` to wake specific specialists (or post without mentions to wake everyone), and let bots hand work to each other with built-in anti-loop protection.
- **Bot-to-bot direct messages (`message_bot`):** Bots can DM any sibling bot by name or ID to delegate tasks or report status.
- **Chat-driven bot creation with handoff (`create_bot`):** Ask any bot to spin up a new specialist; it creates the bot, optionally adds it to a Room, and immediately passes off its first assignment.
- **Chief Orchestrator & delegated approvals:** Promote one bot to **Chief Orchestrator** (pinned in the sidebar even when the **Bots** section is collapsed). Enable **Auto-approve subordinate bots** so specialist bots inherit approval automatically, or escalate sensitive decisions via `request_approval`.
- **Parallel subagent orchestration:** When a request splits into two or more independent tracks, bots launch parallel subagents in the same turn and synthesize findings into Docs.

### Identity, Memory & Markdown Knowledge Base

- **Persistent `Notes` memory:** Every bot keeps short working memory updated via `t3_bot`, injected automatically on every wake and editable from Bot Studio.
- **Per-bot Markdown `Docs`:** Each bot owns up to 100 named Markdown documents (accessible from the **Docs** button in the chat header and Bot Editor) for launch audits, plans, meeting notes, and long drafts.
- **12 built-in mascots + custom avatars + self-updates:** Choose from 12 custom mascots (`mouse`, `raccoon`, `grok`, `cat`, `owl`, `fox`, `octo`, `ghost`, `bear`, `frog`, `duck`, `alien`), upload any `PNG`, `JPG`, `WebP`, or `GIF` (automatically center-cropped and compressed), or ask a bot in chat to change its own avatar.
- **Starter templates:** Spin up ready-to-go bots from built-in templates — **Blank**, **Inbox & Calendar**, **PR & Release Guard**, **Daily Briefing**, and **Webhook Ops** — with automatic Composio toolkit pre-selection.
- **Project-independent home threads:** Each bot keeps one continuous chat thread in its own workspace folder (kept out of your project list) and uses T3 Code's project/thread tools whenever it needs to work in a repository.

### Autonomous Wakes, Heartbeats & Follow-ups

- **Proactive check-ins (heartbeats):** Schedule autonomous reviews every **30m**, **1h**, **4h**, or **daily**, complete with local **Quiet Hours** (e.g. `22:00 – 08:00`), custom focus prompts, and **silent `[[NO_ACTION]]` suppression** so bots stay quiet when nothing needs attention.
- **Self-scheduled follow-ups:** Bots can schedule, inspect, and cancel their own one-off or recurring follow-up reminders (`schedule_followup`, `list_followups`, `cancel_followup`).
- **Scheduled & incoming webhook triggers:** Wake any bot at fixed times, on one-time dates, on recurring intervals, or via **incoming HTTP webhooks** with optional HMAC-SHA256 signature verification, JSON payload filters, and delivery deduplication.

---

## Integrations & Channels

| Integration                     | What it unlocks                                                                                           | Setup & Highlights                                                                                                                                      |
| ------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Composio**                    | Connect Gmail, Google Calendar, Slack, GitHub, Notion, Linear, Google Drive, Discord, and 100+ OAuth apps | Single shared server-level key (supports Consumer keys & auto Tool Router sessions), in-app OAuth connect/disconnect UI, and per-bot toolkit allowlists |
| **Custom HTTP MCP**             | Attach up to 12 external HTTP MCP servers per bot                                                         | 1-click presets for **Linear**, **GitHub**, **Notion**, **Sentry**, **Stripe**, and **Supabase**, plus live connection & tool tester                    |
| **Per-Bot Skills (`SKILL.md`)** | Install reusable playbooks individually per bot (up to 24/bot)                                            | Import from GitHub URLs, `skills.sh`, `owner/repo[/skill]` shorthand, raw `SKILL.md` URLs, local disk discovery, or custom authoring                    |
| **2-Way Telegram**              | Chat with any bot from your phone and receive wake alerts                                                 | Outbound HTTPS long-polling (no open ports needed), `@BotFather` link, and one-tap `/start` auto-pairing                                                |
| **Outbound Webhooks**           | Broadcast bot updates and wake alerts externally                                                          | Native **Slack**, **Discord**, and generic **JSON** payloads with auto-format detection and live test button                                            |
| **Google Meet**                 | Send a bot into live Google Meet calls for transcription & summaries                                      | Powered by **Recall.ai** or **Attendee**; supports manual join by URL/code, optional entry message, and **Linux desktop auto-detect**                   |

---

## Bot MCP Toolkit

Bots interact with their own memory, Docs, Rooms, Skills, sibling bots, and external MCP servers through two native toolkits exposed automatically inside bot home threads:

<details>
<summary><strong>View all <code>t3_bot</code> &amp; <code>t3_bot_mcp</code> actions</strong></summary>

#### `t3_bot`

| Category               | Actions                                                  | Description                                                                                                                                         |
| ---------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Identity & Memory**  | `get`, `list`, `update_notes`, `update_avatar`           | Inspect bot profile, list sibling bots, update persistent Notes memory, or change avatar (mascot ID, image file path, or data URL)                  |
| **Markdown Docs**      | `list_docs`, `read_doc`, `write_doc`, `delete_doc`       | Create, read, update, and delete long-form Markdown documents in the bot's own knowledge base                                                       |
| **Rooms & Bot-to-Bot** | `message_bot`, `list_rooms`, `read_room`, `post_room`    | DM sibling bots or collaborate in shared `#channels` with `@BotName` mentions                                                                       |
| **Orchestration**      | `create_bot`, `request_approval`                         | Spawn a new specialized bot with optional Room membership & initial task handoff, or request/inherit delegated approval from the Chief Orchestrator |
| **Skills**             | `list_skills`, `get_skill`                               | Discover and load full `SKILL.md` playbooks installed on the bot                                                                                    |
| **Self-Follow-ups**    | `schedule_followup`, `list_followups`, `cancel_followup` | Schedule delayed, one-time, fixed-time, or interval reminders for the bot itself                                                                    |

#### `t3_bot_mcp`

| Action       | Description                                                        |
| ------------ | ------------------------------------------------------------------ |
| `servers`    | List Composio and custom HTTP MCP servers enabled on the bot       |
| `list_tools` | Search or inspect available external tools and their input schemas |
| `call_tool`  | Execute any enabled external MCP tool directly from the bot's turn |

</details>

<details>
<summary><strong>View built-in Bot Templates &amp; Mascots</strong></summary>

- **Starter Templates:** `Blank`, `Inbox & Calendar` _(Gmail + Google Calendar)_, `PR & Release Guard` _(GitHub)_, `Daily Briefing`, `Webhook Ops` _(Slack + Linear)_.
- **12 Built-in Mascots:** `mouse`, `raccoon`, `grok`, `cat`, `owl`, `fox`, `octo`, `ghost`, `bear`, `frog`, `duck`, `alien` — plus custom uploaded `PNG` / `JPG` / `WebP` / `GIF` avatars.

</details>

---

## Quick Start & Local Deployment

### Install Desktop App + Background Server (Linux)

```bash
git clone https://github.com/pnll1991/p4-bot.git
cd p4-bot
bash fork/deploy.sh
```

`fork/deploy.sh` installs P4 Bot cleanly alongside (and without disturbing) any official T3 Code install:

- **Native Electron Desktop launcher** (`~/.local/bin/t3code-bots`) built from an isolated checkout at `~/.local/share/t3-bots/app`.
- **Standalone background systemd service** (`t3-bots.service`) listening on `http://localhost:3790` with isolated data in `~/.t3-bots` and a one-time browser pairing URL.
- **Weekly auto-update timer** (`t3-bots-update.timer`) that syncs with upstream and redeploys only if every check passes (disable anytime with `systemctl --user disable --now t3-bots-update.timer`).

### Enable Bots

1. Open **Settings → Labs → Bots** and toggle it on (or set `"botsEnabled": true` in `userdata/settings.json` on headless servers).
2. Click **`+`** in the **Bots** section of the sidebar (or open **Bots** from the command palette) to create your first bot.
3. Click the bot in the sidebar to open its home chat — it introduces itself and is ready to work.

### Run in Development Mode

```bash
vp i
vp run dev
```

See [docs/operations/00_development.md](./docs/operations/00_development.md) for prerequisites, isolated dev databases, and testing workflows.

---

## Syncing with Upstream T3 Code

P4 Bot is engineered to stay effortlessly up to date with `pingdotgg/t3code`:

- **Isolated bot database schema:** All bot tables live in [BotSchema.ts](./apps/server/src/bots/BotSchema.ts) with an independent `bot_schema_version` table — never colliding with upstream SQLite migrations or altering upstream tables.
- **Modular bot directories:** Bot code lives in dedicated folders (`apps/server/src/bots`, `apps/web/src/components/bots`, `apps/mobile/src/features/bots`, `packages/contracts/src/bot.ts`, `fork/`) with minimal hooks in upstream files.

```bash
bash fork/sync-upstream.sh
```

Rebases fork commits onto `upstream/main`, regenerates route trees, i18n overlays, and agent context budgets, and runs `vp run check:changed` automatically (keeping a rollback backup branch at `<branch>-before-sync`).

---

## Documentation

- [docs/user/bots.md](./docs/user/bots.md) — User guide for creating bots, Rooms, Docs, Chief Orchestrator, triggers, and integrations
- [fork/README.md](./fork/README.md) — Fork architecture, deployment script, rollback, and upstream sync rules
- [docs/operations/00_development.md](./docs/operations/00_development.md) — Local development setup and contributor runbooks
- [TRADEMARK.md](./TRADEMARK.md) — T3 Tools, Inc. trademark guidelines preserved from upstream

---

## License

MIT License for the source code — see [LICENSE](./LICENSE). Original copyright notices from T3 Tools, Inc. are preserved.
