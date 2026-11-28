import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { BOT_NAME_MAX_LENGTH, BOT_NOTES_MAX_LENGTH, BotUpsertInput } from "./bot.ts";

const decodeUpsert = Schema.decodeUnknownSync(BotUpsertInput);

const input = {
  name: "Ada",
  persona: "Watches builds.",
  modelSelection: { instanceId: "codex", model: "gpt-5" },
  runtimeMode: "full-access",
  interactionMode: "default",
  enabled: true,
};

describe("BotUpsertInput", () => {
  it("leaves notes out when a save does not carry them", () => {
    expect(decodeUpsert(input)).not.toHaveProperty("notes");
  });

  it("bounds the name and the notes", () => {
    expect(() => decodeUpsert({ ...input, name: "x".repeat(BOT_NAME_MAX_LENGTH + 1) })).toThrow();
    expect(() => decodeUpsert({ ...input, name: "   " })).toThrow();
    expect(() => decodeUpsert({ ...input, notes: "x".repeat(BOT_NOTES_MAX_LENGTH + 1) })).toThrow();
    expect(decodeUpsert({ ...input, notes: "x".repeat(BOT_NOTES_MAX_LENGTH) })).toBeDefined();
    expect(decodeUpsert({ ...input, avatar: "raccoon" }).avatar).toBe("raccoon");
    expect(() => decodeUpsert({ ...input, avatar: "unknown-mascot" })).toThrow();
  });
});
