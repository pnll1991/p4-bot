import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type {
  Bot,
  BotMeetingConfig,
  BotMeetingProvider,
  BotMeetingSessionStatus,
  EnvironmentId,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CheckIcon, ExternalLinkIcon, PhoneOffIcon, PlugIcon, VideoIcon } from "lucide-react";
import { useState } from "react";

import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Badge } from "../ui/badge";
import { Button, InlineButton } from "../ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Switch } from "../ui/switch";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { reportBotFailure } from "./botActions";
import { BotField } from "./BotModelFields";

const RECALL_DEFAULT_URL = "https://us-west-2.recall.ai";
const ATTENDEE_DEFAULT_URL = "https://app.attendee.dev";
const RECALL_KEYS_URL = "https://us-west-2.recall.ai/dashboard/api-keys";
const ATTENDEE_GITHUB_URL = "https://github.com/attendee-labs/attendee";

const PROVIDER_LABELS = {
  recall: "Recall.ai",
  attendee: "Attendee",
} as const;

export function formatMeetingProviderLabel(provider: BotMeetingProvider): string {
  return PROVIDER_LABELS[provider];
}

export function formatMeetingStatusLabel(
  status: BotMeetingSessionStatus,
  gt: ReturnType<typeof useGT>,
): string {
  switch (status) {
    case "joining":
      return gt("Joining");
    case "in_call":
      return gt("In call");
    case "processing":
      return gt("Transcribing");
    case "completed":
      return gt("Summarized");
    case "left":
      return gt("Left");
    case "failed":
      return gt("Failed");
  }
}

interface BotMeetDialogProps {
  readonly environmentId: EnvironmentId;
  readonly bot: Bot;
  readonly meetingConfig: BotMeetingConfig | undefined;
  readonly onClose: () => void;
}

export function BotMeetDialog({ environmentId, bot, meetingConfig, onClose }: BotMeetDialogProps) {
  const gt = useGT();
  const existingChannel = bot.meeting;
  const initialProvider: BotMeetingProvider = meetingConfig?.provider ?? "recall";

  const [provider, setProvider] = useState<BotMeetingProvider>(initialProvider);
  const [baseUrl, setBaseUrl] = useState(
    meetingConfig?.baseUrl ??
      (initialProvider === "attendee" ? ATTENDEE_DEFAULT_URL : RECALL_DEFAULT_URL),
  );
  const [apiKey, setApiKey] = useState("");
  const [clearApiKey, setClearApiKey] = useState(false);

  const [enabled, setEnabled] = useState(existingChannel?.enabled ?? true);
  const [autoJoinDesktop, setAutoJoinDesktop] = useState(existingChannel?.autoJoinDesktop ?? true);
  const [displayName, setDisplayName] = useState(existingChannel?.displayName ?? "");
  const [entryMessage, setEntryMessage] = useState(existingChannel?.entryMessage ?? "");

  const [joinUrl, setJoinUrl] = useState("");
  const [joining, setJoining] = useState(false);
  const [leavingId, setLeavingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<
    { readonly ok: true } | { readonly ok: false; readonly message: string } | null
  >(null);

  const setMeetingConfig = useAtomCommand(serverEnvironment.setBotMeetingConfig, {
    label: "bot meet config save",
  });
  const testMeetingConfig = useAtomCommand(serverEnvironment.testBotMeetingConfig, {
    label: "bot meet config test",
  });
  const setMeetingChannel = useAtomCommand(serverEnvironment.setBotMeetingChannel, {
    label: "bot meet channel save",
  });
  const joinMeeting = useAtomCommand(serverEnvironment.joinBotMeeting, {
    label: "bot meet join",
  });
  const leaveMeeting = useAtomCommand(serverEnvironment.leaveBotMeeting, {
    label: "bot meet leave",
  });

  const isConfigured = Boolean(meetingConfig?.configured && !clearApiKey);
  const canTest = (isConfigured || apiKey.trim().length > 0) && !testing && !saving;
  const sessions = existingChannel?.recentSessions ?? [];

  const switchProvider = (next: BotMeetingProvider) => {
    setProvider(next);
    setTestResult(null);
    if (!baseUrl.trim() || baseUrl === RECALL_DEFAULT_URL || baseUrl === ATTENDEE_DEFAULT_URL) {
      setBaseUrl(next === "attendee" ? ATTENDEE_DEFAULT_URL : RECALL_DEFAULT_URL);
    }
  };

  const runTest = async () => {
    if (!canTest) return;
    setTesting(true);
    setTestResult(null);
    const trimmedKey = apiKey.trim();
    const result = await testMeetingConfig({
      environmentId,
      input: {
        provider,
        baseUrl:
          baseUrl.trim() || (provider === "attendee" ? ATTENDEE_DEFAULT_URL : RECALL_DEFAULT_URL),
        ...(clearApiKey ? { apiKey: null } : trimmedKey ? { apiKey: trimmedKey } : {}),
      },
    });
    setTesting(false);
    if (result._tag === "Success") {
      setTestResult({ ok: true });
      return;
    }
    if (!isAtomCommandInterrupted(result)) {
      const failure = squashAtomCommandFailure(result);
      setTestResult({
        ok: false,
        message: failure instanceof Error ? failure.message : String(failure),
      });
    }
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    const trimmedKey = apiKey.trim();
    const nextUrl =
      baseUrl.trim() || (provider === "attendee" ? ATTENDEE_DEFAULT_URL : RECALL_DEFAULT_URL);
    const configChanged =
      clearApiKey ||
      trimmedKey.length > 0 ||
      provider !== (meetingConfig?.provider ?? "recall") ||
      nextUrl !== (meetingConfig?.baseUrl ?? RECALL_DEFAULT_URL);

    if (configChanged) {
      const configResult = await setMeetingConfig({
        environmentId,
        input: {
          provider,
          baseUrl: nextUrl,
          ...(clearApiKey ? { apiKey: null } : trimmedKey ? { apiKey: trimmedKey } : {}),
        },
      });
      if (configResult._tag === "Failure") {
        setSaving(false);
        if (!isAtomCommandInterrupted(configResult)) {
          reportBotFailure(
            gt("Could not save Google Meet API settings"),
            squashAtomCommandFailure(configResult),
          );
        }
        return;
      }
    }

    const channelResult = await setMeetingChannel({
      environmentId,
      input: {
        botId: bot.id,
        enabled,
        autoJoinDesktop,
        displayName: displayName.trim() || null,
        entryMessage: entryMessage.trim() || null,
      },
    });
    setSaving(false);
    if (channelResult._tag === "Failure") {
      if (!isAtomCommandInterrupted(channelResult)) {
        reportBotFailure(
          gt("Could not save Google Meet settings"),
          squashAtomCommandFailure(channelResult),
        );
      }
      return;
    }
    onClose();
  };

  const handleJoinNow = async () => {
    if (joining || !joinUrl.trim()) return;
    setJoining(true);
    const result = await joinMeeting({
      environmentId,
      input: { botId: bot.id, meetingUrl: joinUrl.trim() },
    });
    setJoining(false);
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        reportBotFailure(gt("Could not join Google Meet"), squashAtomCommandFailure(result));
      }
      return;
    }
    setJoinUrl("");
  };

  const handleLeave = async (sessionId: string) => {
    if (leavingId !== null) return;
    setLeavingId(sessionId);
    const result = await leaveMeeting({
      environmentId,
      input: { botId: bot.id, sessionId },
    });
    setLeavingId(null);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      reportBotFailure(gt("Could not leave Google Meet"), squashAtomCommandFailure(result));
    }
  };

  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open && !saving && !joining) onClose();
      }}
    >
      <DialogPopup className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            <T>Google Meet</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              Let this bot join Google Meet calls as a participant, transcribe speakers, and wake up
              with a summary and action items when the call ends.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="min-w-0 space-y-5">
            <fieldset disabled={saving} className="min-w-0 space-y-4">
              <details
                open={!isConfigured}
                className="rounded-lg border border-border/70 px-3.5 py-2.5"
              >
                <summary className="cursor-pointer select-none text-xs font-medium text-foreground">
                  {isConfigured
                    ? gt("Meeting bot API · {provider} connected", {
                        provider: PROVIDER_LABELS[provider],
                      })
                    : gt("Meeting bot API (shared across all bots)")}
                </summary>
                <div className="mt-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      <T>Provider</T>
                    </span>
                    <ToggleGroup
                      aria-label={gt("Meeting bot provider")}
                      value={[provider]}
                      onValueChange={(values) => {
                        const next = values[0] as BotMeetingProvider | undefined;
                        if (next === "recall" || next === "attendee") switchProvider(next);
                      }}
                    >
                      <Toggle value="recall">{PROVIDER_LABELS.recall}</Toggle>
                      <Toggle value="attendee">{PROVIDER_LABELS.attendee}</Toggle>
                    </ToggleGroup>
                  </div>

                  <BotField label={gt("API base URL")} htmlFor="bot-meet-url">
                    <Input
                      id="bot-meet-url"
                      maxLength={1024}
                      placeholder={
                        provider === "attendee" ? ATTENDEE_DEFAULT_URL : RECALL_DEFAULT_URL
                      }
                      value={baseUrl}
                      onChange={(event) => {
                        setBaseUrl(event.target.value);
                        setTestResult(null);
                      }}
                    />
                  </BotField>

                  <BotField label={gt("API key")} htmlFor="bot-meet-key">
                    <Input
                      id="bot-meet-key"
                      type="password"
                      autoComplete="off"
                      maxLength={4096}
                      placeholder={
                        isConfigured ? gt("Saved. Leave blank to keep.") : gt("Paste API key")
                      }
                      value={apiKey}
                      onChange={(event) => {
                        setApiKey(event.target.value);
                        setClearApiKey(false);
                        setTestResult(null);
                      }}
                    />
                    <p className="text-xs text-muted-foreground">
                      <InlineButton
                        render={
                          <a href={RECALL_KEYS_URL} target="_blank" rel="noreferrer noopener" />
                        }
                      >
                        <T>Recall.ai API keys</T>
                        <ExternalLinkIcon aria-hidden className="size-3" />
                      </InlineButton>{" "}
                      ·{" "}
                      <InlineButton
                        render={
                          <a href={ATTENDEE_GITHUB_URL} target="_blank" rel="noreferrer noopener" />
                        }
                      >
                        <T>Attendee (open-source self-hosted)</T>
                        <ExternalLinkIcon aria-hidden className="size-3" />
                      </InlineButton>
                    </p>
                    {isConfigured && !apiKey ? (
                      <button
                        type="button"
                        onClick={() => setClearApiKey(true)}
                        className="cursor-pointer text-xs text-muted-foreground underline-offset-2 hover:text-destructive hover:underline"
                      >
                        <T>Remove saved key</T>
                      </button>
                    ) : null}
                  </BotField>

                  {testResult ? (
                    <p
                      role="status"
                      className={
                        testResult.ok
                          ? "flex items-center gap-1.5 text-xs text-muted-foreground"
                          : "text-xs text-destructive"
                      }
                    >
                      {testResult.ok ? (
                        <>
                          <CheckIcon className="size-3.5 shrink-0 text-success" />
                          <span>
                            {gt("Connected to {provider}", {
                              provider: PROVIDER_LABELS[provider],
                            })}
                          </span>
                        </>
                      ) : (
                        testResult.message
                      )}
                    </p>
                  ) : null}
                </div>
              </details>

              <div className="flex items-center justify-between gap-4 rounded-lg border border-border/70 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-foreground">
                    <T>Auto-join when I open Google Meet on this PC</T>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    <T>
                      Detects open Google Meet tabs on Linux (Hyprland, Sway, X11) and sends this
                      bot automatically.
                    </T>
                  </p>
                </div>
                <Switch
                  checked={autoJoinDesktop}
                  aria-label={gt("Auto-join when I open Google Meet on this PC")}
                  onCheckedChange={setAutoJoinDesktop}
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-lg border border-border/70 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-foreground">
                    <T>Enable Google Meet for this bot</T>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    <T>Pause Google Meet auto-join without removing your settings.</T>
                  </p>
                </div>
                <Switch
                  checked={enabled}
                  aria-label={gt("Enable Google Meet for this bot")}
                  onCheckedChange={setEnabled}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <BotField label={gt("Display name in call")} htmlFor="bot-meet-display-name">
                  <Input
                    id="bot-meet-display-name"
                    maxLength={64}
                    placeholder={bot.name}
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                  />
                </BotField>
                <BotField label={gt("Greeting in Meet chat")} htmlFor="bot-meet-greeting">
                  <Input
                    id="bot-meet-greeting"
                    maxLength={300}
                    placeholder={gt("Optional message on join")}
                    value={entryMessage}
                    onChange={(event) => setEntryMessage(event.target.value)}
                  />
                </BotField>
              </div>
            </fieldset>

            {isConfigured ? (
              <div className="space-y-3 border-t border-border pt-4">
                <BotField label={gt("Join a Google Meet right now")} htmlFor="bot-meet-join-now">
                  <div className="flex items-center gap-2">
                    <Input
                      id="bot-meet-join-now"
                      maxLength={1024}
                      placeholder={gt("https://meet.google.com/abc-defg-hij or abc-defg-hij")}
                      value={joinUrl}
                      onChange={(event) => setJoinUrl(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && joinUrl.trim()) {
                          event.preventDefault();
                          void handleJoinNow();
                        }
                      }}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={joining || !joinUrl.trim()}
                      onClick={() => void handleJoinNow()}
                    >
                      <VideoIcon />
                      {joining ? gt("Joining…") : gt("Join call")}
                    </Button>
                  </div>
                </BotField>

                {sessions.length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground">
                      <T>Recent meetings</T>
                    </p>
                    <ul className="divide-y divide-border/70 rounded-lg border border-border bg-card dark:bg-card/50">
                      {sessions.map((session) => {
                        const isActive =
                          session.status === "joining" ||
                          session.status === "in_call" ||
                          session.status === "processing";
                        return (
                          <li
                            key={session.id}
                            className="flex items-center gap-3 px-3.5 py-2 text-xs"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-foreground">
                                  {session.meetCode}
                                </span>
                                <Badge variant="outline">
                                  {formatMeetingStatusLabel(session.status, gt)}
                                </Badge>
                                <span className="text-muted-foreground">
                                  {session.trigger === "desktop" ? gt("Auto") : gt("Manual")}
                                </span>
                              </div>
                              {session.errorMessage ? (
                                <p className="truncate text-destructive">{session.errorMessage}</p>
                              ) : null}
                            </div>
                            {isActive ? (
                              <Button
                                size="xs"
                                variant="outline"
                                disabled={leavingId !== null}
                                onClick={() => void handleLeave(session.id)}
                              >
                                <PhoneOffIcon />
                                {leavingId === session.id ? gt("Leaving…") : gt("Leave")}
                              </Button>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </DialogPanel>
        <DialogFooter className="sm:justify-between">
          <Button size="sm" variant="outline" disabled={!canTest} onClick={() => void runTest()}>
            <PlugIcon />
            {testing ? gt("Testing…") : gt("Test API")}
          </Button>
          <div className="flex items-center gap-2">
            <DialogClose render={<Button variant="outline" size="sm" disabled={saving} />}>
              <T>Close</T>
            </DialogClose>
            <Button size="sm" disabled={saving} onClick={() => void save()}>
              <T>Save</T>
            </Button>
          </div>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
