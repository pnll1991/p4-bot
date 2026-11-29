import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { BotComposioApp, BotComposioConfig, EnvironmentId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CheckIcon, ExternalLinkIcon, PlugIcon, RefreshCwIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { requestConfirmDialog } from "../../confirmDialog";
import { cn } from "../../lib/utils";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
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
import { reportBotFailure } from "./botActions";
import { BotField } from "./BotModelFields";

const COMPOSIO_DEFAULT_URL = "https://connect.composio.dev/mcp";
const COMPOSIO_API_KEYS_URL = "https://dashboard.composio.dev/~/settings";
const COMPOSIO_CONNECT_URL = "https://connect.composio.dev";

// oxlint-disable t3code/no-untranslated-copy -- Third-party app brand names.
const POPULAR_COMPOSIO_APPS: ReadonlyArray<{ readonly slug: string; readonly label: string }> = [
  { slug: "gmail", label: "Gmail" },
  { slug: "googlecalendar", label: "Google Calendar" },
  { slug: "slack", label: "Slack" },
  { slug: "github", label: "GitHub" },
  { slug: "notion", label: "Notion" },
  { slug: "linear", label: "Linear" },
  { slug: "googledrive", label: "Google Drive" },
  { slug: "discord", label: "Discord" },
];
// oxlint-enable t3code/no-untranslated-copy

export function formatComposioToolkitLabel(slug: string): string {
  const known = POPULAR_COMPOSIO_APPS.find((app) => app.slug === slug.toLowerCase());
  if (known) return known.label;
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

interface BotComposioConfigDialogProps {
  readonly environmentId: EnvironmentId;
  readonly config: BotComposioConfig | undefined;
  readonly onClose: () => void;
  readonly onSaved?: (config: BotComposioConfig) => void;
}

export function BotComposioConfigDialog({
  environmentId,
  config,
  onClose,
  onSaved,
}: BotComposioConfigDialogProps) {
  const gt = useGT();
  const [apiKey, setApiKey] = useState("");
  const [clearKey, setClearKey] = useState(false);
  const [url, setUrl] = useState(config?.url ?? COMPOSIO_DEFAULT_URL);
  const [authHeaderName, setAuthHeaderName] = useState(config?.authHeaderName ?? "");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<
    | { readonly ok: true; readonly count: number; readonly sample: ReadonlyArray<string> }
    | { readonly ok: false; readonly message: string }
    | null
  >(null);

  const [apps, setApps] = useState<ReadonlyArray<BotComposioApp>>([]);
  const [appsSupported, setAppsSupported] = useState(config?.supportsAppManagement ?? false);
  const [loadingApps, setLoadingApps] = useState(false);
  const [connectingSlug, setConnectingSlug] = useState<string | null>(null);
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);
  const [customSlug, setCustomSlug] = useState("");

  const setComposioConfig = useAtomCommand(serverEnvironment.setBotComposioConfig, {
    label: "bot composio save",
  });
  const testMcpServer = useAtomCommand(serverEnvironment.testBotMcpServer, {
    label: "bot composio test",
  });
  const listApps = useAtomCommand(serverEnvironment.listBotComposioApps, {
    label: "bot composio list apps",
  });
  const connectApp = useAtomCommand(serverEnvironment.connectBotComposioApp, {
    label: "bot composio connect app",
  });
  const disconnectApp = useAtomCommand(serverEnvironment.disconnectBotComposioApp, {
    label: "bot composio disconnect app",
  });

  const isConfigured = Boolean(config?.configured && !clearKey);

  const refreshApps = async () => {
    setLoadingApps(true);
    const result = await listApps({ environmentId, input: {} });
    setLoadingApps(false);
    if (result._tag === "Success") {
      setAppsSupported(result.value.supported);
      setApps(result.value.apps);
      return;
    }
    if (!isAtomCommandInterrupted(result)) {
      reportBotFailure(gt("Could not load Composio apps"), squashAtomCommandFailure(result));
    }
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Fetch connected Composio apps from external server when dialog opens with an active key.
  useEffect(() => {
    if (!config?.configured || !config.supportsAppManagement) return;
    let cancelled = false;
    void listApps({ environmentId, input: {} }).then((result) => {
      if (cancelled) return;
      if (result._tag === "Success") {
        setAppsSupported(result.value.supported);
        setApps(result.value.apps);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [config?.configured, config?.supportsAppManagement, environmentId, listApps]);

  const runTest = async () => {
    if (testing || saving) return;
    setTesting(true);
    setTestResult(null);
    const trimmedKey = apiKey.trim();
    const result = await testMcpServer({
      environmentId,
      input: {
        useSharedComposio: !clearKey,
        kind: "composio",
        url: url.trim() || COMPOSIO_DEFAULT_URL,
        authHeaderName: authHeaderName.trim() || null,
        ...(clearKey ? { authToken: null } : trimmedKey ? { authToken: trimmedKey } : {}),
      },
    });
    setTesting(false);
    if (result._tag === "Success") {
      setTestResult({
        ok: true,
        count: result.value.toolCount,
        sample: result.value.toolNames.slice(0, 4),
      });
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
    const result = await setComposioConfig({
      environmentId,
      input: {
        url: url.trim() || COMPOSIO_DEFAULT_URL,
        authHeaderName: authHeaderName.trim() || null,
        ...(clearKey ? { apiKey: null } : trimmedKey ? { apiKey: trimmedKey } : {}),
      },
    });
    setSaving(false);
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        reportBotFailure(gt("Could not save Composio settings"), squashAtomCommandFailure(result));
      }
      return;
    }
    setApiKey("");
    setClearKey(false);
    setAppsSupported(result.value.supportsAppManagement);
    onSaved?.(result.value);
    if (result.value.configured && result.value.supportsAppManagement) {
      void refreshApps();
    } else {
      setApps([]);
    }
  };

  const handleConnect = async (rawSlug: string) => {
    const slug = rawSlug.trim().toLowerCase();
    if (!slug || connectingSlug !== null) return;
    setConnectingSlug(slug);
    const result = await connectApp({ environmentId, input: { toolkit: slug } });
    setConnectingSlug(null);
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        reportBotFailure(gt("Could not connect app"), squashAtomCommandFailure(result));
      }
      return;
    }
    setCustomSlug("");
    window.open(result.value.redirectUrl, "_blank", "noopener,noreferrer");
  };

  const handleDisconnect = async (app: BotComposioApp) => {
    const accountId = app.connectedAccountId;
    if (!accountId || disconnectingId !== null) return;
    const label = formatComposioToolkitLabel(app.slug);
    const message = `${gt('Disconnect "{app}"?', { app: label })}\n${gt("Bots will lose access until you authorize it again.")}`;
    const confirmed =
      (await requestConfirmDialog(message, { variant: "destructive" })) ?? window.confirm(message);
    if (!confirmed) return;
    setDisconnectingId(accountId);
    const result = await disconnectApp({
      environmentId,
      input: { connectedAccountId: accountId },
    });
    setDisconnectingId(null);
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        reportBotFailure(gt("Could not disconnect app"), squashAtomCommandFailure(result));
      }
      return;
    }
    await refreshApps();
  };

  const hasChanges =
    clearKey ||
    apiKey.trim().length > 0 ||
    (url.trim() || COMPOSIO_DEFAULT_URL) !== (config?.url ?? COMPOSIO_DEFAULT_URL) ||
    (authHeaderName.trim() || "") !== (config?.authHeaderName ?? "");

  const activeSlugs = new Set(apps.filter((app) => app.isActive).map((app) => app.slug));

  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogPopup className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            <T>Composio</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              Save your Composio API key once and enable it on any bot. Connect apps below so your
              bots can use Gmail, Slack, GitHub, and more.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="min-w-0 space-y-5">
            <fieldset disabled={saving} className="min-w-0 space-y-3">
              <BotField label={gt("API key")} htmlFor="bot-composio-key">
                <Input
                  id="bot-composio-key"
                  type="password"
                  autoComplete="off"
                  maxLength={4096}
                  placeholder={
                    isConfigured
                      ? gt("Saved. Leave blank to keep.")
                      : // oxlint-disable-next-line t3code/no-untranslated-copy -- key prefix example
                        "ak_... / ck_..."
                  }
                  value={apiKey}
                  onChange={(event) => {
                    setApiKey(event.target.value);
                    setClearKey(false);
                    setTestResult(null);
                  }}
                />
                <p className="text-xs text-muted-foreground">
                  <T>
                    Use a Project API key (ak_...) to manage and connect apps here, or a Consumer
                    key (ck_...).
                  </T>{" "}
                  <InlineButton
                    render={
                      <a href={COMPOSIO_API_KEYS_URL} target="_blank" rel="noreferrer noopener" />
                    }
                  >
                    <T>Get API key</T>
                    <ExternalLinkIcon aria-hidden className="size-3" />
                  </InlineButton>{" "}
                  ·{" "}
                  <InlineButton
                    render={
                      <a href={COMPOSIO_CONNECT_URL} target="_blank" rel="noreferrer noopener" />
                    }
                  >
                    <T>Composio Connect</T>
                    <ExternalLinkIcon aria-hidden className="size-3" />
                  </InlineButton>
                </p>
                {isConfigured && !apiKey ? (
                  <button
                    type="button"
                    onClick={() => setClearKey(true)}
                    className="cursor-pointer text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                  >
                    <T>Remove saved key</T>
                  </button>
                ) : null}
              </BotField>

              <details className="rounded-lg border border-border/70 px-3.5 py-2.5 text-xs">
                <summary className="cursor-pointer select-none font-medium text-muted-foreground hover:text-foreground">
                  <T>Advanced endpoint settings</T>
                </summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_10rem]">
                  <BotField label={gt("MCP URL")} htmlFor="bot-composio-url">
                    <Input
                      id="bot-composio-url"
                      maxLength={1024}
                      placeholder={COMPOSIO_DEFAULT_URL}
                      value={url}
                      onChange={(event) => {
                        setUrl(event.target.value);
                        setTestResult(null);
                      }}
                    />
                  </BotField>
                  <BotField label={gt("Auth header")} htmlFor="bot-composio-header">
                    <Input
                      id="bot-composio-header"
                      maxLength={64}
                      placeholder={gt("Auto")}
                      value={authHeaderName}
                      onChange={(event) => setAuthHeaderName(event.target.value)}
                    />
                  </BotField>
                </div>
              </details>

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
                        {testResult.sample.length > 0
                          ? gt("Connected · {count} tools ({sample})", {
                              count: testResult.count,
                              sample: testResult.sample.join(", "),
                            })
                          : gt("Connected · {count} tools", { count: testResult.count })}
                      </span>
                    </>
                  ) : (
                    testResult.message
                  )}
                </p>
              ) : null}
            </fieldset>

            {isConfigured && appsSupported ? (
              <div className="space-y-3 border-t border-border pt-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold text-foreground">
                      <T>Connected apps</T>
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      <T>Authorize apps in your browser, then refresh to see them active.</T>
                    </p>
                  </div>
                  <Button
                    size="xs"
                    variant="ghost-muted"
                    disabled={loadingApps}
                    onClick={() => void refreshApps()}
                  >
                    <RefreshCwIcon className={cn(loadingApps && "animate-spin")} />
                    <T>Refresh</T>
                  </Button>
                </div>

                {apps.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {apps.map((app) => {
                      const label = formatComposioToolkitLabel(app.slug);
                      const isRemoving =
                        app.connectedAccountId !== undefined &&
                        disconnectingId === app.connectedAccountId;
                      return (
                        <span
                          key={app.slug}
                          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-xs text-foreground"
                        >
                          <span
                            aria-hidden
                            className={cn(
                              "size-1.5 rounded-full",
                              app.isActive ? "bg-success" : "bg-warning",
                            )}
                          />
                          <span>{label}</span>
                          {app.connectedAccountId ? (
                            <button
                              type="button"
                              disabled={disconnectingId !== null}
                              aria-label={gt("Disconnect {app}", { app: label })}
                              onClick={() => void handleDisconnect(app)}
                              className="ms-0.5 inline-flex size-4 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-destructive focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-50"
                            >
                              <XIcon className={cn("size-3", isRemoving && "animate-pulse")} />
                            </button>
                          ) : null}
                        </span>
                      );
                    })}
                  </div>
                ) : !loadingApps ? (
                  <p className="text-xs text-muted-foreground">
                    <T>No apps connected yet. Pick one below to authorize it.</T>
                  </p>
                ) : null}

                <div className="flex flex-wrap gap-1.5">
                  {POPULAR_COMPOSIO_APPS.filter((app) => !activeSlugs.has(app.slug)).map((app) => (
                    <Button
                      key={app.slug}
                      size="xs"
                      variant="outline"
                      disabled={connectingSlug !== null}
                      onClick={() => void handleConnect(app.slug)}
                    >
                      {connectingSlug === app.slug ? gt("Opening…") : app.label}
                      <ExternalLinkIcon aria-hidden />
                    </Button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <Input
                    maxLength={64}
                    placeholder={gt("Other app slug (e.g. hubspot, jira, trello)")}
                    value={customSlug}
                    onChange={(event) => setCustomSlug(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && customSlug.trim()) {
                        event.preventDefault();
                        void handleConnect(customSlug);
                      }
                    }}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!customSlug.trim() || connectingSlug !== null}
                    onClick={() => void handleConnect(customSlug)}
                  >
                    <T>Connect</T>
                    <ExternalLinkIcon aria-hidden />
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </DialogPanel>
        <DialogFooter className="sm:justify-between">
          <Button
            size="sm"
            variant="outline"
            disabled={testing || saving || (!isConfigured && !apiKey.trim())}
            onClick={() => void runTest()}
          >
            <PlugIcon />
            {testing ? gt("Testing…") : gt("Test connection")}
          </Button>
          <div className="flex items-center gap-2">
            <DialogClose render={<Button variant="outline" size="sm" disabled={saving} />}>
              <T>Close</T>
            </DialogClose>
            <Button size="sm" disabled={saving || !hasChanges} onClick={() => void save()}>
              <T>Save</T>
            </Button>
          </div>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
