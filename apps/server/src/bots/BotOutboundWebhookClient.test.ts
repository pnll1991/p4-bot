// @effect-diagnostics-next-line nodeBuiltinImport:off -- Local HTTP fixture server for outbound webhook tests.
import * as NodeHttp from "node:http";
import { afterEach, describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import {
  extractWebhookHostLabel,
  formatOutboundWebhookPayload,
  resolveOutboundWebhookFormat,
  sendBotOutboundWebhook,
  validateOutboundWebhookUrl,
} from "./BotOutboundWebhookClient.ts";

describe("BotOutboundWebhookClient", () => {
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

  const startServer = (
    handler: (req: NodeHttp.IncomingMessage, body: string, res: NodeHttp.ServerResponse) => void,
  ) =>
    Effect.promise(
      () =>
        new Promise<string>((resolve) => {
          const server = NodeHttp.createServer((req, res) => {
            const chunks: Array<Buffer> = [];
            req.on("data", (chunk: Buffer) => chunks.push(chunk));
            req.on("end", () => {
              handler(req, Buffer.concat(chunks).toString("utf8"), res);
            });
          });
          servers.push(server);
          server.listen(0, "127.0.0.1", () => {
            const addr = server.address();
            if (addr && typeof addr === "object") {
              resolve(`http://127.0.0.1:${addr.port}`);
            }
          });
        }),
    );

  it("auto-detects Slack, Discord, and generic JSON formats without leaking path secrets", () => {
    expect(
      resolveOutboundWebhookFormat("https://hooks.slack.com/services/T1/B2/secret-token", "auto"),
    ).toBe("slack");
    expect(
      resolveOutboundWebhookFormat("https://discord.com/api/webhooks/12345/secret-token", "auto"),
    ).toBe("discord");
    expect(resolveOutboundWebhookFormat("https://n8n.example.com/webhook/abc", "auto")).toBe(
      "json",
    );
    expect(
      resolveOutboundWebhookFormat("https://hooks.slack.com/services/T1/B2/secret", "json"),
    ).toBe("json");
    expect(extractWebhookHostLabel("https://hooks.slack.com/services/T1/B2/secret")).toBe(
      "hooks.slack.com",
    );
  });

  it("formats Slack, Discord (with 2000-char limit), and generic JSON payloads", () => {
    const baseEvent = {
      event: "bot.reply" as const,
      botId: "bot:1",
      botName: "Release Guard",
      threadId: "thread:1",
      runId: "run:1",
      status: "completed" as const,
      text: "All 42 checks passed.",
      timestamp: "2026-11-29T12:00:00.000Z",
    };

    expect(formatOutboundWebhookPayload("slack", baseEvent)).toEqual({
      text: "*Release Guard*\nAll 42 checks passed.",
    });
    expect(formatOutboundWebhookPayload("discord", baseEvent)).toEqual({
      content: "**Release Guard**\nAll 42 checks passed.",
    });
    expect(formatOutboundWebhookPayload("json", baseEvent)).toEqual(baseEvent);

    const longDiscord = formatOutboundWebhookPayload("discord", {
      ...baseEvent,
      text: "x".repeat(3_000),
    });
    expect(typeof longDiscord.content).toBe("string");
    expect((longDiscord.content as string).length).toBeLessThanOrEqual(1_950);
    expect((longDiscord.content as string).endsWith("…")).toBe(true);
  });

  it.effect("delivers POST JSON payloads and surfaces non-2xx errors", () =>
    Effect.gen(function* () {
      const received: Array<{ path: string; body: unknown }> = [];
      const baseUrl = yield* startServer((req, body, res) => {
        if (req.url === "/fail") {
          res.writeHead(403, { "Content-Type": "text/plain" });
          res.end("forbidden token");
          return;
        }
        received.push({ path: req.url ?? "/", body: JSON.parse(body) });
        res.writeHead(204);
        res.end();
      });

      const ok = yield* sendBotOutboundWebhook({
        url: `${baseUrl}/notify`,
        format: "slack",
        allowPrivateHosts: true,
        event: {
          event: "bot.test",
          botId: "bot:1",
          botName: "Briefing",
          status: "test",
          text: "Hello from test.",
          timestamp: "2026-11-29T12:00:00.000Z",
        },
      });
      expect(ok).toEqual({ formatUsed: "slack", statusCode: 204 });
      expect(received).toEqual([
        {
          path: "/notify",
          body: { text: "*Briefing*\nHello from test." },
        },
      ]);

      const failed = yield* sendBotOutboundWebhook({
        url: `${baseUrl}/fail`,
        format: "auto",
        allowPrivateHosts: true,
        event: {
          event: "bot.test",
          botId: "bot:1",
          botName: "Briefing",
          status: "test",
          text: "Hello",
          timestamp: "2026-11-29T12:00:00.000Z",
        },
      }).pipe(Effect.result);
      expect(failed._tag).toBe("Failure");
      if (failed._tag === "Failure") {
        expect(failed.failure.message).toContain("HTTP 403");
        expect(failed.failure.message).toContain("forbidden token");
      }

      for (const blockedUrl of [
        `${baseUrl}/notify`,
        "http://localhost:3000/hook",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.5/hook",
        "http://172.16.0.1/hook",
        "http://192.168.1.10/hook",
        "http://[::1]:8080/hook",
      ]) {
        expect(() => validateOutboundWebhookUrl(blockedUrl)).toThrow(
          /loopback|private|link-local/i,
        );
        const ssrfBlocked = yield* sendBotOutboundWebhook({
          url: blockedUrl,
          format: "json",
          event: {
            event: "bot.test",
            botId: "bot:1",
            botName: "Briefing",
            status: "test",
            text: "Blocked",
            timestamp: "2026-11-29T12:00:00.000Z",
          },
        }).pipe(Effect.result);
        expect(ssrfBlocked._tag).toBe("Failure");
      }
    }),
  );
});
