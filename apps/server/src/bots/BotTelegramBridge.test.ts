import { assert, describe, it } from "@effect/vitest";

import {
  isSilentNoActionReply,
  isWithinQuietHours,
  splitTelegramReplyBubbles,
} from "./BotTelegramBridge.ts";

describe("BotTelegramBridge proactive and bubble helpers", () => {
  it("evaluates quiet hours for daytime, overnight wrap-around, and disabled ranges", () => {
    assert.isFalse(isWithinQuietHours(23, null, null));
    assert.isFalse(isWithinQuietHours(23, 22, 22));

    // Overnight 22:00 -> 08:00
    assert.isFalse(isWithinQuietHours(21, 22, 8));
    assert.isTrue(isWithinQuietHours(22, 22, 8));
    assert.isTrue(isWithinQuietHours(0, 22, 8));
    assert.isTrue(isWithinQuietHours(7, 22, 8));
    assert.isFalse(isWithinQuietHours(8, 22, 8));

    // Daytime 13:00 -> 15:00
    assert.isFalse(isWithinQuietHours(12, 13, 15));
    assert.isTrue(isWithinQuietHours(13, 13, 15));
    assert.isTrue(isWithinQuietHours(14, 13, 15));
    assert.isFalse(isWithinQuietHours(15, 13, 15));
  });

  it("detects silent [[NO_ACTION]] replies", () => {
    assert.isTrue(isSilentNoActionReply("[[NO_ACTION]]"));
    assert.isTrue(isSilentNoActionReply("  [[NO_ACTION]]\n"));
    assert.isFalse(isSilentNoActionReply("Meeting starts in 10 minutes."));
  });

  it("splits short conversational replies into 2-4 bubbles while preserving code and lists", () => {
    assert.deepEqual(
      splitTelegramReplyBubbles("Hola! Ya revisé tus mails.\n\n---\n\nTenés 1 urgente de DDS."),
      ["Hola! Ya revisé tus mails.", "Tenés 1 urgente de DDS."],
    );

    assert.deepEqual(
      splitTelegramReplyBubbles("Pendientes:\n\n- Factura AWS\n- Diseño 15:00\n\n¿Agendo ambos?"),
      ["Pendientes:\n\n- Factura AWS\n- Diseño 15:00", "¿Agendo ambos?"],
    );

    const withCode = "Probá esto:\n\n```bash\necho ok\n```";
    assert.deepEqual(splitTelegramReplyBubbles(withCode), [withCode]);

    const tooMany = "Uno.\n\nDos.\n\nTres.\n\nCuatro.\n\nCinco.";
    assert.deepEqual(splitTelegramReplyBubbles(tooMany), [tooMany]);
  });
});
