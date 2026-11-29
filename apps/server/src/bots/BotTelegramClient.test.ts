// @effect-diagnostics-next-line nodeBuiltinImport:off -- Isolated HTTP fixture server for Telegram Bot API tests.
import * as NodeHttp from "node:http";
import { afterEach, describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import {
  splitTelegramText,
  telegramGetMe,
  telegramGetUpdates,
  telegramSendMessage,
} from "./BotTelegramClient.ts";

describe("BotTelegramClient", () => {
  const servers: Array<NodeHttp.Server> = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map(
        (server) =>
          new Promise<void>((resolve) => {
            server.close(() => resolve());
          }),
      ),
    );
  });

  const startMockTelegram = async () => {
    const calls: Array<{
      readonly path: string | undefined;
      readonly body: Record<string, unknown>;
    }> = [];
    const server = NodeHttp.createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => {
        body += String(chunk);
      });
      req.on("end", () => {
        const parsed = body ? (JSON.parse(body) as Record<string, unknown>) : {};
        calls.push({ path: req.url, body: parsed });
        if (req.url?.endsWith("/getMe")) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              ok: true,
              result: { id: 42, username: "mouse_t3_bot", first_name: "MouseBot" },
            }),
          );
          return;
        }
        if (req.url?.endsWith("/getUpdates")) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              ok: true,
              result: [
                {
                  update_id: 100,
                  message: {
                    chat: { id: 987654, type: "private" },
                    from: { username: "paolozky", first_name: "Paolo" },
                    text: "/start",
                  },
                },
                {
                  update_id: 101,
                  message: {
                    chat: { id: 987654, type: "private" },
                    from: { first_name: "Paolo" },
                    text: "Check my inbox",
                  },
                },
              ],
            }),
          );
          return;
        }
        if (req.url?.endsWith("/sendMessage")) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true, result: { message_id: 1 } }));
          return;
        }
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error_code: 404, description: "Not Found" }));
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected TCP address");
    return { baseUrl: `http://127.0.0.1:${address.port}`, calls };
  };

  it("splits long Telegram messages cleanly along paragraph/line boundaries", () => {
    const long = `${"a".repeat(2500)}\n\n${"b".repeat(2500)}`;
    const chunks = splitTelegramText(long, 4000);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toBe("a".repeat(2500));
    expect(chunks[1]).toBe("b".repeat(2500));
  });

  it.effect("verifies token with getMe, polls updates, and sends chunked messages", () =>
    Effect.gen(function* () {
      const mock = yield* Effect.promise(() => startMockTelegram());
      const me = yield* telegramGetMe("123:ABC", mock.baseUrl);
      expect(me).toEqual({ id: 42, username: "mouse_t3_bot", firstName: "MouseBot" });

      const updates = yield* telegramGetUpdates({
        token: "123:ABC",
        offset: 0,
        timeoutSeconds: 1,
        apiBaseUrl: mock.baseUrl,
      });
      expect(updates).toEqual([
        {
          updateId: 100,
          chatId: "987654",
          chatType: "private",
          senderLabel: "@paolozky",
          text: "/start",
        },
        {
          updateId: 101,
          chatId: "987654",
          chatType: "private",
          senderLabel: "Paolo",
          text: "Check my inbox",
        },
      ]);

      yield* telegramSendMessage({
        token: "123:ABC",
        chatId: "987654",
        text: "All caught up.",
        apiBaseUrl: mock.baseUrl,
      });
      const sent = mock.calls.find((call) => call.path?.endsWith("/sendMessage"));
      expect(sent?.body).toEqual({
        chat_id: "987654",
        text: "All caught up.",
        disable_web_page_preview: true,
      });
    }),
  );
});
