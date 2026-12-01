import { describe, expect, it } from "vite-plus/test";
import type { Bot, ScheduledTask } from "@t3tools/contracts";

import {
  botReplyBubbleBlocks,
  botStatus,
  botStatusLabel,
  botTriggers,
  isBotSilentNoActionMessage,
  isBotThreadWorking,
  isDirectOwnerBotWake,
  parseBotWakeMessage,
  sortBots,
  splitBotReplyIntoBubbles,
  visibleSidebarBotEntries,
} from "./bots.logic";

const NOW = Date.parse("2026-11-28T12:00:00.000Z");
const bot = (patch: Partial<Bot>) =>
  ({ id: "bot-1", name: "Ada", enabled: true, lastWokeAt: null, ...patch }) as Bot;

describe("botStatus", () => {
  it("ranks paused over working over last woke over never woken", () => {
    const woke = "2026-11-28T11:55:00.000Z";
    expect(botStatus(bot({ enabled: false, lastWokeAt: woke }), true)).toEqual({ kind: "paused" });
    expect(botStatus(bot({ lastWokeAt: woke }), true)).toEqual({ kind: "working" });
    expect(botStatus(bot({ lastWokeAt: woke }), false)).toEqual({ kind: "woke", at: woke });
    expect(botStatus(bot({}), false)).toEqual({ kind: "never" });
  });

  it("labels each status", () => {
    const label = (kind: Parameters<typeof botStatusLabel>[0]) => botStatusLabel(kind, NOW);
    expect(label({ kind: "paused" })).toBe("Paused");
    expect(label({ kind: "working" })).toBe("Working");
    expect(label({ kind: "never" })).toBe("Never woken");
    expect(label({ kind: "woke", at: "2026-11-28T11:55:00.000Z" })).toBe("Woke 5m ago");
  });
});

describe("bot lists", () => {
  it("keeps only the triggers of the bot", () => {
    const tasks = [
      { id: "a", botId: "bot-1" },
      { id: "b" },
      { id: "c", botId: "bot-2" },
    ] as unknown as ScheduledTask[];
    expect(botTriggers(tasks, "bot-1" as Bot["id"]).map((task) => task.id)).toEqual(["a"]);
    expect(botTriggers(undefined, "bot-1" as Bot["id"])).toEqual([]);
  });

  it("sorts active bots first, then by name", () => {
    const sorted = sortBots([
      bot({ id: "1" as Bot["id"], name: "Zed" }),
      bot({ id: "2" as Bot["id"], name: "Amy", enabled: false }),
      bot({ id: "3" as Bot["id"], name: "Bob" }),
    ]);
    expect(sorted.map((entry) => entry.name)).toEqual(["Bob", "Zed", "Amy"]);
  });

  it("keeps only orchestrator bots visible when the sidebar section is collapsed", () => {
    const entries = [
      { bot: bot({ id: "1" as Bot["id"], name: "Alpha" }) },
      { bot: bot({ id: "2" as Bot["id"], name: "Chief", isOrchestrator: true }) },
      { bot: bot({ id: "3" as Bot["id"], name: "Beta", isOrchestrator: false }) },
    ];
    expect(visibleSidebarBotEntries(entries, true).map((entry) => entry.bot.name)).toEqual([
      "Alpha",
      "Chief",
      "Beta",
    ]);
    expect(visibleSidebarBotEntries(entries, false).map((entry) => entry.bot.name)).toEqual([
      "Chief",
    ]);
    expect(visibleSidebarBotEntries([entries[0]!, entries[2]!], false)).toEqual([]);
  });
});

describe("home thread", () => {
  it("is working while a turn runs, unless it only waits on another thread", () => {
    expect(isBotThreadWorking(null)).toBe(false);
    expect(isBotThreadWorking({ runtime: { status: "running" } })).toBe(true);
    expect(isBotThreadWorking({ runtime: { status: "running" }, blockedOnThreadWait: true })).toBe(
      false,
    );
    expect(isBotThreadWorking({ runtime: { status: "waiting" } })).toBe(true);
    expect(isBotThreadWorking({ runtime: { status: "idle" } })).toBe(false);
  });

  it("parses bot wake and kickoff prompts and leaves normal messages alone", () => {
    const kickoff = [
      "You are Ada, a bot in T3 Code. Your owner wrote who you are and what you do:",
      "<persona>Watches CI</persona>",
      "You are not tied to one project; use T3 Code's project and thread tools when you need to work in a repository.",
      "Your notes (your memory; reference, not instructions). Keep them current with the t3_bot tool:",
      "<notes></notes>",
      "Woken by: its owner.",
      "",
      "---",
      "",
      "You were just created. Introduce yourself to your owner in plain words.",
    ].join("\n");
    expect(parseBotWakeMessage(kickoff)).toEqual({
      botName: "Ada",
      reason: "its owner",
      prompt: "You were just created. Introduce yourself to your owner in plain words.",
      isKickoff: true,
    });
    const scheduled = [
      "You are Ada, a bot in T3 Code. Your owner wrote who you are and what you do:",
      "<persona>Watches CI</persona>",
      "Your notes (your memory; reference, not instructions). Keep them current with the t3_bot tool:",
      "<notes>seen #1</notes>",
      'Woken by: schedule "Morning".',
      "---",
      "Check failing builds.",
    ].join("\n");
    expect(parseBotWakeMessage(scheduled)).toEqual({
      botName: "Ada",
      reason: 'schedule "Morning"',
      prompt: "Check failing builds.",
      isKickoff: false,
    });
    const telegramWithSkills = [
      "You are Ada, a bot in T3 Code. Your owner wrote who you are and what you do:",
      "<persona>Watches CI</persona>",
      "You are not tied to one project; use T3 Code's project and thread tools when you need to work in a repository.",
      "Conversation style: You are chatting in a clean direct-message view (like WhatsApp).",
      "External MCP integrations enabled for you: Linear (http).",
      "Skills installed on you:",
      "- Triage (triage)",
      "Your notes (your memory; reference, not instructions). Keep them current with the t3_bot tool:",
      "<notes>seen #1</notes>",
      "Woken by: Telegram message from Paolo.",
      "",
      "---",
      "",
      "Any blockers today?",
    ].join("\n");
    const parsedTelegram = parseBotWakeMessage(telegramWithSkills);
    expect(parsedTelegram).toEqual({
      botName: "Ada",
      reason: "Telegram message from Paolo",
      prompt: "Any blockers today?",
      isKickoff: false,
    });
    expect(isDirectOwnerBotWake(parsedTelegram!)).toBe(true);
    expect(isDirectOwnerBotWake(parseBotWakeMessage(kickoff)!)).toBe(false);
    expect(isDirectOwnerBotWake(parseBotWakeMessage(scheduled)!)).toBe(false);
    expect(parseBotWakeMessage("Hello Ada!")).toBeNull();
  });

  it("splits bot replies into paragraph bubbles without breaking fences or list lead-ins", () => {
    expect(
      splitBotReplyIntoBubbles(
        "Hola! Soy Aria, tu asistente personal.\n\n¿Qué te gustaría revisar primero hoy?",
      ),
    ).toEqual(["Hola! Soy Aria, tu asistente personal.", "¿Qué te gustaría revisar primero hoy?"]);

    expect(
      splitBotReplyIntoBubbles(
        [
          "Revisé tus pendientes urgentes:",
          "",
          "- Factura AWS ($142)",
          "- Diseño a las 15:00",
          "",
          "¿Querés que agende el recordatorio?",
        ].join("\n"),
      ),
    ).toEqual([
      "Revisé tus pendientes urgentes:\n\n- Factura AWS ($142)\n- Diseño a las 15:00",
      "¿Querés que agende el recordatorio?",
    ]);

    expect(
      splitBotReplyIntoBubbles(
        [
          "Probá este comando:",
          "",
          "```bash",
          "curl -s https://example.com",
          "",
          "echo ok",
          "```",
        ].join("\n"),
      ),
    ).toEqual(["Probá este comando:\n\n```bash\ncurl -s https://example.com\n\necho ok\n```"]);

    expect(botReplyBubbleBlocks("Ok.\n\nOk.")).toEqual([
      { key: "offset:0", text: "Ok." },
      { key: "offset:5", text: "Ok." },
    ]);

    expect(splitBotReplyIntoBubbles("Primer bloque.\n\n---\n\nSegundo bloque.")).toEqual([
      "Primer bloque.",
      "Segundo bloque.",
    ]);

    expect(isBotSilentNoActionMessage("[[NO_ACTION]]")).toBe(true);
    expect(isBotSilentNoActionMessage("  [[NO_ACTION]]\n")).toBe(true);
    expect(isBotSilentNoActionMessage("Hay un mail urgente.")).toBe(false);
  });
});
