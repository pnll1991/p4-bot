import type { Bot } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  botDraftHasChanges,
  botDraftProblem,
  botStatusLine,
  botTriggers,
  botUpsertInput,
  createBotDraft,
  editBotDraft,
  isUnownedScheduledTask,
} from "./botDraft";

const model = { instanceId: "codex", model: "gpt-5" } as never;
const bot = {
  id: "bot-1",
  name: "Triage",
  persona: "Triage issues",
  notes: "memory",
  threadId: null,
  modelSelection: model,
  runtimeMode: "approval-required",
  interactionMode: "plan",
  enabled: true,
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
  lastWokeAt: null,
} as unknown as Bot;

describe("bot draft", () => {
  it("needs a name and model", () => {
    const draft = createBotDraft(null);
    expect(botDraftProblem(draft)).toBe("name");
    expect(botDraftProblem({ ...draft, name: "  " })).toBe("name");
    expect(botDraftProblem({ ...draft, name: "A" })).toBe("model");
    expect(botDraftProblem({ ...draft, name: "A", modelSelection: model })).toBeNull();
    expect(botDraftProblem({ ...editBotDraft(bot), persona: "x".repeat(4001) })).toBe("tooLong");
  });

  it("omits notes only on edits that kept them", () => {
    const created = botUpsertInput({
      ...createBotDraft(model),
      name: " A ",
    });
    expect(created).toMatchObject({ name: "A", notes: "" });
    expect(created).not.toHaveProperty("id");

    const kept = botUpsertInput(editBotDraft(bot));
    expect(kept).toMatchObject({ id: "bot-1", runtimeMode: "approval-required" });
    expect(kept).not.toHaveProperty("notes");
    expect(botUpsertInput({ ...editBotDraft(bot), notes: "new" })?.notes).toBe("new");
  });

  it("detects changes", () => {
    const initial = editBotDraft(bot);
    expect(botDraftHasChanges(initial, editBotDraft(bot))).toBe(false);
    expect(botDraftHasChanges(initial, { ...initial, enabled: false })).toBe(true);
  });
});

describe("botStatusLine", () => {
  const now = Date.parse("2026-11-02T00:00:00.000Z");
  it("prefers paused, then last wake, then never", () => {
    expect(botStatusLine({ enabled: false, lastWokeAt: null }, now)).toBe("Paused");
    expect(botStatusLine({ enabled: true, lastWokeAt: null }, now)).toBe("Never woken");
    expect(botStatusLine({ enabled: true, lastWokeAt: "2026-11-01T22:00:00.000Z" }, now)).toBe(
      "Woke 2h ago",
    );
  });
});

describe("bot triggers", () => {
  it("separates bot-owned tasks", () => {
    const tasks = [{ botId: undefined }, { botId: "bot-1" as never }, { botId: "bot-2" as never }];
    expect(tasks.filter(isUnownedScheduledTask)).toHaveLength(1);
    expect(botTriggers(tasks, "bot-1" as never)).toHaveLength(1);
  });
});
