import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type {
  Bot,
  BotOutboundWebhookFormat,
  BotOutboundWebhookResolvedFormat,
  EnvironmentId,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CheckIcon, WebhookIcon } from "lucide-react";
import { useState } from "react";

import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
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

interface BotOutboundWebhookDialogProps {
  readonly environmentId: EnvironmentId;
  readonly bot: Bot;
  readonly onClose: () => void;
}

const OUTBOUND_WEBHOOK_FORMAT_LABELS = {
  slack: "Slack",
  discord: "Discord",
  json: "JSON",
} as const;

export function formatOutboundWebhookFormatLabel(
  format: BotOutboundWebhookFormat | BotOutboundWebhookResolvedFormat,
  gt: ReturnType<typeof useGT>,
): string {
  if (format === "auto") return gt("Auto");
  return OUTBOUND_WEBHOOK_FORMAT_LABELS[format];
}

export function BotOutboundWebhookDialog({
  environmentId,
  bot,
  onClose,
}: BotOutboundWebhookDialogProps) {
  const gt = useGT();
  const existing = bot.outboundWebhook;
  const [url, setUrl] = useState("");
  const [removeWebhook, setRemoveWebhook] = useState(false);
  const [format, setFormat] = useState<BotOutboundWebhookFormat>(existing?.format ?? "auto");
  const [enabled, setEnabled] = useState(existing?.enabled ?? true);
  const [notifyOnWakes, setNotifyOnWakes] = useState(existing?.notifyOnWakes ?? true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<
    | {
        readonly ok: true;
        readonly formatUsed: BotOutboundWebhookResolvedFormat;
        readonly statusCode: number;
      }
    | { readonly ok: false; readonly message: string }
    | null
  >(null);

  const setOutboundWebhook = useAtomCommand(serverEnvironment.setBotOutboundWebhook, {
    label: "bot outbound webhook save",
  });
  const testOutboundWebhook = useAtomCommand(serverEnvironment.testBotOutboundWebhook, {
    label: "bot outbound webhook test",
  });

  const hasSavedUrl = Boolean(existing?.hasUrl && !removeWebhook);
  const canTest = (hasSavedUrl || url.trim().length > 0) && !testing && !saving;
  const canSave = (removeWebhook || hasSavedUrl || url.trim().length > 0) && !saving;

  const runTest = async () => {
    if (!canTest) return;
    setTesting(true);
    setTestResult(null);
    const trimmedUrl = url.trim();
    const result = await testOutboundWebhook({
      environmentId,
      input: {
        botId: bot.id,
        ...(trimmedUrl ? { url: trimmedUrl } : {}),
        format,
      },
    });
    setTesting(false);
    if (result._tag === "Success") {
      setTestResult({
        ok: true,
        formatUsed: result.value.formatUsed,
        statusCode: result.value.statusCode,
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
    if (!canSave) return;
    setSaving(true);
    const trimmedUrl = url.trim();
    const result = await setOutboundWebhook({
      environmentId,
      input: {
        botId: bot.id,
        ...(removeWebhook ? { url: null } : trimmedUrl ? { url: trimmedUrl } : {}),
        format,
        enabled,
        notifyOnWakes,
      },
    });
    setSaving(false);
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        reportBotFailure(gt("Could not save webhook settings"), squashAtomCommandFailure(result));
      }
      return;
    }
    onClose();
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
            <T>Notifications webhook</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              Automatically post this bot’s replies to Slack, Discord, or any HTTP webhook endpoint
              like n8n or Make.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <BotField label={gt("Webhook URL")} htmlFor="bot-outbound-webhook-url">
              <Input
                id="bot-outbound-webhook-url"
                type="password"
                autoComplete="off"
                maxLength={2048}
                placeholder={
                  hasSavedUrl
                    ? gt("Saved ({host}). Leave blank to keep.", {
                        host: existing?.hostLabel ?? "webhook",
                      })
                    : "https://hooks.slack.com/services/... or https://discord.com/api/webhooks/..."
                }
                value={url}
                onChange={(event) => {
                  setUrl(event.target.value);
                  setRemoveWebhook(false);
                  setTestResult(null);
                }}
              />
              <p className="text-xs text-muted-foreground">
                <T>
                  Stored on the server only. Auto mode detects Slack and Discord URLs and sends
                  structured JSON everywhere else.
                </T>
              </p>
              {hasSavedUrl && !url ? (
                <button
                  type="button"
                  onClick={() => setRemoveWebhook(true)}
                  className="cursor-pointer text-xs text-muted-foreground underline-offset-2 hover:text-destructive hover:underline"
                >
                  <T>Remove webhook</T>
                </button>
              ) : null}
              {removeWebhook ? (
                <p className="text-xs text-destructive">
                  <T>This webhook will be removed when you save.</T>
                </p>
              ) : null}
            </BotField>

            {!removeWebhook ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    <T>Payload format</T>
                  </span>
                  <ToggleGroup
                    aria-label={gt("Payload format")}
                    value={[format]}
                    onValueChange={(values) => {
                      const next = values[0] as BotOutboundWebhookFormat | undefined;
                      if (
                        next === "auto" ||
                        next === "slack" ||
                        next === "discord" ||
                        next === "json"
                      ) {
                        setFormat(next);
                        setTestResult(null);
                      }
                    }}
                  >
                    <Toggle value="auto">
                      <T>Auto</T>
                    </Toggle>
                    <Toggle value="slack">{OUTBOUND_WEBHOOK_FORMAT_LABELS.slack}</Toggle>
                    <Toggle value="discord">{OUTBOUND_WEBHOOK_FORMAT_LABELS.discord}</Toggle>
                    <Toggle value="json">{OUTBOUND_WEBHOOK_FORMAT_LABELS.json}</Toggle>
                  </ToggleGroup>
                </div>

                <div className="flex items-center justify-between gap-4 rounded-lg border border-border/70 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-foreground">
                      <T>Send replies automatically</T>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      <T>Post the bot’s reply whenever it finishes a run or hits an error.</T>
                    </p>
                  </div>
                  <Switch
                    checked={notifyOnWakes}
                    aria-label={gt("Send replies automatically")}
                    onCheckedChange={setNotifyOnWakes}
                  />
                </div>

                {hasSavedUrl ? (
                  <div className="flex items-center justify-between gap-4 rounded-lg border border-border/70 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-foreground">
                        <T>Webhook active</T>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        <T>Pause deliveries without removing the saved URL.</T>
                      </p>
                    </div>
                    <Switch
                      checked={enabled}
                      aria-label={gt("Webhook active")}
                      onCheckedChange={setEnabled}
                    />
                  </div>
                ) : null}
              </>
            ) : null}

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
                      {gt("Sent {format} test (HTTP {status})", {
                        format: formatOutboundWebhookFormatLabel(testResult.formatUsed, gt),
                        status: testResult.statusCode,
                      })}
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
          <Button size="sm" variant="outline" disabled={!canTest} onClick={() => void runTest()}>
            <WebhookIcon />
            {testing ? gt("Sending…") : gt("Send test")}
          </Button>
          <div className="flex items-center gap-2">
            <DialogClose render={<Button variant="outline" size="sm" disabled={saving} />}>
              <T>Close</T>
            </DialogClose>
            <Button size="sm" disabled={!canSave} onClick={() => void save()}>
              <T>Save</T>
            </Button>
          </div>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
