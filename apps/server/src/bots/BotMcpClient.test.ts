import * as NodeHttp from "node:http";
import { afterEach, describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import {
  callRemoteMcpTool,
  listRemoteMcpTools,
  resolveMcpAuthHeader,
  validateBotMcpUrl,
} from "./BotMcpClient.ts";

describe("BotMcpClient", () => {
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

  const startMockMcpServer = async (mode: "json" | "sse") => {
    const receivedHeaders: Array<NodeHttp.IncomingHttpHeaders> = [];
    const server = NodeHttp.createServer((req, res) => {
      receivedHeaders.push(req.headers);
      let body = "";
      req.on("data", (chunk) => {
        body += String(chunk);
      });
      req.on("end", () => {
        const payload = JSON.parse(body) as {
          id?: number;
          method: string;
          params?: { name?: string; arguments?: Record<string, unknown> };
        };
        if (payload.id === undefined) {
          res.writeHead(202);
          res.end();
          return;
        }
        let result: Record<string, unknown> = {};
        if (payload.method === "initialize") {
          result = {
            protocolVersion: "2025-03-26",
            capabilities: { tools: {} },
            serverInfo: { name: "mock-composio", version: "1.0.0" },
          };
        } else if (payload.method === "tools/list") {
          result = {
            tools: [
              {
                name: "SLACK_SEND_MESSAGE",
                description: "Send a message to Slack.",
                inputSchema: { type: "object", properties: { text: { type: "string" } } },
              },
            ],
          };
        } else if (payload.method === "tools/call") {
          result = {
            content: [
              {
                type: "text",
                text: `called ${payload.params?.name} with ${JSON.stringify(payload.params?.arguments)}`,
              },
            ],
          };
        }
        const rpc = JSON.stringify({ jsonrpc: "2.0", id: payload.id, result });
        if (mode === "sse") {
          res.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Mcp-Session-Id": "sess-123",
          });
          res.end(`event: message\ndata: ${rpc}\n\n`);
        } else {
          res.writeHead(200, {
            "Content-Type": "application/json",
            "Mcp-Session-Id": "sess-123",
          });
          res.end(rpc);
        }
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected TCP address");
    return { url: `http://127.0.0.1:${address.port}/mcp`, receivedHeaders };
  };

  it("resolves Composio x-api-key and HTTP Bearer defaults", () => {
    expect(
      resolveMcpAuthHeader({
        kind: "composio",
        url: "https://connect.composio.dev/mcp",
        authToken: "ck_test_123",
      }),
    ).toEqual(["x-api-key", "ck_test_123"]);
    expect(
      resolveMcpAuthHeader({
        kind: "http",
        url: "https://mcp.example.com/mcp",
        authToken: "secret-token",
      }),
    ).toEqual(["Authorization", "Bearer secret-token"]);
    expect(
      resolveMcpAuthHeader({
        kind: "http",
        url: "https://mcp.example.com/mcp",
        authToken: "Bearer already-prefixed",
      }),
    ).toEqual(["Authorization", "Bearer already-prefixed"]);
  });

  it("rejects non-http URLs", () => {
    expect(() => validateBotMcpUrl("file:///etc/passwd")).toThrow();
    expect(() => validateBotMcpUrl("not a url")).toThrow();
  });

  it.effect("lists and calls tools over JSON Streamable HTTP with x-api-key", () =>
    Effect.gen(function* () {
      const mock = yield* Effect.promise(() => startMockMcpServer("json"));
      const target = {
        kind: "composio" as const,
        url: mock.url,
        authToken: "ck_live_abc",
      };
      const tools = yield* listRemoteMcpTools(target);
      expect(tools).toHaveLength(1);
      expect(tools[0]?.name).toBe("SLACK_SEND_MESSAGE");
      expect(mock.receivedHeaders[0]?.["x-api-key"]).toBe("ck_live_abc");
      expect(mock.receivedHeaders.at(-1)?.["mcp-session-id"]).toBe("sess-123");

      const called = yield* callRemoteMcpTool(target, {
        name: "SLACK_SEND_MESSAGE",
        arguments: { text: "hi" },
      });
      expect(called.isError).toBe(false);
      expect(called.text).toContain("SLACK_SEND_MESSAGE");
      expect(called.text).toContain('"text":"hi"');
    }),
  );

  it.effect("parses SSE Streamable HTTP responses", () =>
    Effect.gen(function* () {
      const mock = yield* Effect.promise(() => startMockMcpServer("sse"));
      const tools = yield* listRemoteMcpTools({ kind: "http", url: mock.url, authToken: "tok" });
      expect(tools.map((t) => t.name)).toEqual(["SLACK_SEND_MESSAGE"]);
      expect(mock.receivedHeaders[0]?.authorization).toBe("Bearer tok");
    }),
  );
});
