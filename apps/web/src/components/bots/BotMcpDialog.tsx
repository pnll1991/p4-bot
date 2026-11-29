import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type {
  BotId,
  BotMcpServer,
  BotMcpServerInput,
  BotMcpServerKind,
  EnvironmentId,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CheckIcon, ExternalLinkIcon, PlugIcon } from "lucide-react";
import { useState } from "react";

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
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { BotField } from "./BotModelFields";

const COMPOSIO_DEFAULT_URL = "https://connect.composio.dev/mcp";
const COMPOSIO_API_KEYS_URL = "https://dashboard.composio.dev/~/settings";
const COMPOSIO_CONNECT_URL = "https://connect.composio.dev";

// oxlint-disable t3code/no-untranslated-copy -- Third-party MCP service names and official endpoints.
const HTTP_MCP_PRESETS: ReadonlyArray<{
  readonly id: string;
  readonly label: string;
  readonly name: string;
  readonly url: string;
  readonly authHeaderName: string;
}> = [
  {
    id: "linear",
    label: "Linear",
    name: "Linear MCP",
    url: "https://mcp.linear.app/mcp",
    authHeaderName: "Authorization",
  },
  {
    id: "github",
    label: "GitHub",
    name: "GitHub MCP",
    url: "https://api.githubcopilot.com/mcp/",
    authHeaderName: "Authorization",
  },
  {
    id: "notion",
    label: "Notion",
    name: "Notion MCP",
    url: "https://mcp.notion.com/mcp",
    authHeaderName: "Authorization",
  },
  {
    id: "sentry",
    label: "Sentry",
    name: "Sentry MCP",
    url: "https://mcp.sentry.dev/mcp",
    authHeaderName: "Authorization",
  },
  {
    id: "stripe",
    label: "Stripe",
    name: "Stripe MCP",
    url: "https://mcp.stripe.com",
    authHeaderName: "Authorization",
  },
  {
    id: "supabase",
    label: "Supabase",
    name: "Supabase MCP",
    url: "https://mcp.supabase.com/mcp",
    authHeaderName: "Authorization",
  },
];
// oxlint-enable t3code/no-untranslated-copy

interface BotMcpDialogProps {
  readonly environmentId: EnvironmentId;
  readonly botId: BotId;
  readonly server: BotMcpServer | null;
  readonly saving: boolean;
  readonly onClose: () => void;
  readonly onSave: (server: BotMcpServerInput) => Promise<void>;
}

function makeServerId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24);
  const suffix = Math.random().toString(36).slice(2, 8);
  return `${slug || "mcp"}-${suffix}`;
}

export function BotMcpDialog({
  environmentId,
  botId,
  server,
  saving,
  onClose,
  onSave,
}: BotMcpDialogProps) {
  const gt = useGT();
  const [kind, setKind] = useState<BotMcpServerKind>(server?.kind ?? "composio");
  const [name, setName] = useState(server?.name ?? "Composio");
  const [url, setUrl] = useState(server?.url ?? COMPOSIO_DEFAULT_URL);
  const [authHeaderName, setAuthHeaderName] = useState(
    server?.authHeaderName ?? (server?.kind === "http" ? "Authorization" : ""),
  );
  const [authToken, setAuthToken] = useState("");
  const [clearToken, setClearToken] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<
    | { readonly ok: true; readonly count: number; readonly sample: ReadonlyArray<string> }
    | { readonly ok: false; readonly message: string }
    | null
  >(null);

  const testMcpServer = useAtomCommand(serverEnvironment.testBotMcpServer, {
    label: "bot mcp test",
  });

  const switchKind = (next: BotMcpServerKind) => {
    setKind(next);
    setTestResult(null);
    if (server !== null) return;
    if (next === "composio") {
      if (!name.trim() || name === "Custom MCP") setName("Composio");
      if (!url.trim()) setUrl(COMPOSIO_DEFAULT_URL);
      if (authHeaderName === "Authorization" || authHeaderName === "x-api-key") {
        setAuthHeaderName("");
      }
    } else {
      if (name === "Composio") setName("");
      if (url === COMPOSIO_DEFAULT_URL) setUrl("");
      if (
        !authHeaderName.trim() ||
        authHeaderName === "x-api-key" ||
        authHeaderName === "x-consumer-api-key"
      ) {
        setAuthHeaderName("Authorization");
      }
    }
  };

  const canSubmit = name.trim().length > 0 && url.trim().length > 0 && !saving;

  const runTest = async () => {
    if (testing || !url.trim()) return;
    setTesting(true);
    setTestResult(null);
    const trimmedToken = authToken.trim();
    const result = await testMcpServer({
      environmentId,
      input: {
        botId,
        ...(server === null ? {} : { serverId: server.id }),
        kind,
        url: url.trim(),
        authHeaderName: authHeaderName.trim() || null,
        ...(clearToken ? { authToken: null } : trimmedToken ? { authToken: trimmedToken } : {}),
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

  const submit = async () => {
    if (!canSubmit) return;
    const trimmedToken = authToken.trim();
    const payload: BotMcpServerInput = {
      id: server?.id ?? makeServerId(name),
      name: name.trim(),
      kind,
      url: url.trim(),
      authHeaderName: authHeaderName.trim() || null,
      ...(clearToken ? { authToken: null } : trimmedToken ? { authToken: trimmedToken } : {}),
      enabled: server?.enabled ?? true,
    };
    await onSave(payload);
  };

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
            {server === null ? gt("Add integration") : gt("Edit integration")}
          </DialogTitle>
          <DialogDescription>
            <T>
              Connect Composio or any Streamable HTTP MCP server so this bot can use external apps
              and tools.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                <T>Type</T>
              </span>
              <ToggleGroup
                aria-label={gt("Integration type")}
                value={[kind]}
                onValueChange={(values) => {
                  const next = values[0] as BotMcpServerKind | undefined;
                  if (next === "composio" || next === "http") switchKind(next);
                }}
              >
                <Toggle value="composio">
                  <T>Composio</T>
                </Toggle>
                <Toggle value="http">
                  <T>Custom MCP</T>
                </Toggle>
              </ToggleGroup>
            </div>

            {server === null && kind === "http" ? (
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  <T>Quick presets</T>
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {HTTP_MCP_PRESETS.map((preset) => {
                    const active = url.trim() === preset.url;
                    return (
                      <Button
                        key={preset.id}
                        size="xs"
                        variant={active ? "secondary" : "outline"}
                        onClick={() => {
                          setName(preset.name);
                          setUrl(preset.url);
                          setAuthHeaderName(preset.authHeaderName);
                          setTestResult(null);
                        }}
                      >
                        {preset.label}
                      </Button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <BotField label={gt("Name")} htmlFor="bot-mcp-name">
              <Input
                id="bot-mcp-name"
                autoFocus
                maxLength={64}
                placeholder={kind === "composio" ? gt("Composio") : gt("e.g. Linear MCP")}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </BotField>

            <BotField label={gt("MCP URL")} htmlFor="bot-mcp-url">
              <Input
                id="bot-mcp-url"
                maxLength={1024}
                placeholder={
                  kind === "composio" ? COMPOSIO_DEFAULT_URL : "https://mcp.example.com/mcp"
                }
                value={url}
                onChange={(event) => {
                  setUrl(event.target.value);
                  setTestResult(null);
                }}
              />
              {kind === "composio" ? (
                <p className="text-xs text-muted-foreground">
                  <T>
                    Paste a Consumer key (ck_...) or Project API key (ak_...). Project keys open a
                    Tool Router session automatically.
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
              ) : null}
            </BotField>

            <div className="grid gap-4 sm:grid-cols-[minmax(9rem,11rem)_1fr]">
              <BotField label={gt("Auth header")} htmlFor="bot-mcp-header">
                <Input
                  id="bot-mcp-header"
                  maxLength={64}
                  // oxlint-disable-next-line t3code/no-untranslated-copy -- HTTP header name
                  placeholder={kind === "composio" ? gt("Auto") : "Authorization"}
                  value={authHeaderName}
                  onChange={(event) => setAuthHeaderName(event.target.value)}
                />
              </BotField>
              <BotField
                label={kind === "composio" ? gt("API key") : gt("Token or API key")}
                htmlFor="bot-mcp-token"
              >
                <Input
                  id="bot-mcp-token"
                  type="password"
                  autoComplete="off"
                  maxLength={4096}
                  placeholder={
                    server?.hasAuthToken && !clearToken
                      ? gt("Saved. Leave blank to keep.")
                      : kind === "composio"
                        ? // oxlint-disable-next-line t3code/no-untranslated-copy -- key prefix example
                          "ck_... / ak_..."
                        : gt("Optional")
                  }
                  value={authToken}
                  onChange={(event) => {
                    setAuthToken(event.target.value);
                    setClearToken(false);
                    setTestResult(null);
                  }}
                />
                {server?.hasAuthToken && !clearToken && !authToken ? (
                  <button
                    type="button"
                    onClick={() => setClearToken(true)}
                    className="cursor-pointer text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                  >
                    <T>Remove saved key</T>
                  </button>
                ) : null}
              </BotField>
            </div>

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
        </DialogPanel>
        <DialogFooter className="sm:justify-between">
          <Button
            size="sm"
            variant="outline"
            disabled={testing || saving || !url.trim()}
            onClick={() => void runTest()}
          >
            <PlugIcon />
            {testing ? gt("Testing…") : gt("Test connection")}
          </Button>
          <div className="flex items-center gap-2">
            <DialogClose render={<Button variant="outline" size="sm" disabled={saving} />}>
              <T>Cancel</T>
            </DialogClose>
            <Button size="sm" disabled={!canSubmit} onClick={() => void submit()}>
              {server === null ? gt("Add integration") : gt("Save integration")}
            </Button>
          </div>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
