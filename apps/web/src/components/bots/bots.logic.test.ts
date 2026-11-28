import { describe, expect, it } from "vite-plus/test";
import type { Bot, ScheduledTask } from "@t3tools/contracts";

import {
  botInitial,
  botStatus,
  botStatusLabel,
  botTriggers,
  isBotThreadWorking,
  parseBotWakeMessage,
  sortBots,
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

  it("sorts active bots first, then by name, and takes a safe initial", () => {
    const sorted = sortBots([
      bot({ id: "1" as Bot["id"], name: "Zed" }),
      bot({ id: "2" as Bot["id"], name: "Amy", enabled: false }),
      bot({ id: "3" as Bot["id"], name: "Bob" }),
    ]);
    expect(sorted.map((entry) => entry.name)).toEqual(["Bob", "Zed", "Amy"]);
    expect(botInitial("  élan")).toBe("É");
    expect(botInitial("   ")).toBe("?");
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
    expect(parseBotWakeMessage("Hello Ada!")).toBeNull();
  });
});
