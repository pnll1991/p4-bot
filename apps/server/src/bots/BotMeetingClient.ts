// @effect-diagnostics-next-line nodeBuiltinImport:off -- Query Linux window managers (hyprctl, swaymsg, wmctrl) for open Google Meet windows.
import * as NodeChildProcess from "node:child_process";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- Discover Hyprland runtime socket directory when running under systemd.
import * as NodeFSP from "node:fs/promises";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- Join Hyprland runtime directory path.
import * as NodePath from "node:path";
import type { BotMeetingProvider, BotMeetingSessionStatus } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const RECALL_DEFAULT_BASE_URL = "https://us-west-2.recall.ai";
const ATTENDEE_DEFAULT_BASE_URL = "https://app.attendee.dev";

const API_TIMEOUT_MS = 15_000;
const WM_TIMEOUT_MS = 2_500;
const MAX_TRANSCRIPT_CHARS = 36_000;

const MEET_CODE_EXACT = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
const MEET_URL_REGEX = /https?:\/\/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})\b/i;
const MEET_TITLE_PREFIX_REGEX =
  /\b(?:google\s+meet|meet)\b[^\n]{0,40}?\b([a-z]{3}-[a-z]{4}-[a-z]{3})\b/i;
const MEET_TITLE_SUFFIX_REGEX =
  /\b([a-z]{3}-[a-z]{4}-[a-z]{3})\b[^\n]{0,40}?\b(?:google\s+meet|meet)\b/i;

export class BotMeetingClientError extends Schema.TaggedError<BotMeetingClientError>()(
  "BotMeetingClientError",
  {
    message: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {}

const isBotMeetingClientError = Schema.is(BotMeetingClientError);

export function defaultMeetingBaseUrl(provider: BotMeetingProvider): string {
  return provider === "attendee" ? ATTENDEE_DEFAULT_BASE_URL : RECALL_DEFAULT_BASE_URL;
}

export function validateMeetingBaseUrl(raw: string): URL {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BotMeetingClientError({ message: "Meeting API URL must be a valid http(s) URL." });
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new BotMeetingClientError({ message: "Meeting API URL must use http:// or https://." });
  }
  return parsed;
}

export function parseGoogleMeetUrl(raw: string): {
  readonly meetCode: string;
  readonly meetingUrl: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new BotMeetingClientError({
      message: "Enter a Google Meet link (https://meet.google.com/abc-defg-hij) or code.",
    });
  }
  const lower = trimmed.toLowerCase();
  if (MEET_CODE_EXACT.test(lower)) {
    return {
      meetCode: lower,
      meetingUrl: `https://meet.google.com/${lower}`,
    };
  }
  const urlMatch = MEET_URL_REGEX.exec(trimmed);
  if (urlMatch?.[1]) {
    const meetCode = urlMatch[1].toLowerCase();
    return {
      meetCode,
      meetingUrl: `https://meet.google.com/${meetCode}`,
    };
  }
  throw new BotMeetingClientError({
    message: "Enter a valid Google Meet URL (https://meet.google.com/abc-defg-hij) or code.",
  });
}

export function extractGoogleMeetCodesFromTitles(
  titles: ReadonlyArray<string>,
): ReadonlyArray<string> {
  const seen = new Set<string>();
  const codes: Array<string> = [];
  for (const rawTitle of titles) {
    const title = rawTitle.trim();
    if (!title) continue;
    const match =
      MEET_URL_REGEX.exec(title) ??
      MEET_TITLE_PREFIX_REGEX.exec(title) ??
      MEET_TITLE_SUFFIX_REGEX.exec(title);
    const code = match?.[1]?.toLowerCase();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    codes.push(code);
  }
  return codes;
}

function execFileStdout(
  file: string,
  args: ReadonlyArray<string>,
  env?: NodeJS.ProcessEnv,
): Promise<string | null> {
  return new Promise((resolve) => {
    NodeChildProcess.execFile(
      file,
      [...args],
      {
        timeout: WM_TIMEOUT_MS,
        maxBuffer: 1024 * 1024,
        ...(env ? { env } : {}),
      },
      (error, stdout) => {
        if (error) {
          resolve(null);
          return;
        }
        resolve(stdout);
      },
    );
  });
}

async function resolveHyprlandEnv(): Promise<NodeJS.ProcessEnv> {
  if (process.env.HYPRLAND_INSTANCE_SIGNATURE) return process.env;
  const runtimeDir = process.env.XDG_RUNTIME_DIR;
  if (!runtimeDir) return process.env;
  const hyprDir = NodePath.join(runtimeDir, "hypr");
  try {
    const entries = await NodeFSP.readdir(hyprDir, { withFileTypes: true });
    let latest: { readonly name: string; readonly mtimeMs: number } | null = null;
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      try {
        const sock = await NodeFSP.stat(NodePath.join(hyprDir, entry.name, ".socket.sock"));
        if (!latest || sock.mtimeMs > latest.mtimeMs) {
          latest = { name: entry.name, mtimeMs: sock.mtimeMs };
        }
      } catch {
        continue;
      }
    }
    if (latest) {
      return { ...process.env, HYPRLAND_INSTANCE_SIGNATURE: latest.name };
    }
  } catch {
    // Hyprland not running.
  }
  return process.env;
}

const KNOWN_BROWSER_CLASS_REGEX =
  /(?:^|[^a-z0-9])(?:chromium|chrome|brave|firefox|zen|vivaldi|microsoft-edge)(?:$|[^a-z0-9])/i;
const KNOWN_BROWSER_TITLE_SUFFIX_REGEX =
  /(?:[-–—]\s*)(?:chromium|google\s+chrome|chrome|brave|mozilla\s+firefox|firefox|zen(?:\s+browser)?|vivaldi|microsoft\s+edge)\s*$/i;

export function isKnownBrowserWindow(meta: {
  readonly appClass?: string | null | undefined;
  readonly initialClass?: string | null | undefined;
  readonly appId?: string | null | undefined;
  readonly instance?: string | null | undefined;
  readonly title?: string | null | undefined;
}): boolean {
  const identifiers = [meta.appClass, meta.initialClass, meta.appId, meta.instance]
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter((value) => value.length > 0);
  if (identifiers.length > 0) {
    return identifiers.some((id) => KNOWN_BROWSER_CLASS_REGEX.test(id));
  }
  const title = typeof meta.title === "string" ? meta.title.trim() : "";
  return title.length > 0 && KNOWN_BROWSER_TITLE_SUFFIX_REGEX.test(title);
}

export function filterHyprlandBrowserTitles(clients: unknown): ReadonlyArray<string> {
  if (!Array.isArray(clients)) return [];
  const out: Array<string> = [];
  for (const item of clients) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const title = typeof record.title === "string" ? record.title.trim() : "";
    if (!title) continue;
    const appClass = typeof record.class === "string" ? record.class : "";
    const initialClass = typeof record.initialClass === "string" ? record.initialClass : "";
    if (!appClass && !initialClass) continue;
    if (isKnownBrowserWindow({ appClass, initialClass, title })) {
      out.push(title);
    }
  }
  return out;
}

export function collectSwayBrowserTitles(node: unknown, out: Array<string>): void {
  if (!node || typeof node !== "object") return;
  const record = node as Record<string, unknown>;
  const appId = typeof record.app_id === "string" ? record.app_id : undefined;
  const winProps =
    record.window_properties && typeof record.window_properties === "object"
      ? (record.window_properties as Record<string, unknown>)
      : null;
  const appClass = typeof winProps?.class === "string" ? winProps.class : undefined;
  const instance = typeof winProps?.instance === "string" ? winProps.instance : undefined;
  const hasWindowIdentity = Boolean(appId || appClass || instance);

  if (
    hasWindowIdentity &&
    typeof record.name === "string" &&
    record.name.trim() &&
    isKnownBrowserWindow({ appId, appClass, instance, title: record.name })
  ) {
    out.push(record.name);
  }
  if (Array.isArray(record.nodes)) {
    for (const child of record.nodes) collectSwayBrowserTitles(child, out);
  }
  if (Array.isArray(record.floating_nodes)) {
    for (const child of record.floating_nodes) collectSwayBrowserTitles(child, out);
  }
}

export function parseWmctrlBrowserTitles(raw: string, withClassColumn: boolean): ReadonlyArray<string> {
  const out: Array<string> = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (withClassColumn) {
      // `wmctrl -lx` columns: <win_id> <desktop> <wm_class> <client_machine> <window_title...>
      const match = /^\S+\s+\S+\s+(\S+)\s+\S+\s+(.+)$/.exec(trimmed);
      if (!match?.[1] || !match[2]) continue;
      if (isKnownBrowserWindow({ appClass: match[1], title: match[2] })) {
        out.push(match[2].trim());
      }
    } else {
      const title = trimmed.replace(/^\S+\s+\S+\s+\S+\s+/, "").trim();
      if (title && isKnownBrowserWindow({ title })) {
        out.push(title);
      }
    }
  }
  return out;
}

async function readDesktopWindowTitles(platform: NodeJS.Platform): Promise<ReadonlyArray<string>> {
  if (platform !== "linux") return [];

  const hyprEnv = await resolveHyprlandEnv();
  if (hyprEnv.HYPRLAND_INSTANCE_SIGNATURE) {
    const raw = await execFileStdout("hyprctl", ["clients", "-j"], hyprEnv);
    if (raw) {
      try {
        return filterHyprlandBrowserTitles(JSON.parse(raw));
      } catch {
        // Ignore malformed output.
      }
    }
  }

  if (process.env.SWAYSOCK) {
    const raw = await execFileStdout("swaymsg", ["-t", "get_tree"]);
    if (raw) {
      try {
        const titles: Array<string> = [];
        collectSwayBrowserTitles(JSON.parse(raw), titles);
        return titles;
      } catch {
        // Ignore malformed output.
      }
    }
  }

  const wmctrlWithClass = await execFileStdout("wmctrl", ["-lx"]);
  if (wmctrlWithClass) {
    return parseWmctrlBrowserTitles(wmctrlWithClass, true);
  }

  const wmctrl = await execFileStdout("wmctrl", ["-l"]);
  if (wmctrl) {
    return parseWmctrlBrowserTitles(wmctrl, false);
  }

  return [];
}

export const detectDesktopGoogleMeets: Effect.Effect<ReadonlyArray<string>> = Effect.gen(
  function* () {
    const platform = yield* HostProcess.Platform;
    return yield* Effect.tryPromise({
      try: async () => extractGoogleMeetCodesFromTitles(await readDesktopWindowTitles(platform)),
      catch: () => [],
    });
  },
).pipe(Effect.orElseSucceed(() => []));

function extractApiError(text: string): string {
  const snippet = text.trim().slice(0, 220);
  try {
    const parsed = JSON.parse(text) as {
      readonly detail?: string;
      readonly message?: string;
      readonly error?: string | { readonly message?: string };
    };
    if (typeof parsed.detail === "string" && parsed.detail.trim()) return parsed.detail.trim();
    if (typeof parsed.message === "string" && parsed.message.trim()) return parsed.message.trim();
    if (typeof parsed.error === "string" && parsed.error.trim()) return parsed.error.trim();
    if (parsed.error && typeof parsed.error === "object" && parsed.error.message) {
      return parsed.error.message;
    }
  } catch {
    // Keep snippet.
  }
  return snippet;
}

function authHeaderValue(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (/^(?:Token|Bearer)\s+\S/i.test(trimmed)) return trimmed;
  return `Token ${trimmed}`;
}

async function meetingApiRequest(input: {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly path: string;
  readonly method: "GET" | "POST";
  readonly body?: Record<string, unknown>;
}): Promise<unknown> {
  const base = validateMeetingBaseUrl(input.baseUrl).toString().replace(/\/+$/, "");
  const endpoint = `${base}${input.path}`;
  let res: Response;
  try {
    // @effect-diagnostics-next-line globalFetch:off -- Direct Recall.ai / Attendee REST call at the HTTP boundary.
    res = await fetch(endpoint, {
      method: input.method,
      headers: {
        Authorization: authHeaderValue(input.apiKey),
        Accept: "application/json",
        ...(input.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(input.body === undefined ? {} : { body: JSON.stringify(input.body) }),
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new BotMeetingClientError({
      message: `Could not reach meeting bot API: ${detail}`,
      cause,
    });
  }
  const text = await res.text();
  if (!res.ok) {
    const detail = extractApiError(text);
    throw new BotMeetingClientError({
      message: detail
        ? `Meeting API returned HTTP ${res.status}: ${detail}`
        : `Meeting API returned HTTP ${res.status}.`,
    });
  }
  if (!text.trim()) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

export function formatTranscriptPayload(raw: unknown): string {
  const segments: Array<{ readonly speaker: string; readonly text: string }> = [];

  const pushSegment = (speaker: string, text: string) => {
    const cleanText = text.trim();
    if (!cleanText) return;
    const cleanSpeaker = speaker.trim() || "Speaker";
    const previous = segments.at(-1);
    if (previous && previous.speaker === cleanSpeaker) {
      segments[segments.length - 1] = {
        speaker: previous.speaker,
        text: `${previous.text} ${cleanText}`,
      };
    } else {
      segments.push({ speaker: cleanSpeaker, text: cleanText });
    }
  };

  if (typeof raw === "string") {
    return raw.trim().slice(0, MAX_TRANSCRIPT_CHARS);
  }

  const items = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as Record<string, unknown>).results)
      ? ((raw as Record<string, unknown>).results as ReadonlyArray<unknown>)
      : [];

  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;

    const participant =
      entry.participant && typeof entry.participant === "object"
        ? (entry.participant as Record<string, unknown>)
        : null;
    const speaker =
      (typeof participant?.name === "string" && participant.name) ||
      (typeof entry.speaker_name === "string" && entry.speaker_name) ||
      (typeof entry.speaker === "string" && entry.speaker) ||
      "Speaker";

    if (Array.isArray(entry.words)) {
      const text = entry.words
        .flatMap((word) => {
          if (typeof word === "string") return [word];
          if (word && typeof word === "object") {
            const token = (word as Record<string, unknown>).text;
            if (typeof token === "string") return [token];
          }
          return [];
        })
        .join(" ");
      pushSegment(speaker, text);
      continue;
    }

    if (entry.transcription && typeof entry.transcription === "object") {
      const nested = (entry.transcription as Record<string, unknown>).transcript;
      if (typeof nested === "string") {
        pushSegment(speaker, nested);
        continue;
      }
    }

    if (typeof entry.text === "string") {
      pushSegment(speaker, entry.text);
    } else if (typeof entry.transcript === "string") {
      pushSegment(speaker, entry.transcript);
    }
  }

  const joined = segments.map((segment) => `${segment.speaker}: ${segment.text}`).join("\n");
  if (joined.length <= MAX_TRANSCRIPT_CHARS) return joined;
  return `${joined.slice(0, MAX_TRANSCRIPT_CHARS - 20).trimEnd()}\n… (truncated)`;
}

async function downloadPresignedTranscript(downloadUrl: string): Promise<string> {
  // Recall presigned S3 download URLs reject requests that include an Authorization header.
  // @effect-diagnostics-next-line globalFetch:off -- Direct presigned transcript download at the HTTP boundary.
  const res = await fetch(downloadUrl, {
    method: "GET",
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new BotMeetingClientError({
      message: `Could not download meeting transcript (HTTP ${res.status}).`,
    });
  }
  const text = await res.text();
  try {
    return formatTranscriptPayload(JSON.parse(text));
  } catch {
    return formatTranscriptPayload(text);
  }
}

export const testMeetingProviderConnection = (input: {
  readonly provider: BotMeetingProvider;
  readonly baseUrl: string;
  readonly apiKey: string;
}): Effect.Effect<
  { readonly provider: BotMeetingProvider; readonly ok: boolean },
  BotMeetingClientError
> =>
  Effect.tryPromise({
    try: async () => {
      if (!input.apiKey.trim()) {
        throw new BotMeetingClientError({ message: "Paste your meeting bot API key first." });
      }
      const path = input.provider === "attendee" ? "/api/v1/bots?limit=1" : "/api/v1/bot/?limit=1";
      await meetingApiRequest({
        baseUrl: input.baseUrl,
        apiKey: input.apiKey,
        path,
        method: "GET",
      });
      return { provider: input.provider, ok: true };
    },
    catch: (cause) =>
      isBotMeetingClientError(cause)
        ? cause
        : new BotMeetingClientError({
            message: cause instanceof Error ? cause.message : "Could not verify meeting API key.",
            cause,
          }),
  });

export const createMeetingBot = (input: {
  readonly provider: BotMeetingProvider;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly meetingUrl: string;
  readonly botName: string;
  readonly entryMessage?: string | null;
}): Effect.Effect<{ readonly externalBotId: string }, BotMeetingClientError> =>
  Effect.tryPromise({
    try: async () => {
      const greeting = input.entryMessage?.trim() || "";
      const raw =
        input.provider === "attendee"
          ? await meetingApiRequest({
              baseUrl: input.baseUrl,
              apiKey: input.apiKey,
              path: "/api/v1/bots",
              method: "POST",
              body: {
                meeting_url: input.meetingUrl,
                bot_name: input.botName,
                ...(greeting ? { join_message: greeting } : {}),
              },
            })
          : await meetingApiRequest({
              baseUrl: input.baseUrl,
              apiKey: input.apiKey,
              path: "/api/v1/bot/",
              method: "POST",
              body: {
                meeting_url: input.meetingUrl,
                bot_name: input.botName,
                recording_config: {
                  transcript: {
                    provider: {
                      recallai_streaming: {},
                    },
                  },
                },
                ...(greeting
                  ? {
                      chat: {
                        on_bot_join: {
                          send_to: "everyone",
                          message: greeting,
                        },
                      },
                    }
                  : {}),
              },
            });
      const id =
        raw && typeof raw === "object" && typeof (raw as Record<string, unknown>).id === "string"
          ? ((raw as Record<string, unknown>).id as string).trim()
          : "";
      if (!id) {
        throw new BotMeetingClientError({
          message: "Meeting API did not return a bot session ID.",
        });
      }
      return { externalBotId: id };
    },
    catch: (cause) =>
      isBotMeetingClientError(cause)
        ? cause
        : new BotMeetingClientError({
            message: cause instanceof Error ? cause.message : "Could not join Google Meet.",
            cause,
          }),
  });

export const leaveMeetingBot = (input: {
  readonly provider: BotMeetingProvider;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly externalBotId: string;
}): Effect.Effect<void, BotMeetingClientError> =>
  Effect.tryPromise({
    try: async () => {
      const id = encodeURIComponent(input.externalBotId);
      const path =
        input.provider === "attendee"
          ? `/api/v1/bots/${id}/leave`
          : `/api/v1/bot/${id}/leave_call/`;
      await meetingApiRequest({
        baseUrl: input.baseUrl,
        apiKey: input.apiKey,
        path,
        method: "POST",
        body: {},
      });
    },
    catch: (cause) =>
      isBotMeetingClientError(cause)
        ? cause
        : new BotMeetingClientError({
            message: cause instanceof Error ? cause.message : "Could not leave Google Meet.",
            cause,
          }),
  });

function extractRecallTranscriptUrl(botData: Record<string, unknown>): string | null {
  const recordings = Array.isArray(botData.recordings) ? botData.recordings : [];
  for (const recording of recordings) {
    if (!recording || typeof recording !== "object") continue;
    const shortcuts = (recording as Record<string, unknown>).media_shortcuts;
    if (!shortcuts || typeof shortcuts !== "object") continue;
    const transcript = (shortcuts as Record<string, unknown>).transcript;
    if (!transcript || typeof transcript !== "object") continue;
    const data = (transcript as Record<string, unknown>).data;
    if (
      data &&
      typeof data === "object" &&
      typeof (data as Record<string, unknown>).download_url === "string"
    ) {
      const url = ((data as Record<string, unknown>).download_url as string).trim();
      if (url) return url;
    }
  }
  return null;
}

async function pollRecallStatus(input: {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly externalBotId: string;
}): Promise<{
  readonly status: BotMeetingSessionStatus;
  readonly transcript?: string;
  readonly errorMessage?: string;
}> {
  const id = encodeURIComponent(input.externalBotId);
  const raw = await meetingApiRequest({
    baseUrl: input.baseUrl,
    apiKey: input.apiKey,
    path: `/api/v1/bot/${id}/`,
    method: "GET",
  });
  const data = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const changes = Array.isArray(data.status_changes)
    ? (data.status_changes as ReadonlyArray<Record<string, unknown>>)
    : [];
  const latest = changes.at(-1);
  const code = typeof latest?.code === "string" ? latest.code : "";
  const subCode = typeof latest?.sub_code === "string" ? latest.sub_code : "";

  if (code === "fatal" || code === "analysis_failed") {
    return {
      status: "failed",
      errorMessage: subCode ? `Meeting bot failed (${subCode}).` : "Meeting bot failed.",
    };
  }
  if (code === "done") {
    const downloadUrl = extractRecallTranscriptUrl(data);
    let transcript = "";
    if (downloadUrl) {
      transcript = await downloadPresignedTranscript(downloadUrl);
    } else {
      try {
        const legacy = await meetingApiRequest({
          baseUrl: input.baseUrl,
          apiKey: input.apiKey,
          path: `/api/v1/bot/${id}/transcript/`,
          method: "GET",
        });
        transcript = formatTranscriptPayload(legacy);
      } catch {
        transcript = "";
      }
    }
    return { status: "completed", transcript };
  }
  if (code === "call_ended" || code === "recording_done" || code === "analysis_done") {
    return { status: "processing" };
  }
  if (code === "in_call_recording" || code === "in_call_not_recording") {
    return { status: "in_call" };
  }
  return { status: "joining" };
}

async function pollAttendeeStatus(input: {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly externalBotId: string;
}): Promise<{
  readonly status: BotMeetingSessionStatus;
  readonly transcript?: string;
  readonly errorMessage?: string;
}> {
  const id = encodeURIComponent(input.externalBotId);
  const raw = await meetingApiRequest({
    baseUrl: input.baseUrl,
    apiKey: input.apiKey,
    path: `/api/v1/bots/${id}`,
    method: "GET",
  });
  const data = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const state = typeof data.state === "string" ? data.state : "";
  const transcriptionState =
    typeof data.transcription_state === "string" ? data.transcription_state : "";

  if (state === "fatal_error") {
    return { status: "failed", errorMessage: "Attendee bot encountered a fatal error." };
  }
  if (state === "ended") {
    if (transcriptionState === "in_progress") {
      return { status: "processing" };
    }
    let transcript = "";
    try {
      const rawTranscript = await meetingApiRequest({
        baseUrl: input.baseUrl,
        apiKey: input.apiKey,
        path: `/api/v1/bots/${id}/transcript`,
        method: "GET",
      });
      transcript = formatTranscriptPayload(rawTranscript);
    } catch {
      transcript = "";
    }
    return { status: "completed", transcript };
  }
  if (state === "post_processing" || state === "leaving") {
    return { status: "processing" };
  }
  if (state === "joined_recording" || state === "joined_not_recording") {
    return { status: "in_call" };
  }
  return { status: "joining" };
}

export const pollMeetingBotStatus = (input: {
  readonly provider: BotMeetingProvider;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly externalBotId: string;
}): Effect.Effect<
  {
    readonly status: BotMeetingSessionStatus;
    readonly transcript?: string;
    readonly errorMessage?: string;
  },
  BotMeetingClientError
> =>
  Effect.tryPromise({
    try: () =>
      input.provider === "attendee" ? pollAttendeeStatus(input) : pollRecallStatus(input),
    catch: (cause) =>
      isBotMeetingClientError(cause)
        ? cause
        : new BotMeetingClientError({
            message: cause instanceof Error ? cause.message : "Could not poll meeting status.",
            cause,
          }),
  });
