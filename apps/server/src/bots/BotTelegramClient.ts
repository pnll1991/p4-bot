import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const TELEGRAM_API_BASE_URL = "https://api.telegram.org";
const DEFAULT_TIMEOUT_MS = 15_000;
const TELEGRAM_MAX_MESSAGE_CHARS = 4000;

export class BotTelegramClientError extends Schema.TaggedError<BotTelegramClientError>()(
  "BotTelegramClientError",
  {
    message: Schema.String,
    statusCode: Schema.optional(Schema.Number),
    cause: Schema.optional(Schema.Defect()),
  },
) {}

const isBotTelegramClientError = Schema.is(BotTelegramClientError);

export interface TelegramBotIdentity {
  readonly id: number;
  readonly username: string;
  readonly firstName: string;
}

export interface TelegramIncomingMessage {
  readonly updateId: number;
  readonly chatId: string;
  readonly chatType: string;
  readonly senderLabel: string;
  readonly text: string;
  readonly dateSeconds?: number;
}

export function splitTelegramText(
  text: string,
  maxChars = TELEGRAM_MAX_MESSAGE_CHARS,
): ReadonlyArray<string> {
  const trimmed = text.trim();
  if (trimmed.length === 0) return [];
  if (trimmed.length <= maxChars) return [trimmed];

  const chunks: Array<string> = [];
  let remaining = trimmed;
  while (remaining.length > maxChars) {
    let splitAt = remaining.lastIndexOf("\n\n", maxChars);
    if (splitAt < Math.floor(maxChars * 0.4)) {
      splitAt = remaining.lastIndexOf("\n", maxChars);
    }
    if (splitAt < Math.floor(maxChars * 0.4)) {
      splitAt = remaining.lastIndexOf(" ", maxChars);
    }
    if (splitAt <= 0) {
      splitAt = maxChars;
    }
    const piece = remaining.slice(0, splitAt).trim();
    if (piece.length > 0) chunks.push(piece);
    remaining = remaining.slice(splitAt).trimStart();
  }
  if (remaining.length > 0) chunks.push(remaining);
  return chunks;
}

function buildTelegramEndpoint(token: string, method: string, apiBaseUrl?: string): string {
  const cleanToken = token.trim();
  if (!cleanToken || /\s/.test(cleanToken)) {
    throw new BotTelegramClientError({ message: "Telegram bot token looks invalid." });
  }
  const base = (apiBaseUrl ?? TELEGRAM_API_BASE_URL).replace(/\/+$/, "");
  return `${base}/bot${encodeURIComponent(cleanToken)}/${method}`;
}

async function callTelegramApi<T>(input: {
  readonly token: string;
  readonly method: string;
  readonly body?: Record<string, unknown>;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
  readonly apiBaseUrl?: string | undefined;
}): Promise<T> {
  const url = buildTelegramEndpoint(input.token, input.method, input.apiBaseUrl);
  const timeoutSignal = AbortSignal.timeout(input.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const signal = input.signal ? AbortSignal.any([input.signal, timeoutSignal]) : timeoutSignal;

  let res: Response;
  try {
    // @effect-diagnostics-next-line globalFetch:off -- Direct Telegram Bot API HTTPS boundary.
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input.body ?? {}),
      signal,
    });
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new BotTelegramClientError({
      message: `Could not reach Telegram API: ${detail}`,
      cause,
    });
  }

  const rawText = await res.text();
  let parsed: {
    readonly ok?: boolean;
    readonly result?: T;
    readonly description?: string;
    readonly error_code?: number;
  };
  try {
    parsed = JSON.parse(rawText) as typeof parsed;
  } catch (cause) {
    throw new BotTelegramClientError({
      message: `Telegram API returned invalid JSON (HTTP ${res.status}).`,
      statusCode: res.status,
      cause,
    });
  }

  if (!res.ok || parsed.ok !== true) {
    const code = parsed.error_code ?? res.status;
    const desc = parsed.description?.trim() || `HTTP ${code}`;
    throw new BotTelegramClientError({
      message: `Telegram API error (${code}): ${desc}`,
      statusCode: code,
    });
  }
  return parsed.result as T;
}

async function fetchTelegramMe(token: string, apiBaseUrl?: string): Promise<TelegramBotIdentity> {
  const result = await callTelegramApi<{
    readonly id?: number;
    readonly username?: string;
    readonly first_name?: string;
  }>({
    token,
    method: "getMe",
    apiBaseUrl,
  });
  const username = result?.username?.trim() || result?.first_name?.trim() || "telegram-bot";
  return {
    id: result?.id ?? 0,
    username,
    firstName: result?.first_name?.trim() || username,
  };
}

function formatTelegramSender(from?: {
  readonly username?: string;
  readonly first_name?: string;
  readonly last_name?: string;
}): string {
  if (from?.username?.trim()) return `@${from.username.trim()}`;
  const full = [from?.first_name?.trim(), from?.last_name?.trim()].filter(Boolean).join(" ");
  return full || "Telegram user";
}

async function fetchTelegramUpdates(
  input: {
    readonly token: string;
    readonly offset: number;
    readonly timeoutSeconds: number;
    readonly apiBaseUrl?: string | undefined;
  },
  signal?: AbortSignal,
): Promise<ReadonlyArray<TelegramIncomingMessage>> {
  const updates = await callTelegramApi<
    ReadonlyArray<{
      readonly update_id?: number;
      readonly message?: {
        readonly date?: number;
        readonly text?: string;
        readonly caption?: string;
        readonly chat?: { readonly id?: number | string; readonly type?: string };
        readonly from?: {
          readonly username?: string;
          readonly first_name?: string;
          readonly last_name?: string;
        };
      };
    }>
  >({
    token: input.token,
    method: "getUpdates",
    body: {
      offset: input.offset,
      timeout: input.timeoutSeconds,
      allowed_updates: ["message"],
    },
    timeoutMs: (input.timeoutSeconds + 10) * 1000,
    ...(signal ? { signal } : {}),
    apiBaseUrl: input.apiBaseUrl,
  });

  const messages: Array<TelegramIncomingMessage> = [];
  for (const update of updates ?? []) {
    if (typeof update.update_id !== "number") continue;
    const msg = update.message;
    const rawChatId = msg?.chat?.id;
    const text = (msg?.text ?? msg?.caption ?? "").trim();
    if (rawChatId === undefined || text.length === 0) continue;
    messages.push({
      updateId: update.update_id,
      chatId: String(rawChatId),
      chatType: msg?.chat?.type?.trim() || "private",
      senderLabel: formatTelegramSender(msg?.from),
      text,
      ...(typeof msg?.date === "number" && Number.isFinite(msg.date)
        ? { dateSeconds: msg.date }
        : {}),
    });
  }
  return messages;
}

async function postTelegramMessage(input: {
  readonly token: string;
  readonly chatId: string;
  readonly text: string;
  readonly apiBaseUrl?: string | undefined;
}): Promise<void> {
  const chunks = splitTelegramText(input.text);
  for (const chunk of chunks) {
    await callTelegramApi({
      token: input.token,
      method: "sendMessage",
      body: {
        chat_id: input.chatId,
        text: chunk,
        disable_web_page_preview: true,
      },
      apiBaseUrl: input.apiBaseUrl,
    });
  }
}

async function postTelegramTyping(input: {
  readonly token: string;
  readonly chatId: string;
  readonly apiBaseUrl?: string | undefined;
}): Promise<void> {
  await callTelegramApi({
    token: input.token,
    method: "sendChatAction",
    body: {
      chat_id: input.chatId,
      action: "typing",
    },
    timeoutMs: 5_000,
    apiBaseUrl: input.apiBaseUrl,
  });
}

export const telegramGetMe = (
  token: string,
  apiBaseUrl?: string,
): Effect.Effect<TelegramBotIdentity, BotTelegramClientError> =>
  Effect.tryPromise({
    try: () => fetchTelegramMe(token, apiBaseUrl),
    catch: (cause) =>
      isBotTelegramClientError(cause)
        ? cause
        : new BotTelegramClientError({
            message: cause instanceof Error ? cause.message : "Could not verify Telegram token.",
            cause,
          }),
  });

export const telegramGetUpdates = (input: {
  readonly token: string;
  readonly offset: number;
  readonly timeoutSeconds: number;
  readonly apiBaseUrl?: string | undefined;
}): Effect.Effect<ReadonlyArray<TelegramIncomingMessage>, BotTelegramClientError> =>
  Effect.tryPromise({
    try: (signal) => fetchTelegramUpdates(input, signal),
    catch: (cause) =>
      isBotTelegramClientError(cause)
        ? cause
        : new BotTelegramClientError({
            message: cause instanceof Error ? cause.message : "Could not poll Telegram updates.",
            cause,
          }),
  });

export const telegramSendMessage = (input: {
  readonly token: string;
  readonly chatId: string;
  readonly text: string;
  readonly apiBaseUrl?: string | undefined;
}): Effect.Effect<void, BotTelegramClientError> =>
  Effect.tryPromise({
    try: () => postTelegramMessage(input),
    catch: (cause) =>
      isBotTelegramClientError(cause)
        ? cause
        : new BotTelegramClientError({
            message: cause instanceof Error ? cause.message : "Could not send Telegram message.",
            cause,
          }),
  });

export const telegramSendTyping = (input: {
  readonly token: string;
  readonly chatId: string;
  readonly apiBaseUrl?: string | undefined;
}): Effect.Effect<void, BotTelegramClientError> =>
  Effect.tryPromise({
    try: () => postTelegramTyping(input),
    catch: (cause) =>
      isBotTelegramClientError(cause)
        ? cause
        : new BotTelegramClientError({
            message: cause instanceof Error ? cause.message : "Could not send typing action.",
            cause,
          }),
  });
