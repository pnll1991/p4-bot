// @effect-diagnostics-next-line nodeBuiltinImport:off -- Synchronous SHA-256 digest for session cache keys.
import * as NodeCrypto from "node:crypto";
import type { BotMcpServerKind } from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const MCP_PROTOCOL_VERSION = "2025-03-26";
export const COMPOSIO_DEFAULT_MCP_URL = "https://connect.composio.dev/mcp";
const COMPOSIO_API_BASE_URL = "https://backend.composio.dev";
const COMPOSIO_SESSION_TTL_MS = 30 * 60_000;
const LIST_TIMEOUT_MS = 15_000;
const CALL_TIMEOUT_MS = 45_000;
const MAX_LIST_PAGES = 4;
const MAX_LIST_TOOLS = 200;
const MAX_TOOL_OUTPUT_CHARS = 32_000;

export interface RemoteMcpTarget {
  readonly kind: BotMcpServerKind;
  readonly url: string;
  readonly authHeaderName?: string | null;
  readonly authToken?: string | null;
  readonly toolkits?: ReadonlyArray<string> | undefined;
  readonly composioApiBaseUrl?: string;
}

export interface ComposioConnectedApp {
  readonly slug: string;
  readonly status: string;
  readonly connectedAccountId?: string;
  readonly isActive: boolean;
}

export interface ComposioAppConnectLink {
  readonly toolkit: string;
  readonly connectedAccountId?: string;
  readonly redirectUrl: string;
}

export interface RemoteMcpTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: unknown;
}

export interface RemoteMcpCallResult {
  readonly isError: boolean;
  readonly text: string;
  readonly structuredContent?: unknown;
}

export class BotMcpClientError extends Schema.TaggedError<BotMcpClientError>()(
  "BotMcpClientError",
  {
    message: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {}

const isBotMcpClientError = Schema.is(BotMcpClientError);

export function validateBotMcpUrl(raw: string): URL {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BotMcpClientError({ message: "MCP URL must be a valid http(s) URL." });
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new BotMcpClientError({ message: "MCP URL must use http:// or https://." });
  }
  return parsed;
}

function isComposioConnectUrl(url: URL): boolean {
  return url.hostname.toLowerCase() === "connect.composio.dev";
}

function isComposioConsumerKey(token: string): boolean {
  return token.startsWith("ck_");
}

function isBearerOrJwtToken(token: string): boolean {
  return (
    /^Bearer\s+\S/i.test(token) || /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)
  );
}

function needsComposioToolRouterBootstrap(target: RemoteMcpTarget, parsedUrl: URL): boolean {
  if (target.kind !== "composio" || !isComposioConnectUrl(parsedUrl)) return false;
  const token = target.authToken?.trim();
  if (!token) return false;
  const explicitHeader = target.authHeaderName?.trim().toLowerCase() ?? "";
  if (explicitHeader === "x-consumer-api-key" || explicitHeader === "authorization") return false;
  if (isComposioConsumerKey(token) || isBearerOrJwtToken(token)) return false;
  return true;
}

export function resolveMcpAuthHeader(target: RemoteMcpTarget): readonly [string, string] | null {
  const token = target.authToken?.trim();
  if (!token) return null;
  const explicitHeader = target.authHeaderName?.trim() || "";
  let onConnect = false;
  try {
    onConnect = isComposioConnectUrl(new URL(target.url.trim()));
  } catch {
    onConnect = false;
  }

  let headerName: string;
  if (onConnect) {
    if (explicitHeader.toLowerCase() === "authorization" || isBearerOrJwtToken(token)) {
      headerName = "Authorization";
    } else if (
      isComposioConsumerKey(token) ||
      explicitHeader.toLowerCase() === "x-consumer-api-key" ||
      !explicitHeader ||
      explicitHeader.toLowerCase() === "x-api-key"
    ) {
      headerName = "x-consumer-api-key";
    } else {
      headerName = explicitHeader;
    }
  } else {
    headerName =
      explicitHeader ||
      (target.kind === "composio"
        ? isComposioConsumerKey(token)
          ? "x-consumer-api-key"
          : "x-api-key"
        : "Authorization");
  }

  if (
    headerName.toLowerCase() === "authorization" &&
    !/^[A-Za-z][A-Za-z0-9+.-]*\s+\S/.test(token)
  ) {
    return [headerName, `Bearer ${token}`];
  }
  return [headerName, token];
}

export function supportsComposioAppManagement(
  token: string | null | undefined,
  authHeaderName?: string | null,
): boolean {
  const trimmed = token?.trim();
  if (!trimmed) return false;
  const header = authHeaderName?.trim().toLowerCase() ?? "";
  if (header === "x-consumer-api-key" || header === "authorization") return false;
  return !isComposioConsumerKey(trimmed) && !isBearerOrJwtToken(trimmed);
}

interface CachedComposioSession {
  readonly sessionId: string;
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly expiresAt: number;
}

const composioSessionCache = new Map<string, CachedComposioSession>();

export function clearComposioSessionCacheForTests(): void {
  composioSessionCache.clear();
}

function normalizeToolkitSlugs(toolkits: ReadonlyArray<string> | undefined): ReadonlyArray<string> {
  if (!toolkits || toolkits.length === 0) return [];
  const seen = new Set<string>();
  const normalized: Array<string> = [];
  for (const raw of toolkits) {
    const slug = raw.trim().toLowerCase();
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    normalized.push(slug);
  }
  normalized.sort();
  return normalized;
}

function composioCacheKey(
  apiBaseUrl: string,
  token: string,
  toolkits: ReadonlyArray<string>,
): string {
  return NodeCrypto.createHash("sha256")
    .update(`${apiBaseUrl}\0${token}\0${toolkits.join(",")}`)
    .digest("hex");
}

function extractComposioErrorDetail(text: string): string {
  const snippet = text.trim().slice(0, 240);
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
    if (typeof parsed.error === "string") return parsed.error;
    if (parsed.error?.message) return parsed.error.message;
    if (parsed.message) return parsed.message;
  } catch {
    // Keep raw snippet.
  }
  return snippet;
}

async function resolveComposioToolRouterSession(input: {
  readonly apiBaseUrl: string;
  readonly token: string;
  readonly toolkits?: ReadonlyArray<string> | undefined;
  readonly timeoutMs: number;
  readonly nowMs: number;
  readonly forceRefresh?: boolean;
}): Promise<{
  readonly sessionId: string;
  readonly url: string;
  readonly headers: Record<string, string>;
}> {
  const normalizedToolkits = normalizeToolkitSlugs(input.toolkits);
  const cacheKey = composioCacheKey(input.apiBaseUrl, input.token, normalizedToolkits);
  const cached = composioSessionCache.get(cacheKey);
  if (!input.forceRefresh && cached && cached.expiresAt > input.nowMs) {
    return { sessionId: cached.sessionId, url: cached.url, headers: { ...cached.headers } };
  }

  const endpoint = `${input.apiBaseUrl.replace(/\/+$/, "")}/api/v3/tool_router/session`;
  let res: Response;
  try {
    // @effect-diagnostics-next-line globalFetch:off -- Direct Composio Tool Router bootstrap at the HTTP boundary.
    res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": input.token,
      },
      body: JSON.stringify({
        user_id: "default",
        ...(normalizedToolkits.length > 0 ? { toolkits: { enabled: normalizedToolkits } } : {}),
        manage_connections: { enabled: true },
      }),
      signal: AbortSignal.timeout(input.timeoutMs),
    });
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new BotMcpClientError({
      message: `Could not reach Composio Tool Router API: ${detail}`,
      cause,
    });
  }

  const text = await res.text();
  if (!res.ok) {
    const detail = extractComposioErrorDetail(text);
    throw new BotMcpClientError({
      message: detail
        ? `Composio authentication failed (HTTP ${res.status}): ${detail}`
        : `Composio authentication failed (HTTP ${res.status}).`,
    });
  }

  let parsed: {
    readonly session_id?: string;
    readonly mcp?: {
      readonly url?: string;
      readonly headers?: Record<string, string>;
    };
  };
  try {
    parsed = JSON.parse(text) as typeof parsed;
  } catch (cause) {
    throw new BotMcpClientError({
      message: "Composio Tool Router returned invalid JSON.",
      cause,
    });
  }

  const mcpUrl = parsed.mcp?.url?.trim();
  if (!mcpUrl) {
    throw new BotMcpClientError({
      message: "Composio Tool Router session did not return an MCP URL.",
    });
  }
  const sessionId = parsed.session_id?.trim() ?? "";
  const validatedUrl = validateBotMcpUrl(mcpUrl).toString();
  const headers: Record<string, string> = {
    "x-api-key": input.token,
    ...parsed.mcp?.headers,
  };
  composioSessionCache.set(cacheKey, {
    sessionId,
    url: validatedUrl,
    headers,
    expiresAt: input.nowMs + COMPOSIO_SESSION_TTL_MS,
  });
  return { sessionId, url: validatedUrl, headers: { ...headers } };
}

async function fetchComposioConnectedApps(input: {
  readonly token: string;
  readonly authHeaderName?: string | null;
  readonly composioApiBaseUrl?: string;
}): Promise<{ readonly supported: boolean; readonly apps: ReadonlyArray<ComposioConnectedApp> }> {
  if (!supportsComposioAppManagement(input.token, input.authHeaderName)) {
    return { supported: false, apps: [] };
  }
  const apiBaseUrl = (input.composioApiBaseUrl ?? COMPOSIO_API_BASE_URL).replace(/\/+$/, "");
  const endpoint = `${apiBaseUrl}/api/v3/connected_accounts?user_ids=default&limit=100`;
  // @effect-diagnostics-next-line globalFetch:off -- Direct Composio connected accounts query at the HTTP boundary.
  const res = await fetch(endpoint, {
    method: "GET",
    headers: {
      "x-api-key": input.token.trim(),
    },
    signal: AbortSignal.timeout(LIST_TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) {
    const detail = extractComposioErrorDetail(text);
    throw new BotMcpClientError({
      message: detail
        ? `Could not list Composio apps (HTTP ${res.status}): ${detail}`
        : `Could not list Composio apps (HTTP ${res.status}).`,
    });
  }
  let parsed: {
    readonly items?: ReadonlyArray<{
      readonly id?: string;
      readonly status?: string;
      readonly toolkit?: { readonly slug?: string };
    }>;
  };
  try {
    parsed = JSON.parse(text) as typeof parsed;
  } catch (cause) {
    throw new BotMcpClientError({
      message: "Composio returned invalid JSON for connected accounts.",
      cause,
    });
  }
  const bySlug = new Map<string, ComposioConnectedApp>();
  for (const item of parsed.items ?? []) {
    const slug = item.toolkit?.slug?.trim().toLowerCase();
    if (!slug) continue;
    const status = item.status?.trim().toUpperCase() || "UNKNOWN";
    const isActive = status === "ACTIVE";
    const existing = bySlug.get(slug);
    if (existing && existing.isActive && !isActive) continue;
    const connectedAccountId = item.id?.trim();
    bySlug.set(slug, {
      slug,
      status,
      ...(connectedAccountId ? { connectedAccountId } : {}),
      isActive,
    });
  }
  const apps = [...bySlug.values()].toSorted((a, b) => {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    return a.slug.localeCompare(b.slug);
  });
  return { supported: true, apps };
}

export const listComposioConnectedApps = (input: {
  readonly token: string;
  readonly authHeaderName?: string | null;
  readonly composioApiBaseUrl?: string;
}): Effect.Effect<
  { readonly supported: boolean; readonly apps: ReadonlyArray<ComposioConnectedApp> },
  BotMcpClientError
> =>
  Effect.tryPromise({
    try: () => fetchComposioConnectedApps(input),
    catch: (cause) =>
      isBotMcpClientError(cause)
        ? cause
        : new BotMcpClientError({
            message: cause instanceof Error ? cause.message : "Could not list Composio apps.",
            cause,
          }),
  });

async function fetchComposioAppConnectLink(
  input: {
    readonly token: string;
    readonly authHeaderName?: string | null;
    readonly toolkit: string;
    readonly composioApiBaseUrl?: string;
  },
  nowMs: number,
): Promise<ComposioAppConnectLink> {
  if (!supportsComposioAppManagement(input.token, input.authHeaderName)) {
    throw new BotMcpClientError({
      message:
        "Connecting apps from T3 Code requires a Composio Project API key (ak_... from dashboard.composio.dev).",
    });
  }
  const toolkit = input.toolkit.trim().toLowerCase();
  if (!toolkit) {
    throw new BotMcpClientError({ message: "Toolkit slug is required." });
  }
  const apiBaseUrl = (input.composioApiBaseUrl ?? COMPOSIO_API_BASE_URL).replace(/\/+$/, "");
  const session = await resolveComposioToolRouterSession({
    apiBaseUrl,
    token: input.token.trim(),
    timeoutMs: LIST_TIMEOUT_MS,
    nowMs,
  });
  if (!session.sessionId) {
    throw new BotMcpClientError({
      message: "Composio Tool Router session did not return a session_id.",
    });
  }
  const endpoint = `${apiBaseUrl}/api/v3/tool_router/session/${encodeURIComponent(session.sessionId)}/link`;
  // @effect-diagnostics-next-line globalFetch:off -- Direct Composio connect link request at the HTTP boundary.
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": input.token.trim(),
    },
    body: JSON.stringify({ toolkit }),
    signal: AbortSignal.timeout(LIST_TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) {
    const detail = extractComposioErrorDetail(text);
    throw new BotMcpClientError({
      message: detail
        ? `Could not start Composio connection for "${toolkit}" (HTTP ${res.status}): ${detail}`
        : `Could not start Composio connection for "${toolkit}" (HTTP ${res.status}).`,
    });
  }
  let parsed: {
    readonly connected_account_id?: string;
    readonly redirect_url?: string;
  };
  try {
    parsed = JSON.parse(text) as typeof parsed;
  } catch (cause) {
    throw new BotMcpClientError({
      message: "Composio link endpoint returned invalid JSON.",
      cause,
    });
  }
  const redirectUrl = parsed.redirect_url?.trim();
  if (!redirectUrl) {
    throw new BotMcpClientError({
      message: `Composio did not return an authorization link for "${toolkit}".`,
    });
  }
  const connectedAccountId = parsed.connected_account_id?.trim();
  return {
    toolkit,
    ...(connectedAccountId ? { connectedAccountId } : {}),
    redirectUrl: validateBotMcpUrl(redirectUrl).toString(),
  };
}

export const createComposioAppConnectLink = (input: {
  readonly token: string;
  readonly authHeaderName?: string | null;
  readonly toolkit: string;
  readonly composioApiBaseUrl?: string;
}): Effect.Effect<ComposioAppConnectLink, BotMcpClientError> =>
  Clock.currentTimeMillis.pipe(
    Effect.flatMap((nowMs) =>
      Effect.tryPromise({
        try: () => fetchComposioAppConnectLink(input, nowMs),
        catch: (cause) =>
          isBotMcpClientError(cause)
            ? cause
            : new BotMcpClientError({
                message: cause instanceof Error ? cause.message : "Could not create Composio link.",
                cause,
              }),
      }),
    ),
  );

async function removeComposioConnectedAccount(input: {
  readonly token: string;
  readonly authHeaderName?: string | null;
  readonly connectedAccountId: string;
  readonly composioApiBaseUrl?: string;
}): Promise<{ readonly connectedAccountId: string }> {
  if (!supportsComposioAppManagement(input.token, input.authHeaderName)) {
    throw new BotMcpClientError({
      message:
        "Disconnecting apps from T3 Code requires a Composio Project API key (ak_... from dashboard.composio.dev).",
    });
  }
  const connectedAccountId = input.connectedAccountId.trim();
  if (!connectedAccountId) {
    throw new BotMcpClientError({ message: "Connected account ID is required." });
  }
  const apiBaseUrl = (input.composioApiBaseUrl ?? COMPOSIO_API_BASE_URL).replace(/\/+$/, "");
  const endpoint = `${apiBaseUrl}/api/v3/connected_accounts/${encodeURIComponent(connectedAccountId)}`;
  // @effect-diagnostics-next-line globalFetch:off -- Direct Composio connected account deletion at the HTTP boundary.
  const res = await fetch(endpoint, {
    method: "DELETE",
    headers: {
      "x-api-key": input.token.trim(),
    },
    signal: AbortSignal.timeout(LIST_TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok && res.status !== 404) {
    const detail = extractComposioErrorDetail(text);
    throw new BotMcpClientError({
      message: detail
        ? `Could not disconnect Composio app (HTTP ${res.status}): ${detail}`
        : `Could not disconnect Composio app (HTTP ${res.status}).`,
    });
  }
  composioSessionCache.clear();
  return { connectedAccountId };
}

export const deleteComposioConnectedAccount = (input: {
  readonly token: string;
  readonly authHeaderName?: string | null;
  readonly connectedAccountId: string;
  readonly composioApiBaseUrl?: string;
}): Effect.Effect<{ readonly connectedAccountId: string }, BotMcpClientError> =>
  Effect.tryPromise({
    try: () => removeComposioConnectedAccount(input),
    catch: (cause) =>
      isBotMcpClientError(cause)
        ? cause
        : new BotMcpClientError({
            message: cause instanceof Error ? cause.message : "Could not disconnect Composio app.",
            cause,
          }),
  });

interface JsonRpcResponse {
  readonly id?: string | number | null;
  readonly result?: Record<string, unknown>;
  readonly error?: { readonly code?: number; readonly message?: string };
}

function parseSseJsonRpcMessages(body: string): ReadonlyArray<JsonRpcResponse> {
  const messages: Array<JsonRpcResponse> = [];
  const events = body.split(/\r?\n\r?\n/);
  for (const event of events) {
    const dataLines = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart());
    if (dataLines.length === 0) continue;
    const payload = dataLines.join("\n").trim();
    if (!payload || payload === "[DONE]") continue;
    try {
      const parsed = JSON.parse(payload) as JsonRpcResponse;
      if (parsed && typeof parsed === "object") messages.push(parsed);
    } catch {
      // Ignore non-JSON keepalive events.
    }
  }
  return messages;
}

async function sendMcpJsonRpc(input: {
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly sessionId?: string | undefined;
  readonly method: string;
  readonly params?: Record<string, unknown>;
  readonly id?: number;
  readonly timeoutMs: number;
}): Promise<{ readonly sessionId: string | undefined; readonly response: JsonRpcResponse | null }> {
  const headers: Record<string, string> = {
    Accept: "application/json, text/event-stream",
    "Content-Type": "application/json",
    ...input.headers,
    ...(input.sessionId ? { "Mcp-Session-Id": input.sessionId } : {}),
  };
  const body = JSON.stringify({
    jsonrpc: "2.0",
    ...(input.id === undefined ? {} : { id: input.id }),
    method: input.method,
    ...(input.params === undefined ? {} : { params: input.params }),
  });

  let res: Response;
  try {
    // @effect-diagnostics-next-line globalFetch:off -- Direct Streamable HTTP / SSE MCP transport at the client boundary.
    res = await fetch(input.url, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(input.timeoutMs),
    });
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new BotMcpClientError({
      message: `Could not reach MCP server: ${detail}`,
      cause,
    });
  }

  const nextSessionId = res.headers.get("mcp-session-id") ?? input.sessionId;
  if (input.id === undefined) {
    // Notification; accept 200/202/204 without parsing a body.
    return { sessionId: nextSessionId, response: null };
  }

  const text = await res.text();
  if (!res.ok) {
    const snippet = text.trim().slice(0, 240);
    throw new BotMcpClientError({
      message: snippet
        ? `MCP server returned HTTP ${res.status}: ${snippet}`
        : `MCP server returned HTTP ${res.status}.`,
    });
  }

  const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
  let rpc: JsonRpcResponse | undefined;
  if (
    contentType.includes("text/event-stream") ||
    text.trimStart().startsWith("event:") ||
    text.trimStart().startsWith("data:")
  ) {
    const messages = parseSseJsonRpcMessages(text);
    rpc = messages.find((msg) => msg.id === input.id) ?? messages.at(-1);
  } else if (text.trim().length > 0) {
    try {
      const parsed = JSON.parse(text) as JsonRpcResponse | ReadonlyArray<JsonRpcResponse>;
      rpc = Array.isArray(parsed)
        ? (parsed.find((msg) => msg.id === input.id) ?? parsed[0])
        : parsed;
    } catch (cause) {
      throw new BotMcpClientError({
        message: "MCP server returned invalid JSON.",
        cause,
      });
    }
  }

  if (!rpc) {
    throw new BotMcpClientError({ message: "MCP server returned an empty response." });
  }
  if (rpc.error) {
    throw new BotMcpClientError({
      message: rpc.error.message || `MCP error (${rpc.error.code ?? "unknown"}).`,
    });
  }
  return { sessionId: nextSessionId, response: rpc };
}

async function openMcpSession(target: RemoteMcpTarget, timeoutMs: number, nowMs: number) {
  const parsedUrl = validateBotMcpUrl(target.url);
  if (isComposioConnectUrl(parsedUrl) && !target.authToken?.trim()) {
    throw new BotMcpClientError({
      message:
        "Composio requires an API key. Paste a Consumer key (ck_... from connect.composio.dev) or a Project API key (ak_... from dashboard.composio.dev).",
    });
  }

  const useToolRouter = needsComposioToolRouterBootstrap(target, parsedUrl);
  const apiBaseUrl = target.composioApiBaseUrl ?? COMPOSIO_API_BASE_URL;

  const connectOnce = async (forceRefresh: boolean) => {
    let url: string;
    let headers: Record<string, string>;
    if (useToolRouter) {
      const resolved = await resolveComposioToolRouterSession({
        apiBaseUrl,
        token: target.authToken!.trim(),
        toolkits: target.toolkits,
        timeoutMs,
        nowMs,
        forceRefresh,
      });
      url = resolved.url;
      headers = resolved.headers;
    } else {
      url = parsedUrl.toString();
      const auth = resolveMcpAuthHeader(target);
      headers = auth ? { [auth[0]]: auth[1] } : {};
    }

    const init = await sendMcpJsonRpc({
      url,
      headers,
      method: "initialize",
      id: 1,
      params: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "t3-code-bot", version: "1.0.0" },
      },
      timeoutMs,
    });

    // Best-effort initialized notification; some stateless servers ignore or return 405.
    try {
      await sendMcpJsonRpc({
        url,
        headers,
        sessionId: init.sessionId,
        method: "notifications/initialized",
        timeoutMs: Math.min(timeoutMs, 5_000),
      });
    } catch {
      // Ignore notification errors.
    }

    return { url, headers, sessionId: init.sessionId };
  };

  try {
    return await connectOnce(false);
  } catch (cause) {
    if (useToolRouter && isBotMcpClientError(cause) && /HTTP (401|404|410)\b/.test(cause.message)) {
      return await connectOnce(true);
    }
    throw cause;
  }
}

function formatCallContent(result: Record<string, unknown>): RemoteMcpCallResult {
  const isError = result.isError === true;
  const parts: Array<string> = [];
  if (Array.isArray(result.content)) {
    for (const item of result.content) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Record<string, unknown>;
      if (entry.type === "text" && typeof entry.text === "string") {
        parts.push(entry.text);
      } else if (
        entry.type === "resource" &&
        entry.resource &&
        typeof entry.resource === "object"
      ) {
        const resource = entry.resource as Record<string, unknown>;
        if (typeof resource.text === "string") parts.push(resource.text);
      } else {
        parts.push(JSON.stringify(entry));
      }
    }
  }
  let text = parts.join("\n").trim();
  if (!text && result.structuredContent !== undefined) {
    text = JSON.stringify(result.structuredContent, null, 2);
  }
  if (text.length > MAX_TOOL_OUTPUT_CHARS) {
    text = `${text.slice(0, MAX_TOOL_OUTPUT_CHARS)}\n… (truncated)`;
  }
  return {
    isError,
    text,
    ...(result.structuredContent === undefined
      ? {}
      : { structuredContent: result.structuredContent }),
  };
}

export const listRemoteMcpTools = (
  target: RemoteMcpTarget,
): Effect.Effect<ReadonlyArray<RemoteMcpTool>, BotMcpClientError> =>
  Clock.currentTimeMillis.pipe(
    Effect.flatMap((nowMs) =>
      Effect.tryPromise({
        try: async () => {
          const session = await openMcpSession(target, LIST_TIMEOUT_MS, nowMs);
          const tools: Array<RemoteMcpTool> = [];
          let cursor: string | undefined;
          let requestId = 2;

          for (let page = 0; page < MAX_LIST_PAGES && tools.length < MAX_LIST_TOOLS; page += 1) {
            const listed = await sendMcpJsonRpc({
              url: session.url,
              headers: session.headers,
              sessionId: session.sessionId,
              method: "tools/list",
              id: requestId++,
              params: cursor === undefined ? {} : { cursor },
              timeoutMs: LIST_TIMEOUT_MS,
            });
            const rawTools = listed.response?.result?.tools;
            if (Array.isArray(rawTools)) {
              for (const raw of rawTools) {
                if (!raw || typeof raw !== "object") continue;
                const entry = raw as Record<string, unknown>;
                if (typeof entry.name !== "string" || entry.name.trim().length === 0) continue;
                tools.push({
                  name: entry.name,
                  description: typeof entry.description === "string" ? entry.description : "",
                  inputSchema: entry.inputSchema ?? { type: "object", properties: {} },
                });
                if (tools.length >= MAX_LIST_TOOLS) break;
              }
            }
            const nextCursor = listed.response?.result?.nextCursor;
            if (typeof nextCursor !== "string" || nextCursor.length === 0) break;
            cursor = nextCursor;
          }
          return tools;
        },
        catch: (cause) =>
          isBotMcpClientError(cause)
            ? cause
            : new BotMcpClientError({
                message: cause instanceof Error ? cause.message : "Could not list MCP tools.",
                cause,
              }),
      }),
    ),
  );

export const callRemoteMcpTool = (
  target: RemoteMcpTarget,
  input: {
    readonly name: string;
    readonly arguments?: Record<string, unknown>;
  },
): Effect.Effect<RemoteMcpCallResult, BotMcpClientError> =>
  Clock.currentTimeMillis.pipe(
    Effect.flatMap((nowMs) =>
      Effect.tryPromise({
        try: async () => {
          const session = await openMcpSession(target, CALL_TIMEOUT_MS, nowMs);
          const called = await sendMcpJsonRpc({
            url: session.url,
            headers: session.headers,
            sessionId: session.sessionId,
            method: "tools/call",
            id: 2,
            params: {
              name: input.name,
              arguments: input.arguments ?? {},
            },
            timeoutMs: CALL_TIMEOUT_MS,
          });
          return formatCallContent(called.response?.result ?? {});
        },
        catch: (cause) =>
          isBotMcpClientError(cause)
            ? cause
            : new BotMcpClientError({
                message: cause instanceof Error ? cause.message : "MCP tool call failed.",
                cause,
              }),
      }),
    ),
  );
