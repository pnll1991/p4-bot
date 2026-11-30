// @effect-diagnostics-next-line nodeBuiltinImport:off -- Local HTTP fixture server for Recall.ai and Attendee API tests.
import * as NodeHttp from "node:http";
import { afterEach, describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import {
  createMeetingBot,
  extractGoogleMeetCodesFromTitles,
  formatTranscriptPayload,
  leaveMeetingBot,
  parseGoogleMeetUrl,
  pollMeetingBotStatus,
  testMeetingProviderConnection,
} from "./BotMeetingClient.ts";

describe("BotMeetingClient", () => {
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
            req.on("end", () => handler(req, Buffer.concat(chunks).toString("utf8"), res));
          });
          servers.push(server);
          server.listen(0, "127.0.0.1", () => {
            const addr = server.address();
            if (addr && typeof addr === "object") resolve(`http://127.0.0.1:${addr.port}`);
          });
        }),
    );

  it("parses Google Meet URLs, bare codes, and Linux browser window titles", () => {
    expect(parseGoogleMeetUrl("abc-defg-hij")).toEqual({
      meetCode: "abc-defg-hij",
      meetingUrl: "https://meet.google.com/abc-defg-hij",
    });
    expect(parseGoogleMeetUrl("https://meet.google.com/XYZ-abcd-efg?authuser=0")).toEqual({
      meetCode: "xyz-abcd-efg",
      meetingUrl: "https://meet.google.com/xyz-abcd-efg",
    });
    expect(() => parseGoogleMeetUrl("https://zoom.us/j/123")).toThrow();

    expect(
      extractGoogleMeetCodesFromTitles([
        "Inbox - Gmail - Chromium",
        "Meet - abc-defg-hij - Chromium",
        "Google Meet – qwe-rtyu-iop",
        "Meet - abc-defg-hij - Chromium",
        "unrelated git hash abc-1234-xyz",
      ]),
    ).toEqual(["abc-defg-hij", "qwe-rtyu-iop"]);
  });

  it("formats both Recall.ai and Attendee transcript payloads cleanly", () => {
    const recallText = formatTranscriptPayload([
      { participant: { name: "Paolo" }, words: [{ text: "Let's" }, { text: "ship" }] },
      { participant: { name: "Paolo" }, words: [{ text: "today." }] },
      { participant: { name: "Ana" }, words: [{ text: "Sounds" }, { text: "good!" }] },
    ]);
    expect(recallText).toBe("Paolo: Let's ship today.\nAna: Sounds good!");

    const attendeeText = formatTranscriptPayload([
      { speaker_name: "Paolo", transcription: { transcript: "Review PR #42" } },
      { speaker_name: "Ana", transcription: { transcript: "On it." } },
    ]);
    expect(attendeeText).toBe("Paolo: Review PR #42\nAna: On it.");
  });

  it.effect(
    "joins, polls transcript without auth header on presigned URL, and leaves on Recall.ai",
    () =>
      Effect.gen(function* () {
        const seenAuthOnDownload: Array<string | undefined> = [];
        let baseUrl = "";
        baseUrl = yield* startServer((req, body, res) => {
          if (req.url === "/presigned-transcript.json") {
            seenAuthOnDownload.push(req.headers.authorization);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify([
                { participant: { name: "Paolo" }, words: [{ text: "Ship" }, { text: "Meet" }] },
              ]),
            );
            return;
          }
          expect(req.headers.authorization).toBe("Token recall_secret");
          if (req.method === "GET" && req.url === "/api/v1/bot/?limit=1") {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ results: [] }));
            return;
          }
          if (req.method === "POST" && req.url === "/api/v1/bot/") {
            const parsed = JSON.parse(body) as { meeting_url: string; bot_name: string };
            expect(parsed.meeting_url).toBe("https://meet.google.com/abc-defg-hij");
            expect(parsed.bot_name).toBe("Notes Bot");
            res.writeHead(201, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ id: "rec_123" }));
            return;
          }
          if (req.method === "GET" && req.url === "/api/v1/bot/rec_123/") {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                id: "rec_123",
                status_changes: [{ code: "in_call_recording" }, { code: "done" }],
                recordings: [
                  {
                    media_shortcuts: {
                      transcript: {
                        data: { download_url: `${baseUrl}/presigned-transcript.json` },
                      },
                    },
                  },
                ],
              }),
            );
            return;
          }
          if (req.method === "POST" && req.url === "/api/v1/bot/rec_123/leave_call/") {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true }));
            return;
          }
          res.writeHead(404);
          res.end();
        });

        const tested = yield* testMeetingProviderConnection({
          provider: "recall",
          baseUrl,
          apiKey: "recall_secret",
        });
        expect(tested).toEqual({ provider: "recall", ok: true });

        const joined = yield* createMeetingBot({
          provider: "recall",
          baseUrl,
          apiKey: "recall_secret",
          meetingUrl: "https://meet.google.com/abc-defg-hij",
          botName: "Notes Bot",
        });
        expect(joined).toEqual({ externalBotId: "rec_123" });

        const polled = yield* pollMeetingBotStatus({
          provider: "recall",
          baseUrl,
          apiKey: "recall_secret",
          externalBotId: "rec_123",
        });
        expect(polled).toEqual({ status: "completed", transcript: "Paolo: Ship Meet" });
        expect(seenAuthOnDownload).toEqual([undefined]);

        yield* leaveMeetingBot({
          provider: "recall",
          baseUrl,
          apiKey: "recall_secret",
          externalBotId: "rec_123",
        });
      }),
  );

  it.effect("joins and fetches transcripts on Attendee open-source API", () =>
    Effect.gen(function* () {
      const baseUrl = yield* startServer((req, body, res) => {
        expect(req.headers.authorization).toBe("Token att_secret");
        if (req.method === "POST" && req.url === "/api/v1/bots") {
          const parsed = JSON.parse(body) as { meeting_url: string; bot_name: string };
          expect(parsed.bot_name).toBe("Standup Bot");
          res.writeHead(201, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ id: "att_99" }));
          return;
        }
        if (req.method === "GET" && req.url === "/api/v1/bots/att_99") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({ id: "att_99", state: "ended", transcription_state: "complete" }),
          );
          return;
        }
        if (req.method === "GET" && req.url === "/api/v1/bots/att_99/transcript") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify([
              { speaker_name: "Ana", transcription: { transcript: "Deploying tonight." } },
            ]),
          );
          return;
        }
        res.writeHead(404);
        res.end();
      });

      const joined = yield* createMeetingBot({
        provider: "attendee",
        baseUrl,
        apiKey: "att_secret",
        meetingUrl: "https://meet.google.com/abc-defg-hij",
        botName: "Standup Bot",
      });
      expect(joined).toEqual({ externalBotId: "att_99" });

      const polled = yield* pollMeetingBotStatus({
        provider: "attendee",
        baseUrl,
        apiKey: "att_secret",
        externalBotId: "att_99",
      });
      expect(polled).toEqual({ status: "completed", transcript: "Ana: Deploying tonight." });
    }),
  );
});
