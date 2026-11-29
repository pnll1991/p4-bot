// @effect-diagnostics-next-line nodeBuiltinImport:off -- Isolated HTTP fixture server for Streamable HTTP MCP tests.
import * as NodeHttp from "node:http";
import { afterEach, describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import {
  callRemoteMcpTool,
  clearComposioSessionCacheForTests,
  createComposioAppConnectLink,
  deleteComposioConnectedAccount,
  listComposioConnectedApps,
  listRemoteMcpTools,
  resolveMcpAuthHeader,
  supportsComposioAppManagement,
  validateBotMcpUrl,
} from "./BotMcpClient.ts";

describe("BotMcpClient", () => {
  const servers: Array<NodeHttp.Server> = [];

  afterEach(async () => {
    clearComposioSessionCacheForTests();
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

  it("resolves Composio Connect, direct Tool Router, and HTTP Bearer auth headers", () => {
    expect(
      resolveMcpAuthHeader({
        kind: "composio",
        url: "https://connect.composio.dev/mcp",
        authToken: "ck_test_123",
      }),
    ).toEqual(["x-consumer-api-key", "ck_test_123"]);
    expect(
      resolveMcpAuthHeader({
        kind: "composio",
        url: "https://connect.composio.dev/mcp",
        authHeaderName: "x-api-key",
        authToken: "ck_test_123",
      }),
    ).toEqual(["x-consumer-api-key", "ck_test_123"]);
    expect(
      resolveMcpAuthHeader({
        kind: "composio",
        url: "https://backend.composio.dev/tool_router/trs_1/mcp",
        authToken: "ak_project_123",
      }),
    ).toEqual(["x-api-key", "ak_project_123"]);
    expect(
      resolveMcpAuthHeader({
        kind: "composio",
        url: "https://connect.composio.dev/mcp",
        authToken: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig",
      }),
    ).toEqual(["Authorization", "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig"]);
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
        authToken: "ak_live_abc",
      };
      const tools = yield* listRemoteMcpTools(target);
      expect(tools).toHaveLength(1);
      expect(tools[0]?.name).toBe("SLACK_SEND_MESSAGE");
      expect(mock.receivedHeaders[0]?.["x-api-key"]).toBe("ak_live_abc");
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

  it.effect(
    "bootstraps a Composio Tool Router session for project API keys on connect.composio.dev",
    () =>
      Effect.gen(function* () {
        const mockMcp = yield* Effect.promise(() => startMockMcpServer("json"));
        const sessionRequests: Array<{
          readonly path: string | undefined;
          readonly apiKey: string | string[] | undefined;
          readonly body: Record<string, unknown>;
        }> = [];
        const mockBackend = NodeHttp.createServer((req, res) => {
          let body = "";
          req.on("data", (chunk) => {
            body += String(chunk);
          });
          req.on("end", () => {
            sessionRequests.push({
              path: req.url,
              apiKey: req.headers["x-api-key"],
              body: JSON.parse(body) as Record<string, unknown>,
            });
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                session_id: "trs_test_1",
                mcp: {
                  type: "http",
                  url: mockMcp.url,
                  headers: { "x-api-key": "ak_project_live" },
                },
              }),
            );
          });
        });
        servers.push(mockBackend);
        yield* Effect.promise(
          () => new Promise<void>((resolve) => mockBackend.listen(0, "127.0.0.1", () => resolve())),
        );
        const addr = mockBackend.address();
        if (!addr || typeof addr === "string") throw new Error("Expected TCP address");

        const target = {
          kind: "composio" as const,
          url: "https://connect.composio.dev/mcp",
          authHeaderName: "x-api-key",
          authToken: "ak_project_live",
          composioApiBaseUrl: `http://127.0.0.1:${addr.port}`,
        };
        const tools = yield* listRemoteMcpTools(target);
        expect(tools.map((t) => t.name)).toEqual(["SLACK_SEND_MESSAGE"]);
        expect(sessionRequests).toHaveLength(1);
        expect(sessionRequests[0]?.path).toBe("/api/v3/tool_router/session");
        expect(sessionRequests[0]?.apiKey).toBe("ak_project_live");
        expect(sessionRequests[0]?.body).toEqual({
          user_id: "default",
          manage_connections: { enabled: true },
        });
        expect(mockMcp.receivedHeaders[0]?.["x-api-key"]).toBe("ak_project_live");

        // Second call reuses the cached Tool Router session.
        yield* callRemoteMcpTool(target, { name: "SLACK_SEND_MESSAGE", arguments: { text: "yo" } });
        expect(sessionRequests).toHaveLength(1);
      }),
  );

  it.effect("returns a clear error when connect.composio.dev has no API key", () =>
    Effect.gen(function* () {
      const error = yield* listRemoteMcpTools({
        kind: "composio",
        url: "https://connect.composio.dev/mcp",
      }).pipe(Effect.flip);
      expect(error.message).toContain("Composio requires an API key");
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

  it("identifies which Composio keys support app management", () => {
    expect(supportsComposioAppManagement("ak_project_123")).toBe(true);
    expect(supportsComposioAppManagement("ck_consumer_123")).toBe(false);
    expect(supportsComposioAppManagement("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig")).toBe(false);
    expect(supportsComposioAppManagement("ak_project_123", "x-consumer-api-key")).toBe(false);
  });

  it.effect("lists connected Composio apps and creates OAuth connect links", () =>
    Effect.gen(function* () {
      const mockMcp = yield* Effect.promise(() => startMockMcpServer("json"));
      const requests: Array<{
        readonly method: string | undefined;
        readonly url: string | undefined;
        readonly body: string;
      }> = [];
      const mockBackend = NodeHttp.createServer((req, res) => {
        let body = "";
        req.on("data", (chunk) => {
          body += String(chunk);
        });
        req.on("end", () => {
          requests.push({ method: req.method, url: req.url, body });
          if (req.method === "GET" && req.url?.startsWith("/api/v3/connected_accounts")) {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                items: [
                  { id: "ca_old", status: "EXPIRED", toolkit: { slug: "gmail" } },
                  { id: "ca_gmail", status: "ACTIVE", toolkit: { slug: "gmail" } },
                  { id: "ca_slack", status: "INITIATED", toolkit: { slug: "slack" } },
                ],
              }),
            );
            return;
          }
          if (req.method === "POST" && req.url === "/api/v3/tool_router/session") {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                session_id: "trs_link_1",
                mcp: { type: "http", url: mockMcp.url },
              }),
            );
            return;
          }
          if (req.method === "POST" && req.url === "/api/v3/tool_router/session/trs_link_1/link") {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                connected_account_id: "ca_github",
                redirect_url:
                  "https://backend.composio.dev/api/v3/connected_accounts/auth?state=ok",
              }),
            );
            return;
          }
          res.writeHead(404);
          res.end();
        });
      });
      servers.push(mockBackend);
      yield* Effect.promise(
        () => new Promise<void>((resolve) => mockBackend.listen(0, "127.0.0.1", () => resolve())),
      );
      const addr = mockBackend.address();
      if (!addr || typeof addr === "string") throw new Error("Expected TCP address");
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      const listed = yield* listComposioConnectedApps({
        token: "ak_live_1",
        composioApiBaseUrl: baseUrl,
      });
      expect(listed.supported).toBe(true);
      expect(listed.apps).toEqual([
        { slug: "gmail", status: "ACTIVE", connectedAccountId: "ca_gmail", isActive: true },
        { slug: "slack", status: "INITIATED", connectedAccountId: "ca_slack", isActive: false },
      ]);

      const link = yield* createComposioAppConnectLink({
        token: "ak_live_1",
        toolkit: "GitHub",
        composioApiBaseUrl: baseUrl,
      });
      expect(link).toEqual({
        toolkit: "github",
        connectedAccountId: "ca_github",
        redirectUrl: "https://backend.composio.dev/api/v3/connected_accounts/auth?state=ok",
      });

      // Consumer key gracefully reports app management unsupported without calling backend.
      const consumerListed = yield* listComposioConnectedApps({
        token: "ck_consumer_1",
        composioApiBaseUrl: baseUrl,
      });
      expect(consumerListed).toEqual({ supported: false, apps: [] });
    }),
  );

  it.effect("disconnects a Composio connected account via DELETE", () =>
    Effect.gen(function* () {
      const deletedIds: Array<string> = [];
      const baseUrl = yield* Effect.promise(
        () =>
          new Promise<string>((resolve) => {
            const server = NodeHttp.createServer((req, res) => {
              expect(req.headers["x-api-key"]).toBe("ak_project_1");
              if (req.method === "DELETE" && req.url?.startsWith("/api/v3/connected_accounts/")) {
                const id = decodeURIComponent(req.url.slice("/api/v3/connected_accounts/".length));
                deletedIds.push(id);
                res.writeHead(200, { "Content-Type": "application/json" });
                res.end(JSON.stringify({ deleted: true }));
                return;
              }
              res.writeHead(404);
              res.end();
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

      const result = yield* deleteComposioConnectedAccount({
        token: "ak_project_1",
        connectedAccountId: "ca_gmail_1",
        composioApiBaseUrl: baseUrl,
      });
      expect(result).toEqual({ connectedAccountId: "ca_gmail_1" });
      expect(deletedIds).toEqual(["ca_gmail_1"]);
    }),
  );
});
