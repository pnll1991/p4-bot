import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { Bot, EnvironmentId } from "@t3tools/contracts";
import { T, useGT, Var } from "gt-react";
import { CheckIcon, ExternalLinkIcon, SendIcon } from "lucide-react";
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
import { Switch } from "../ui/switch";
import { reportBotFailure } from "./botActions";
import { BotField } from "./BotModelFields";

const BOTFATHER_URL = "https://t.me/BotFather";

interface BotTelegramDialogProps {
  readonly environmentId: EnvironmentId;
  readonly bot: Bot;
  readonly onClose: () => void;
}

export function BotTelegramDialog({ environmentId, bot, onClose }: BotTelegramDialogProps) {
  const gt = useGT();
  const telegram = bot.telegram;
  const [botToken, setBotToken] = useState("");
  const [removeChannel, setRemoveChannel] = useState(false);
  const [chatId, setChatId] = useState(telegram?.chatId ?? "");
  const [enabled, setEnabled] = useState(telegram?.enabled ?? true);
  const [notifyOnWakes, setNotifyOnWakes] = useState(telegram?.notifyOnWakes ?? true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<
    | { readonly ok: true; readonly username: string; readonly messageSent: boolean }
    | { readonly ok: false; readonly message: string }
    | null
  >(null);

  const setTelegramChannel = useAtomCommand(serverEnvironment.setBotTelegramChannel, {
    label: "bot telegram save",
  });
  const testTelegramChannel = useAtomCommand(serverEnvironment.testBotTelegramChannel, {
    label: "bot telegram test",
  });

  const hasSavedToken = Boolean(telegram?.hasBotToken && !removeChannel);
  const canTest = (hasSavedToken || botToken.trim().length > 0) && !testing && !saving;
  const canSave = (removeChannel || hasSavedToken || botToken.trim().length > 0) && !saving;
  const botLink = telegram?.botUsername
    ? `https://t.me/${encodeURIComponent(telegram.botUsername)}?start=pair`
    : null;

  const runTest = async () => {
    if (!canTest) return;
    setTesting(true);
    setTestResult(null);
    const trimmedToken = botToken.trim();
    const trimmedChatId = chatId.trim();
    const result = await testTelegramChannel({
      environmentId,
      input: {
        botId: bot.id,
        ...(trimmedToken ? { botToken: trimmedToken } : {}),
        ...(trimmedChatId ? { chatId: trimmedChatId } : { chatId: null }),
      },
    });
    setTesting(false);
    if (result._tag === "Success") {
      setTestResult({
        ok: true,
        username: result.value.botUsername,
        messageSent: result.value.messageSent,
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
    const trimmedToken = botToken.trim();
    const trimmedChatId = chatId.trim();
    const result = await setTelegramChannel({
      environmentId,
      input: {
        botId: bot.id,
        ...(removeChannel ? { botToken: null } : trimmedToken ? { botToken: trimmedToken } : {}),
        chatId: trimmedChatId || null,
        enabled,
        notifyOnWakes,
      },
    });
    setSaving(false);
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        reportBotFailure(gt`Could not save Telegram settings`, squashAtomCommandFailure(result));
      }
      return;
    }
    setBotToken("");
    setRemoveChannel(false);
    // Keep the dialog open right after initial save when not paired yet so the owner can tap the @bot link.
    if (removeChannel || Boolean(result.value.bot.telegram?.chatId)) {
      onClose();
    }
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
            <T>Telegram</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              Chat with this bot from Telegram on your phone and receive replies when schedules or
              webhooks wake it. Uses outbound HTTPS long-polling with no open ports.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <BotField label={gt`Bot token`} htmlFor="bot-telegram-token">
              <Input
                id="bot-telegram-token"
                type="password"
                autoComplete="off"
                maxLength={512}
                placeholder={hasSavedToken ? gt`Saved. Leave blank to keep.` : "123456789:AAH..."}
                value={botToken}
                onChange={(event) => {
                  setBotToken(event.target.value);
                  setRemoveChannel(false);
                  setTestResult(null);
                }}
              />
              <p className="text-xs text-muted-foreground">
                <T>Create a bot with /newbot and paste its token here.</T>{" "}
                <InlineButton
                  render={<a href={BOTFATHER_URL} target="_blank" rel="noreferrer noopener" />}
                >
                  <T>Open @BotFather</T>
                  <ExternalLinkIcon aria-hidden className="size-3" />
                </InlineButton>
              </p>
              {hasSavedToken && !botToken ? (
                <button
                  type="button"
                  onClick={() => setRemoveChannel(true)}
                  className="cursor-pointer text-xs text-muted-foreground underline-offset-2 hover:text-destructive hover:underline"
                >
                  <T>Disconnect Telegram</T>
                </button>
              ) : null}
              {removeChannel ? (
                <p className="text-xs text-destructive">
                  <T>Telegram will be disconnected when you save.</T>
                </p>
              ) : null}
            </BotField>

            {!removeChannel && botLink && !telegram?.chatId ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-accent/40 px-3.5 py-2.5 text-xs dark:bg-muted/40">
                <span className="text-muted-foreground">
                  <T>
                    Send{" "}
                    <code className="rounded bg-background/80 px-1.5 py-0.5 font-mono text-foreground">
                      /pair <Var>{telegram?.pairingCode ?? "<CODE>"}</Var>
                    </code>{" "}
                    to{" "}
                    <strong className="font-medium text-foreground">
                      @<Var>{telegram?.botUsername}</Var>
                    </strong>{" "}
                    in Telegram to pair your private chat.
                  </T>
                </span>
                <Button
                  size="xs"
                  variant="outline"
                  render={<a href={botLink} target="_blank" rel="noreferrer noopener" />}
                >
                  <T>Open in Telegram</T>
                  <ExternalLinkIcon aria-hidden />
                </Button>
              </div>
            ) : null}

            {!removeChannel ? (
              <>
                <BotField label={gt`Paired chat ID`} htmlFor="bot-telegram-chat">
                  <Input
                    id="bot-telegram-chat"
                    maxLength={64}
                    placeholder={gt`Leave blank to pair via /pair <code>`}
                    value={chatId}
                    onChange={(event) => {
                      setChatId(event.target.value);
                      setTestResult(null);
                    }}
                  />
                  <p className="text-xs text-muted-foreground">
                    {telegram?.chatId ? (
                      <T>
                        Paired with{" "}
                        <strong className="font-medium text-foreground">
                          <Var>{telegram.chatLabel ?? telegram.chatId}</Var>
                        </strong>
                        . Messages from other Telegram chats are ignored.
                      </T>
                    ) : (
                      <T>
                        Leave blank to pair securely by sending the one-time /pair code in a private
                        Telegram message. Only the paired chat can wake this bot.
                      </T>
                    )}
                  </p>
                </BotField>

                <div className="flex items-center justify-between gap-4 rounded-lg border border-border/70 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-foreground">
                      <T>Forward schedule and webhook replies</T>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      <T>
                        Send the bot’s response to Telegram whenever a schedule or webhook wakes it.
                      </T>
                    </p>
                  </div>
                  <Switch
                    checked={notifyOnWakes}
                    aria-label={gt`Forward schedule and webhook replies`}
                    onCheckedChange={setNotifyOnWakes}
                  />
                </div>

                {hasSavedToken ? (
                  <div className="flex items-center justify-between gap-4 rounded-lg border border-border/70 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-foreground">
                        <T>Listen for Telegram messages</T>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        <T>Pause polling without removing the token or paired chat.</T>
                      </p>
                    </div>
                    <Switch
                      checked={enabled}
                      aria-label={gt`Listen for Telegram messages`}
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
                      {testResult.messageSent
                        ? gt`Verified @${{ username: testResult.username }} and sent a test message`
                        : gt`Verified @${{ username: testResult.username }} · send /start to pair your chat`}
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
            <SendIcon />
            {testing ? gt`Testing…` : gt`Test connection`}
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
