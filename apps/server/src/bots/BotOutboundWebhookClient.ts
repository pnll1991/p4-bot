import type {
  BotOutboundWebhookFormat,
  BotOutboundWebhookResolvedFormat,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import {
  assertPublicUrlSync,
  fetchWithSsrfGuard,
  readResponseTextBounded,
} from "./BotNetworkGuard.ts";

const WEBHOOK_TIMEOUT_MS = 15_000;
const SLACK_MAX_CHARS = 3_500;
const DISCORD_MAX_CHARS = 1_950;

export interface BotOutboundWebhookEvent {
  readonly event: "bot.reply" | "bot.failed" | "bot.test";
  readonly botId: string;
  readonly botName: string;
  readonly threadId?: string;
  readonly runId?: string;
  readonly status: "completed" | "failed" | "test";
  readonly text: string;
  readonly timestamp: string;
}

export class BotOutboundWebhookError extends Schema.TaggedError<BotOutboundWebhookError>()(
  "BotOutboundWebhookError",
  {
    message: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {}

const isBotOutboundWebhookError = Schema.is(BotOutboundWebhookError);

export function validateOutboundWebhookUrl(
  raw: string,
  options?: { readonly allowPrivateHosts?: boolean },
): URL {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BotOutboundWebhookError({ message: "Webhook URL must be a valid http(s) URL." });
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new BotOutboundWebhookError({ message: "Webhook URL must use http:// or https://." });
  }
  assertPublicUrlSync(
    parsed,
    "Webhook URL",
    (message) => new BotOutboundWebhookError({ message }),
    options?.allowPrivateHosts === true,
  );
  return parsed;
}

export function extractWebhookHostLabel(raw: string): string | undefined {
  try {
    const parsed = new URL(raw.trim());
    return parsed.host || undefined;
  } catch {
    return undefined;
  }
}

export function resolveOutboundWebhookFormat(
  rawUrl: string,
  format: BotOutboundWebhookFormat,
): BotOutboundWebhookResolvedFormat {
  if (format !== "auto") return format;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();
    if (host === "hooks.slack.com" || host === "hooks.slack-gov.com") {
      return "slack";
    }
    if (
      (host === "discord.com" ||
        host === "discordapp.com" ||
        host === "canary.discord.com" ||
        host === "ptb.discord.com") &&
      path.includes("/api/webhooks/")
    ) {
      return "discord";
    }
  } catch {
    // Fall through to generic JSON.
  }
  return "json";
}

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  if (maxLength <= 1) return text.slice(0, maxLength);
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

export function formatOutboundWebhookPayload(
  format: BotOutboundWebhookResolvedFormat,
  event: BotOutboundWebhookEvent,
): Record<string, unknown> {
  if (format === "slack") {
    const prefix = `*${event.botName}*\n`;
    const body = truncateText(event.text.trim(), Math.max(100, SLACK_MAX_CHARS - prefix.length));
    return { text: `${prefix}${body}` };
  }
  if (format === "discord") {
    const prefix = `**${event.botName}**\n`;
    const body = truncateText(event.text.trim(), Math.max(100, DISCORD_MAX_CHARS - prefix.length));
    return { content: `${prefix}${body}` };
  }
  return {
    event: event.event,
    botId: event.botId,
    botName: event.botName,
    ...(event.threadId === undefined ? {} : { threadId: event.threadId }),
    ...(event.runId === undefined ? {} : { runId: event.runId }),
    status: event.status,
    text: event.text,
    timestamp: event.timestamp,
  };
}

async function postOutboundWebhook(input: {
  readonly url: string;
  readonly format: BotOutboundWebhookFormat;
  readonly event: BotOutboundWebhookEvent;
  readonly allowPrivateHosts?: boolean;
}): Promise<{
  readonly formatUsed: BotOutboundWebhookResolvedFormat;
  readonly statusCode: number;
}> {
  const parsedUrl = validateOutboundWebhookUrl(input.url, {
    ...(input.allowPrivateHosts === undefined
      ? {}
      : { allowPrivateHosts: input.allowPrivateHosts }),
  });
  const formatUsed = resolveOutboundWebhookFormat(parsedUrl.toString(), input.format);
  const payload = formatOutboundWebhookPayload(formatUsed, input.event);

  let res: Response;
  try {
    res = await fetchWithSsrfGuard({
      url: parsedUrl.toString(),
      init: {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "T3-Code-Bot/1.0",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
      },
      label: "Webhook URL",
      createError: (message) => new BotOutboundWebhookError({ message }),
      allowPrivateHosts: input.allowPrivateHosts === true,
      followRedirects: false,
    });
  } catch (cause) {
    if (isBotOutboundWebhookError(cause)) {
      throw cause;
    }
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new BotOutboundWebhookError({
      message: `Could not reach webhook URL: ${detail}`,
      cause,
    });
  }

  if (!res.ok) {
    const snippet = (
      await readResponseTextBounded(res, 16_384, () => new Error("response too large")).catch(
        () => "",
      )
    )
      .trim()
      .slice(0, 200);
    throw new BotOutboundWebhookError({
      message: snippet
        ? `Webhook returned HTTP ${res.status}: ${snippet}`
        : `Webhook returned HTTP ${res.status}.`,
    });
  }
  await res.body?.cancel().catch(() => {});

  return { formatUsed, statusCode: res.status };
}

export const sendBotOutboundWebhook = (input: {
  readonly url: string;
  readonly format: BotOutboundWebhookFormat;
  readonly event: BotOutboundWebhookEvent;
  readonly allowPrivateHosts?: boolean;
}): Effect.Effect<
  { readonly formatUsed: BotOutboundWebhookResolvedFormat; readonly statusCode: number },
  BotOutboundWebhookError
> =>
  Effect.tryPromise({
    try: () => postOutboundWebhook(input),
    catch: (cause) =>
      isBotOutboundWebhookError(cause)
        ? cause
        : new BotOutboundWebhookError({
            message: cause instanceof Error ? cause.message : "Could not send webhook.",
            cause,
          }),
  });
