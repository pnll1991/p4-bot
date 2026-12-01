import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { webhookAddress } from "@t3tools/client-runtime/webhook-address";
import {
  AuthOrchestrationOperateScope,
  BOT_MCP_MAX_SERVERS,
  BOT_NAME_MAX_LENGTH,
  BOT_NOTES_MAX_LENGTH,
  BOT_PERSONA_MAX_LENGTH,
  BOT_PROACTIVE_INTERVAL_MINUTES,
  BOT_SKILLS_MAX_COUNT,
  clampManagedRuntimeMode,
  type Bot,
  type BotAvatarValue,
  type BotComposioApp,
  type BotComposioConfig,
  type BotMcpServer,
  type BotMcpServerInput,
  type BotMeetingConfig,
  type BotProactiveIntervalMinutes,
  type BotSkillSummary,
  type EnvironmentId,
  type ModelSelection,
  type RuntimeMode,
  type ScheduledTask,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useLocale, useMessages } from "gt-react";
import {
  CameraIcon,
  CheckIcon,
  CopyIcon,
  CrownIcon,
  FileTextIcon,
  MessageSquareIcon,
  MoreHorizontalIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  PlugIcon,
  PlusIcon,
  SendIcon,
  Trash2Icon,
  VideoIcon,
  WebhookIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { requestConfirmDialog } from "../../confirmDialog";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { useEnvironmentHttpBaseUrl } from "../../state/environments";
import { useServerConfigs, waitForThreadShell } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { readEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { ScheduledRelativeLabel } from "../settings/ScheduledTasksSettings";
import { scheduleLabel } from "../settings/scheduledTasksSettings.logic";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import { reportBotFailure } from "./botActions";
import { BotAvatarPicker, processBotAvatarFile, resolveBotAvatar } from "./BotAvatarArt";
import { BotComposioConfigDialog, formatComposioToolkitLabel } from "./BotComposioConfigDialog";
import { BotDocsDialog } from "./BotDocsDialog";
import { botTriggers } from "./bots.logic";
import {
  BotMeetDialog,
  formatMeetingProviderLabel,
  formatMeetingStatusLabel,
} from "./BotMeetDialog";
import { BotMcpDialog } from "./BotMcpDialog";
import { BotField, BotModelFields, useBotModelSelection } from "./BotModelFields";
import { BotAvatar, BotStatusLine } from "./BotStatusLine";
import {
  BotOutboundWebhookDialog,
  formatOutboundWebhookFormatLabel,
} from "./BotOutboundWebhookDialog";
import { BotSkillDialog } from "./BotSkillDialog";
import { BotTelegramDialog } from "./BotTelegramDialog";
import { BotTriggerDialog } from "./BotTriggerDialog";

interface BotDraft {
  readonly name?: string;
  readonly persona?: string;
  readonly notes?: string;
  readonly avatar?: BotAvatarValue;
  readonly isOrchestrator?: boolean;
  readonly orchestratorAutoApprove?: boolean;
  readonly modelSelection?: ModelSelection;
  readonly runtimeMode?: RuntimeMode;
}

/**
 * The edit page of one bot. Fields the owner has not touched keep following the live bot, so
 * notes the bot writes itself are neither hidden nor overwritten by a stale form.
 */
export function BotEditor({
  environmentId,
  bot,
  composio,
  meetingConfig,
  onDeleted,
}: {
  readonly environmentId: EnvironmentId;
  readonly bot: Bot;
  readonly composio?: BotComposioConfig | undefined;
  readonly meetingConfig?: BotMeetingConfig | undefined;
  readonly onDeleted: () => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const managedPolicy = useServerConfigs().get(environmentId)?.managedPolicy;
  const canEdit = useAtomValue(serverEnvironment.upsertBot.permissionAtom(environmentId));
  const [draft, setDraft] = useState<BotDraft>({});
  const [busy, setBusy] = useState(false);
  const avatarFileInputRef = useRef<HTMLInputElement>(null);
  const upsertBot = useAtomCommand(serverEnvironment.upsertBot, { label: "bot update" });
  const setEnabled = useAtomCommand(serverEnvironment.setBotEnabled, { label: "bot enabled" });
  const deleteBot = useAtomCommand(serverEnvironment.deleteBot, { label: "bot delete" });
  const wakeBot = useAtomCommand(serverEnvironment.wakeBot, { label: "bot open chat" });

  const name = draft.name ?? bot.name;
  const persona = draft.persona ?? bot.persona;
  const notes = draft.notes ?? bot.notes;
  const avatar = draft.avatar ?? resolveBotAvatar(bot.avatar, bot.id);
  const isOrchestrator = draft.isOrchestrator ?? bot.isOrchestrator === true;
  const orchestratorAutoApprove =
    draft.orchestratorAutoApprove ?? bot.orchestratorAutoApprove === true;
  const runtimeMode = draft.runtimeMode ?? bot.runtimeMode;
  const selection = useBotModelSelection(environmentId, draft.modelSelection ?? bot.modelSelection);
  const dirty =
    (draft.name !== undefined && draft.name !== bot.name) ||
    (draft.persona !== undefined && draft.persona !== bot.persona) ||
    (draft.notes !== undefined && draft.notes !== bot.notes) ||
    (draft.avatar !== undefined && draft.avatar !== resolveBotAvatar(bot.avatar, bot.id)) ||
    (draft.isOrchestrator !== undefined &&
      draft.isOrchestrator !== (bot.isOrchestrator === true)) ||
    (draft.orchestratorAutoApprove !== undefined &&
      draft.orchestratorAutoApprove !== (bot.orchestratorAutoApprove === true)) ||
    (draft.runtimeMode !== undefined && draft.runtimeMode !== bot.runtimeMode) ||
    (draft.modelSelection !== undefined &&
      JSON.stringify(draft.modelSelection) !== JSON.stringify(bot.modelSelection));

  const fail = (title: string, result: Parameters<typeof squashAtomCommandFailure>[0]) =>
    reportBotFailure(title, squashAtomCommandFailure(result));

  const save = async () => {
    if (busy || !dirty || !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope))
      return;
    if (!name.trim() || selection === null) {
      reportBotFailure(gt("Bot is incomplete"), gt("Add a name and a model."));
      return;
    }
    setBusy(true);
    const result = await upsertBot({
      environmentId,
      input: {
        id: bot.id,
        name: name.trim(),
        persona: persona.trim(),
        // Only notes the owner edited are sent; otherwise the bot's own latest notes stay.
        ...(draft.notes === undefined ? {} : { notes: draft.notes }),
        ...(draft.avatar === undefined ? {} : { avatar: draft.avatar }),
        ...(draft.isOrchestrator === undefined ? {} : { isOrchestrator: draft.isOrchestrator }),
        ...(draft.orchestratorAutoApprove === undefined
          ? {}
          : { orchestratorAutoApprove: draft.orchestratorAutoApprove }),
        modelSelection: selection,
        runtimeMode: clampManagedRuntimeMode(managedPolicy, runtimeMode) ?? runtimeMode,
        interactionMode: bot.interactionMode,
        enabled: bot.enabled,
      },
    });
    setBusy(false);
    if (result._tag === "Success") return setDraft({});
    if (!isAtomCommandInterrupted(result)) fail(gt("Could not save bot"), result);
  };

  const toggleEnabled = async () => {
    if (busy) return;
    setBusy(true);
    const result = await setEnabled({
      environmentId,
      input: { id: bot.id, enabled: !bot.enabled },
    });
    setBusy(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      fail(gt("Could not update bot"), result);
    }
  };

  const openChat = async () => {
    if (busy) return;
    setBusy(true);
    // An existing chat opens as is; waking it again would queue another introduction.
    let threadId = bot.threadId;
    if (threadId === null) {
      const result = await wakeBot({ environmentId, input: { id: bot.id } });
      if (result._tag === "Failure") {
        setBusy(false);
        if (!isAtomCommandInterrupted(result)) fail(gt("Could not open the chat"), result);
        return;
      }
      threadId = result.value.threadId;
    }
    const ref = scopeThreadRef(environmentId, threadId);
    await waitForThreadShell(ref);
    setBusy(false);
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
  };

  const remove = async () => {
    if (busy) return;
    const message = `${gt('Delete "{name}"?', { name: bot.name })}\n${gt("Its schedules are deleted too. The chat stays. This cannot be undone.")}`;
    const confirmed =
      (await requestConfirmDialog(message, { variant: "destructive" })) ?? window.confirm(message);
    if (!confirmed) return;
    setBusy(true);
    const result = await deleteBot({ environmentId, input: { id: bot.id } });
    setBusy(false);
    if (result._tag === "Success") return onDeleted();
    if (!isAtomCommandInterrupted(result)) fail(gt("Could not delete bot"), result);
  };

  const handleHeaderAvatarFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const dataUrl = await processBotAvatarFile(file);
      setDraft((current) => ({ ...current, avatar: dataUrl }));
    } catch (error) {
      reportBotFailure(
        gt("Could not load image"),
        error instanceof Error ? error.message : gt("Choose a PNG, JPG, WebP, or GIF image."),
      );
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-7 px-5 pt-6 pb-12 sm:px-6">
      <div className="flex flex-wrap items-center gap-3.5 border-b border-border pb-7">
        <input
          ref={avatarFileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          disabled={busy || !canEdit}
          onChange={(event) => void handleHeaderAvatarFile(event)}
        />
        <button
          type="button"
          disabled={busy || !canEdit}
          aria-label={gt("Change avatar image")}
          onClick={() => avatarFileInputRef.current?.click()}
          className="group relative inline-flex shrink-0 cursor-pointer rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default"
        >
          <BotAvatar
            name={name}
            avatar={avatar}
            seed={bot.id}
            paused={!bot.enabled}
            className="size-11"
          />
          {canEdit ? (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg bg-background/65 opacity-0 transition-opacity group-hover:opacity-100">
              <CameraIcon className="size-4 text-foreground" />
            </span>
          ) : null}
        </button>
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-xl leading-tight font-semibold tracking-tight">
              {name.trim() || bot.name}
            </h2>
            {isOrchestrator ? (
              <Badge variant="secondary" size="sm">
                <CrownIcon className="size-3" />
                <T>Orchestrator</T>
              </Badge>
            ) : null}
          </div>
          <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
            <span className="truncate">
              <BotStatusLine bot={bot} environmentId={environmentId} />
            </span>
            {dirty ? (
              <>
                <span aria-hidden>·</span>
                <span className="shrink-0 font-medium text-foreground/80">
                  {gt("Unsaved changes")}
                </span>
              </>
            ) : null}
          </p>
        </div>
        <div className="-me-1.5 flex shrink-0 items-center gap-2">
          <Button
            size="sm"
            variant={dirty ? "outline" : "default"}
            disabled={busy || (!bot.enabled && bot.threadId === null)}
            onClick={() => void openChat()}
          >
            <MessageSquareIcon />
            <T>Open chat</T>
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !canEdit}
            onClick={() => void toggleEnabled()}
          >
            {bot.enabled ? <PauseIcon /> : <PlayIcon />}
            {bot.enabled ? <T>Pause</T> : <T>Resume</T>}
          </Button>
          <Button
            size="icon-sm"
            variant="ghost-destructive"
            disabled={busy || !canEdit}
            aria-label={gt("Delete bot")}
            onClick={() => void remove()}
          >
            <Trash2Icon />
          </Button>
        </div>
      </div>

      <fieldset disabled={busy || !canEdit} className="min-w-0 space-y-5">
        <BotField label={gt("Name")} htmlFor="bot-name">
          <Input
            id="bot-name"
            maxLength={BOT_NAME_MAX_LENGTH}
            value={name}
            onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
          />
        </BotField>
        <BotField label={gt("Avatar")}>
          <BotAvatarPicker
            value={avatar}
            fallbackSeed={bot.id}
            disabled={busy || !canEdit}
            onChange={(next) => setDraft((current) => ({ ...current, avatar: next }))}
          />
        </BotField>
        <BotField label={gt("Who it is and what it does")} htmlFor="bot-persona">
          <Textarea
            id="bot-persona"
            size="lg"
            maxLength={BOT_PERSONA_MAX_LENGTH}
            value={persona}
            onChange={(event) =>
              setDraft((current) => ({ ...current, persona: event.target.value }))
            }
          />
        </BotField>
        <BotField label={gt("Notes")} htmlFor="bot-notes">
          <Textarea
            id="bot-notes"
            size="lg"
            maxLength={BOT_NOTES_MAX_LENGTH}
            placeholder={gt("The bot writes here to remember things between wakes.")}
            value={notes}
            onChange={(event) => setDraft((current) => ({ ...current, notes: event.target.value }))}
          />
        </BotField>
        <BotModelFields
          environmentId={environmentId}
          selection={selection}
          runtimeMode={runtimeMode}
          disabled={busy || !canEdit}
          onSelectionChange={(next) =>
            setDraft((current) => ({ ...current, modelSelection: next }))
          }
          onRuntimeModeChange={(next) => setDraft((current) => ({ ...current, runtimeMode: next }))}
        />
        <div className="space-y-3 rounded-xl border border-border/70 bg-card/40 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-sm font-medium">
                <CrownIcon className="size-3.5 text-muted-foreground" />
                <T>Chief Orchestrator</T>
              </div>
              <p className="text-xs text-muted-foreground">
                <T>
                  Make this bot the lead orchestrator. Other bots report to it for approvals and
                  delegated work. Only one bot can hold this role at a time.
                </T>
              </p>
            </div>
            <Switch
              checked={isOrchestrator}
              disabled={busy || !canEdit}
              aria-label={gt("Chief Orchestrator")}
              onCheckedChange={(checked) =>
                setDraft((current) => ({
                  ...current,
                  isOrchestrator: checked,
                  orchestratorAutoApprove: checked
                    ? (current.orchestratorAutoApprove ?? true)
                    : false,
                }))
              }
            />
          </div>
          {isOrchestrator ? (
            <div className="flex items-start justify-between gap-3 border-t border-border/60 pt-3">
              <div className="space-y-0.5">
                <div className="text-xs font-medium">
                  <T>Auto-approve subordinate bots</T>
                </div>
                <p className="text-xs text-muted-foreground">
                  <T>
                    When enabled, subordinate bots inherit full approval automatically and will not
                    stop to ask for individual approvals.
                  </T>
                </p>
              </div>
              <Switch
                checked={orchestratorAutoApprove}
                disabled={busy || !canEdit}
                aria-label={gt("Auto-approve subordinate bots")}
                onCheckedChange={(checked) =>
                  setDraft((current) => ({ ...current, orchestratorAutoApprove: checked }))
                }
              />
            </div>
          ) : null}
        </div>
        {dirty ? (
          <div className="flex justify-end gap-2 pt-1">
            <Button
              size="sm"
              variant="outline"
              disabled={!dirty || busy}
              onClick={() => setDraft({})}
            >
              <T>Discard changes</T>
            </Button>
            <Button size="sm" disabled={!dirty || busy} onClick={() => void save()}>
              <T>Save changes</T>
            </Button>
          </div>
        ) : null}
      </fieldset>

      <BotProactiveSection environmentId={environmentId} bot={bot} canEdit={canEdit} />

      <BotTriggers environmentId={environmentId} bot={bot} canEdit={canEdit} />

      <BotSkills environmentId={environmentId} bot={bot} canEdit={canEdit} />

      <BotDocsSection environmentId={environmentId} bot={bot} canEdit={canEdit} />

      <BotIntegrations
        environmentId={environmentId}
        bot={bot}
        composio={composio}
        meetingConfig={meetingConfig}
        canEdit={canEdit}
      />
    </div>
  );
}

function BotProactiveSection({
  environmentId,
  bot,
  canEdit,
}: {
  readonly environmentId: EnvironmentId;
  readonly bot: Bot;
  readonly canEdit: boolean;
}) {
  const gt = useGT();
  const upsertBot = useAtomCommand(serverEnvironment.upsertBot, { label: "bot proactive" });
  const stored = bot.proactive;
  const [busy, setBusy] = useState(false);
  const [intervalMinutes, setIntervalMinutes] = useState<BotProactiveIntervalMinutes>(
    stored?.intervalMinutes ?? 60,
  );
  const [quietEnabled, setQuietEnabled] = useState(
    stored ? stored.quietStartHour != null && stored.quietEndHour != null : true,
  );
  const [quietStart, setQuietStart] = useState(String(stored?.quietStartHour ?? 22));
  const [quietEnd, setQuietEnd] = useState(String(stored?.quietEndHour ?? 8));
  const [focusPrompt, setFocusPrompt] = useState(stored?.focusPrompt ?? "");

  const enabled = stored?.enabled === true;

  const parseHour = (raw: string, fallback: number): number => {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(23, Math.max(0, parsed));
  };

  const saveProactive = async (nextEnabled: boolean, nextInterval = intervalMinutes) => {
    if (busy || !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) return;
    setBusy(true);
    const result = await upsertBot({
      environmentId,
      input: {
        id: bot.id,
        name: bot.name,
        persona: bot.persona,
        modelSelection: bot.modelSelection,
        runtimeMode: bot.runtimeMode,
        interactionMode: bot.interactionMode,
        enabled: bot.enabled,
        proactive: {
          enabled: nextEnabled,
          intervalMinutes: nextInterval,
          quietStartHour: quietEnabled ? parseHour(quietStart, 22) : null,
          quietEndHour: quietEnabled ? parseHour(quietEnd, 8) : null,
          focusPrompt: focusPrompt.trim() || null,
        },
      },
    });
    setBusy(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      reportBotFailure(gt("Could not save proactive settings"), squashAtomCommandFailure(result));
    }
  };

  const dirty =
    enabled &&
    (intervalMinutes !== (stored?.intervalMinutes ?? 60) ||
      quietEnabled !== (stored?.quietStartHour != null && stored?.quietEndHour != null) ||
      (quietEnabled &&
        (parseHour(quietStart, 22) !== (stored?.quietStartHour ?? 22) ||
          parseHour(quietEnd, 8) !== (stored?.quietEndHour ?? 8))) ||
      focusPrompt.trim() !== (stored?.focusPrompt ?? "").trim());

  const intervalLabel = (minutes: BotProactiveIntervalMinutes) => {
    if (minutes === 30) return gt("Every 30m");
    if (minutes === 60) return gt("Every 1h");
    if (minutes === 240) return gt("Every 4h");
    return gt("Daily");
  };

  return (
    <section className="space-y-3 border-t border-border pt-7">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-base leading-snug font-semibold tracking-tight text-foreground">
            <T>Proactive check-ins</T>
          </h3>
          <p className="text-xs leading-normal text-pretty text-muted-foreground">
            <T>
              Let this bot periodically review open loops and connected tools. Stays completely
              silent when nothing needs your attention.
            </T>
          </p>
        </div>
        <Switch
          checked={enabled}
          disabled={!canEdit || busy}
          aria-label={gt("Enable proactive check-ins")}
          onCheckedChange={(checked) => void saveProactive(checked)}
        />
      </div>

      {enabled ? (
        <div className="space-y-4 rounded-lg border border-border bg-card p-4 shadow-xs/5 dark:bg-card/50">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-foreground">
              <T>Check-in cadence</T>
            </p>
            <div className="flex flex-wrap gap-1.5">
              {BOT_PROACTIVE_INTERVAL_MINUTES.map((minutes) => (
                <Button
                  key={minutes}
                  type="button"
                  size="xs"
                  variant={intervalMinutes === minutes ? "secondary" : "outline"}
                  disabled={!canEdit || busy}
                  onClick={() => {
                    setIntervalMinutes(minutes);
                    void saveProactive(true, minutes);
                  }}
                >
                  {intervalLabel(minutes)}
                </Button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
            <div className="flex items-center gap-2">
              <Switch
                checked={quietEnabled}
                disabled={!canEdit || busy}
                aria-label={gt("Quiet hours")}
                onCheckedChange={setQuietEnabled}
              />
              <span className="text-xs font-medium text-foreground">
                <T>Quiet hours</T>
              </span>
            </div>
            {quietEnabled ? (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Input
                  type="number"
                  min={0}
                  max={23}
                  size="sm"
                  className="w-16"
                  value={quietStart}
                  disabled={!canEdit || busy}
                  aria-label={gt("Quiet hours start")}
                  onChange={(event) => setQuietStart(event.target.value)}
                />
                <span>:00</span>
                <span>→</span>
                <Input
                  type="number"
                  min={0}
                  max={23}
                  size="sm"
                  className="w-16"
                  value={quietEnd}
                  disabled={!canEdit || busy}
                  aria-label={gt("Quiet hours end")}
                  onChange={(event) => setQuietEnd(event.target.value)}
                />
                <span>:00</span>
              </div>
            ) : null}
          </div>

          <div className="space-y-1.5 border-t border-border/60 pt-3">
            <label className="text-xs font-medium text-foreground" htmlFor="bot-proactive-focus">
              <T>What to watch for (optional)</T>
            </label>
            <Input
              id="bot-proactive-focus"
              size="sm"
              value={focusPrompt}
              disabled={!canEdit || busy}
              placeholder={gt("Urgent client emails, upcoming meetings, pending replies")}
              onChange={(event) => setFocusPrompt(event.target.value)}
            />
          </div>

          {dirty ? (
            <div className="flex justify-end">
              <Button size="xs" disabled={busy} onClick={() => void saveProactive(true)}>
                <T>Save proactive settings</T>
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function BotDocsSection({
  environmentId,
  bot,
  canEdit,
}: {
  readonly environmentId: EnvironmentId;
  readonly bot: Bot;
  readonly canEdit: boolean;
}) {
  const docs = bot.docs ?? [];
  const [dialogState, setDialogState] = useState<{
    readonly docId: string | null;
    readonly creating: boolean;
  } | null>(null);

  return (
    <section className="space-y-3 border-t border-border pt-7">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-base leading-snug font-semibold tracking-tight text-foreground">
            <T>Docs</T>
          </h3>
          <p className="text-xs leading-normal text-pretty text-muted-foreground">
            <T>
              Named Markdown documents (reports, plans, meeting notes) kept alongside this
              bot&apos;s chat.
            </T>
          </p>
        </div>
        <Button
          size="xs"
          variant="outline"
          disabled={!canEdit}
          onClick={() => setDialogState({ docId: null, creating: true })}
        >
          <PlusIcon />
          <T>New doc</T>
        </Button>
      </div>
      {docs.length === 0 ? (
        <p className="rounded-lg border border-dashed border-input/80 bg-accent/40 px-4 py-4 text-left text-xs leading-relaxed text-pretty text-muted-foreground dark:bg-muted/50">
          <T>
            No documents yet. Long reports and meeting notes written by this bot will appear here.
          </T>
        </p>
      ) : (
        <ul className="divide-y divide-border/70 rounded-lg border border-border bg-card shadow-xs/5 dark:bg-card/50">
          {docs.map((doc) => (
            <li key={doc.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <button
                type="button"
                onClick={() => setDialogState({ docId: doc.id, creating: false })}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 truncate text-sm font-medium text-foreground">
                  {doc.title}
                </span>
              </button>
              <Button
                size="xs"
                variant="ghost-muted"
                onClick={() => setDialogState({ docId: doc.id, creating: false })}
              >
                <T>Open</T>
              </Button>
            </li>
          ))}
        </ul>
      )}
      {dialogState ? (
        <BotDocsDialog
          environmentId={environmentId}
          bot={bot}
          initialDocId={dialogState.docId}
          startCreating={dialogState.creating}
          canEdit={canEdit}
          onClose={() => setDialogState(null)}
        />
      ) : null}
    </section>
  );
}

function BotTriggers({
  environmentId,
  bot,
  canEdit,
}: {
  readonly environmentId: EnvironmentId;
  readonly bot: Bot;
  readonly canEdit: boolean;
}) {
  const messages = useMessages();
  const [editor, setEditor] = useState<{ readonly task: ScheduledTask | null } | null>(null);
  const tasks = useEnvironmentQuery(
    serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
    messages,
  );
  const triggers = botTriggers(tasks.data?.tasks, bot.id);
  return (
    <section className="space-y-3 border-t border-border pt-7">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-base leading-snug font-semibold tracking-tight text-foreground">
            <T>Triggers</T>
          </h3>
          <p className="text-xs leading-normal text-pretty text-muted-foreground">
            <T>Schedules and webhooks that wake this bot with a message.</T>
          </p>
        </div>
        <Button
          size="xs"
          variant="outline"
          disabled={!canEdit || tasks.data === null}
          onClick={() => setEditor({ task: null })}
        >
          <PlusIcon />
          <T>New trigger</T>
        </Button>
      </div>
      {tasks.error ? (
        <p className="text-sm text-destructive" role="status">
          {tasks.error}
        </p>
      ) : null}
      {triggers.length === 0 && tasks.data !== null ? (
        <p className="rounded-lg border border-dashed border-input/80 bg-accent/40 px-4 py-4 text-left text-xs leading-relaxed text-pretty text-muted-foreground dark:bg-muted/50">
          <T>No triggers yet. The bot only wakes when you open its chat.</T>
        </p>
      ) : triggers.length > 0 ? (
        <ul className="divide-y divide-border/70 rounded-lg border border-border bg-card shadow-xs/5 dark:bg-card/50">
          {triggers.map((task) => (
            <BotTriggerRow
              key={task.id}
              environmentId={environmentId}
              task={task}
              timeZone={tasks.data?.timeZone}
              canEdit={canEdit}
              onEdit={() => setEditor({ task })}
            />
          ))}
        </ul>
      ) : null}
      {editor ? (
        <BotTriggerDialog
          key={editor.task?.id ?? "new"}
          environmentId={environmentId}
          bot={bot}
          task={editor.task}
          timeZone={tasks.data?.timeZone}
          onClose={() => setEditor(null)}
        />
      ) : null}
    </section>
  );
}

function BotTriggerRow({
  environmentId,
  task,
  timeZone,
  canEdit,
  onEdit,
}: {
  readonly environmentId: EnvironmentId;
  readonly task: ScheduledTask;
  readonly timeZone: string | undefined;
  readonly canEdit: boolean;
  readonly onEdit: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const locale = useLocale();
  const httpBaseUrl = useEnvironmentHttpBaseUrl(environmentId);
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { isCopied, copyToClipboard } = useCopyToClipboard();
  const [busy, setBusy] = useState(false);
  const toggle = useAtomCommand(serverEnvironment.setScheduledTaskEnabled, {
    label: "bot trigger enabled",
  });
  const remove = useAtomCommand(serverEnvironment.deleteScheduledTask, {
    label: "bot trigger delete",
  });
  const isWebhook = task.schedule.type === "webhook";
  const resolvedWebhook =
    isWebhook && task.webhook ? webhookAddress(task.webhook, httpBaseUrl, messages) : null;
  const act = async (action: "toggle" | "delete") => {
    if (busy) return;
    if (action === "delete") {
      const message = `${gt('Delete "{title}"?', { title: task.title })}\n${gt("This cannot be undone.")}`;
      const confirmed =
        (await requestConfirmDialog(message, { variant: "destructive" })) ??
        window.confirm(message);
      if (!confirmed) return;
    }
    setBusy(true);
    const result =
      action === "toggle"
        ? await toggle({ environmentId, input: { id: task.id, enabled: !task.enabled } })
        : await remove({ environmentId, input: { id: task.id } });
    setBusy(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      reportBotFailure(gt("Could not update trigger"), squashAtomCommandFailure(result));
    }
  };
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <div className={cn("min-w-0 flex-1 space-y-0.5", !task.enabled && "opacity-60")}>
        <p className="truncate text-sm font-medium">{task.title}</p>
        <p className="truncate text-xs text-muted-foreground tabular-nums">
          {scheduleLabel(
            task.schedule,
            timestampFormat,
            timeZone,
            task.nextRunAt,
            messages,
            locale,
          )}{" "}
          ·{" "}
          {!task.enabled ? (
            gt("Paused", { $context: "bot status, it does not wake" })
          ) : isWebhook ? (
            gt("Listening")
          ) : task.nextRunAt ? (
            <T>
              Next run <ScheduledRelativeLabel value={task.nextRunAt} />
            </T>
          ) : (
            gt("Not scheduled")
          )}
        </p>
      </div>
      <div className="-me-1.5 flex shrink-0 items-center gap-2">
        {resolvedWebhook && resolvedWebhook.copyable ? (
          <Button
            size="xs"
            variant="ghost-muted"
            onClick={() => copyToClipboard(resolvedWebhook.address)}
          >
            {isCopied ? <CheckIcon /> : <CopyIcon />}
            {isCopied ? gt("Copied") : gt("Copy URL")}
          </Button>
        ) : isWebhook ? (
          <Badge variant="outline">{gt("Webhook")}</Badge>
        ) : null}
        <Switch
          checked={task.enabled}
          disabled={busy || !canEdit}
          aria-label={gt("Enable {title}", { title: task.title })}
          onCheckedChange={() => void act("toggle")}
        />
        <Menu>
          <MenuTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost"
                disabled={busy || !canEdit}
                aria-label={gt("Actions for {title}", { title: task.title })}
              />
            }
          >
            <MoreHorizontalIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem onClick={onEdit}>
              <PencilIcon />
              <T>Edit</T>
            </MenuItem>
            <MenuSeparator />
            <MenuItem variant="destructive" onClick={() => void act("delete")}>
              <Trash2Icon />
              <T context="verb, delete the trigger">Delete</T>
            </MenuItem>
          </MenuPopup>
        </Menu>
      </div>
    </li>
  );
}

function skillSourceBadge(source: string | undefined, gt: ReturnType<typeof useGT>): string | null {
  if (!source) return null;
  if (source.startsWith("local:")) return gt("Local");
  if (source.startsWith("github:") || source.includes("github.com")) return "GitHub";
  if (source.startsWith("skills.sh")) return "skills.sh";
  try {
    return new URL(source).host;
  } catch {
    return null;
  }
}

function BotSkills({
  environmentId,
  bot,
  canEdit,
}: {
  readonly environmentId: EnvironmentId;
  readonly bot: Bot;
  readonly canEdit: boolean;
}) {
  const gt = useGT();
  const [editor, setEditor] = useState<{ readonly skill: BotSkillSummary | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const setSkillEnabled = useAtomCommand(serverEnvironment.setBotSkillEnabled, {
    label: "bot skill toggle",
  });
  const deleteSkill = useAtomCommand(serverEnvironment.deleteBotSkill, {
    label: "bot skill delete",
  });
  const skills = bot.skills ?? [];
  const installedIds = new Set(skills.map((skill) => skill.id));

  const handleToggle = async (skill: BotSkillSummary) => {
    if (busy) return;
    setBusy(true);
    const result = await setSkillEnabled({
      environmentId,
      input: { botId: bot.id, skillId: skill.id, enabled: !skill.enabled },
    });
    setBusy(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      reportBotFailure(gt("Could not update skill"), squashAtomCommandFailure(result));
    }
  };

  const handleDelete = async (skill: BotSkillSummary) => {
    if (busy) return;
    const message = `${gt('Remove skill "{name}"?', { name: skill.name })}\n${gt("This bot will no longer have access to these instructions.")}`;
    const confirmed =
      (await requestConfirmDialog(message, { variant: "destructive" })) ?? window.confirm(message);
    if (!confirmed) return;
    setBusy(true);
    const result = await deleteSkill({
      environmentId,
      input: { botId: bot.id, skillId: skill.id },
    });
    setBusy(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      reportBotFailure(gt("Could not remove skill"), squashAtomCommandFailure(result));
    }
  };

  return (
    <section className="space-y-3 border-t border-border pt-7">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-base leading-snug font-semibold tracking-tight text-foreground">
            <T>Skills</T>
          </h3>
          <p className="text-xs leading-normal text-pretty text-muted-foreground">
            <T>Reusable instructions installed individually on this bot.</T>
          </p>
        </div>
        <Button
          size="xs"
          variant="outline"
          disabled={!canEdit || busy || skills.length >= BOT_SKILLS_MAX_COUNT}
          onClick={() => setEditor({ skill: null })}
        >
          <PlusIcon />
          <T>Add skill</T>
        </Button>
      </div>

      {skills.length === 0 ? (
        <p className="rounded-lg border border-dashed border-input/80 bg-accent/40 px-4 py-4 text-left text-xs leading-relaxed text-pretty text-muted-foreground dark:bg-muted/50">
          <T>
            No skills installed yet. Add skills from GitHub, your machine, or write custom
            instructions.
          </T>
        </p>
      ) : (
        <ul className="divide-y divide-border/70 rounded-lg border border-border bg-card shadow-xs/5 dark:bg-card/50">
          {skills.map((skill) => {
            const origin = skillSourceBadge(skill.source, gt);
            return (
              <li key={skill.id} className="flex items-center gap-3 px-4 py-3">
                <div className={cn("min-w-0 flex-1 space-y-0.5", !skill.enabled && "opacity-60")}>
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-medium">{skill.name}</p>
                    {origin ? (
                      <span className="shrink-0 text-2xs text-muted-foreground">{origin}</span>
                    ) : null}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {skill.description || gt("Custom instructions")}
                  </p>
                </div>
                <div className="-me-1.5 flex shrink-0 items-center gap-2">
                  <Switch
                    checked={skill.enabled}
                    disabled={!canEdit || busy}
                    aria-label={gt("Enable {name}", { name: skill.name })}
                    onCheckedChange={() => void handleToggle(skill)}
                  />
                  <Menu>
                    <MenuTrigger
                      render={
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          disabled={!canEdit || busy}
                          aria-label={gt("Actions for {name}", { name: skill.name })}
                        />
                      }
                    >
                      <MoreHorizontalIcon />
                    </MenuTrigger>
                    <MenuPopup align="end">
                      <MenuItem onClick={() => setEditor({ skill })}>
                        <PencilIcon />
                        <T>Edit</T>
                      </MenuItem>
                      <MenuSeparator />
                      <MenuItem variant="destructive" onClick={() => void handleDelete(skill)}>
                        <Trash2Icon />
                        <T context="verb, remove the skill">Remove</T>
                      </MenuItem>
                    </MenuPopup>
                  </Menu>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {editor ? (
        <BotSkillDialog
          key={editor.skill?.id ?? "new"}
          environmentId={environmentId}
          botId={bot.id}
          existingSkill={editor.skill}
          installedSkillIds={installedIds}
          onClose={() => setEditor(null)}
        />
      ) : null}
    </section>
  );
}

function mcpHostLabel(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return rawUrl;
  }
}

function toMcpInputs(servers: ReadonlyArray<BotMcpServer>): ReadonlyArray<BotMcpServerInput> {
  return servers.map((server) => ({
    id: server.id,
    name: server.name,
    kind: server.kind,
    url: server.url,
    authHeaderName: server.authHeaderName ?? null,
    enabled: server.enabled,
  }));
}

function BotIntegrations({
  environmentId,
  bot,
  composio,
  meetingConfig,
  canEdit,
}: {
  readonly environmentId: EnvironmentId;
  readonly bot: Bot;
  readonly composio: BotComposioConfig | undefined;
  readonly meetingConfig: BotMeetingConfig | undefined;
  readonly canEdit: boolean;
}) {
  const gt = useGT();
  const [editor, setEditor] = useState<{ readonly server: BotMcpServer | null } | null>(null);
  const [configuringComposio, setConfiguringComposio] = useState(false);
  const [configuringTelegram, setConfiguringTelegram] = useState(false);
  const [configuringWebhook, setConfiguringWebhook] = useState(false);
  const [configuringMeet, setConfiguringMeet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [connectedApps, setConnectedApps] = useState<ReadonlyArray<BotComposioApp>>([]);
  const upsertBot = useAtomCommand(serverEnvironment.upsertBot, { label: "bot mcp save" });
  const setTelegramChannel = useAtomCommand(serverEnvironment.setBotTelegramChannel, {
    label: "bot telegram toggle",
  });
  const setOutboundWebhook = useAtomCommand(serverEnvironment.setBotOutboundWebhook, {
    label: "bot outbound webhook toggle",
  });
  const setMeetingChannel = useAtomCommand(serverEnvironment.setBotMeetingChannel, {
    label: "bot meet toggle",
  });
  const listComposioApps = useAtomCommand(serverEnvironment.listBotComposioApps, {
    label: "bot editor composio apps",
  });
  const servers = bot.mcpServers ?? [];
  const telegram = bot.telegram;
  const outboundWebhook = bot.outboundWebhook;
  const meeting = bot.meeting;
  const meetingConfigured = meetingConfig?.configured === true;
  const meetingEnabled = meeting?.enabled === true;
  const activeMeeting = meeting?.activeSession;
  const composioConfigured = composio?.configured === true;
  const composioEnabled = bot.composioEnabled === true;
  const selectedToolkits = bot.composioToolkits ?? [];

  const refreshConnectedApps = async () => {
    const result = await listComposioApps({ environmentId, input: {} });
    if (result._tag === "Success" && result.value.supported) {
      setConnectedApps(result.value.apps.filter((app) => app.isActive));
    }
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Fetch active Composio apps from external server when shared Composio is enabled on this bot.
  useEffect(() => {
    if (!composioConfigured || !composio?.supportsAppManagement || !composioEnabled) return;
    let cancelled = false;
    void listComposioApps({ environmentId, input: {} }).then((result) => {
      if (cancelled) return;
      if (result._tag === "Success" && result.value.supported) {
        setConnectedApps(result.value.apps.filter((app) => app.isActive));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    composioConfigured,
    composio?.supportsAppManagement,
    composioEnabled,
    environmentId,
    listComposioApps,
  ]);

  const persistBotIntegrationUpdate = async (patch: {
    readonly mcpServers?: ReadonlyArray<BotMcpServerInput>;
    readonly composioEnabled?: boolean;
    readonly composioToolkits?: ReadonlyArray<string>;
  }): Promise<boolean> => {
    setBusy(true);
    const result = await upsertBot({
      environmentId,
      input: {
        id: bot.id,
        name: bot.name,
        persona: bot.persona,
        modelSelection: bot.modelSelection,
        runtimeMode: bot.runtimeMode,
        interactionMode: bot.interactionMode,
        enabled: bot.enabled,
        ...(patch.mcpServers === undefined ? {} : { mcpServers: [...patch.mcpServers] }),
        ...(patch.composioEnabled === undefined ? {} : { composioEnabled: patch.composioEnabled }),
        ...(patch.composioToolkits === undefined
          ? {}
          : { composioToolkits: [...patch.composioToolkits] }),
      },
    });
    setBusy(false);
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        reportBotFailure(gt("Could not save integration"), squashAtomCommandFailure(result));
      }
      return false;
    }
    return true;
  };

  const handleSave = async (next: BotMcpServerInput) => {
    const existingIndex = servers.findIndex((candidate) => candidate.id === next.id);
    const inputs = [...toMcpInputs(servers)];
    if (existingIndex === -1) inputs.push(next);
    else inputs[existingIndex] = next;
    const ok = await persistBotIntegrationUpdate({ mcpServers: inputs });
    if (ok) setEditor(null);
  };

  const handleToggle = async (target: BotMcpServer) => {
    if (busy) return;
    const inputs = toMcpInputs(servers).map((item) =>
      item.id === target.id ? { ...item, enabled: !item.enabled } : item,
    );
    await persistBotIntegrationUpdate({ mcpServers: inputs });
  };

  const handleDelete = async (target: BotMcpServer) => {
    if (busy) return;
    const message = `${gt('Remove "{name}"?', { name: target.name })}\n${gt("This bot will no longer be able to call its tools.")}`;
    const confirmed =
      (await requestConfirmDialog(message, { variant: "destructive" })) ?? window.confirm(message);
    if (!confirmed) return;
    const inputs = toMcpInputs(servers).filter((item) => item.id !== target.id);
    await persistBotIntegrationUpdate({ mcpServers: inputs });
  };

  const handleToggleComposio = async () => {
    if (busy) return;
    await persistBotIntegrationUpdate({ composioEnabled: !composioEnabled });
  };

  const handleToggleToolkit = async (slug: string) => {
    if (busy) return;
    const exists = selectedToolkits.includes(slug);
    const next = exists
      ? selectedToolkits.filter((candidate) => candidate !== slug)
      : [...selectedToolkits, slug];
    await persistBotIntegrationUpdate({ composioToolkits: next });
  };

  const handleAllowAllApps = async () => {
    if (busy || selectedToolkits.length === 0) return;
    await persistBotIntegrationUpdate({ composioToolkits: [] });
  };

  const handleToggleTelegram = async () => {
    if (busy || !telegram?.hasBotToken) return;
    setBusy(true);
    const result = await setTelegramChannel({
      environmentId,
      input: {
        botId: bot.id,
        enabled: !telegram.enabled,
        notifyOnWakes: telegram.notifyOnWakes,
      },
    });
    setBusy(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      reportBotFailure(gt("Could not update Telegram channel"), squashAtomCommandFailure(result));
    }
  };

  const handleToggleOutboundWebhook = async () => {
    if (busy || !outboundWebhook?.hasUrl) return;
    setBusy(true);
    const result = await setOutboundWebhook({
      environmentId,
      input: {
        botId: bot.id,
        format: outboundWebhook.format,
        enabled: !outboundWebhook.enabled,
        notifyOnWakes: outboundWebhook.notifyOnWakes,
      },
    });
    setBusy(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      reportBotFailure(gt("Could not update webhook"), squashAtomCommandFailure(result));
    }
  };

  const handleToggleMeeting = async () => {
    if (busy || !meetingConfigured) return;
    setBusy(true);
    const result = await setMeetingChannel({
      environmentId,
      input: {
        botId: bot.id,
        enabled: !meetingEnabled,
        autoJoinDesktop: meeting?.autoJoinDesktop ?? true,
      },
    });
    setBusy(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      reportBotFailure(gt("Could not update Google Meet"), squashAtomCommandFailure(result));
    }
  };

  const toolkitChoices = [
    ...new Set([...connectedApps.map((app) => app.slug), ...selectedToolkits]),
  ];

  return (
    <section className="space-y-3 border-t border-border pt-7">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-base leading-snug font-semibold tracking-tight text-foreground">
            <T>Integrations</T>
          </h3>
          <p className="text-xs leading-normal text-pretty text-muted-foreground">
            <T>Composio, messaging channels, and remote MCP servers for this bot.</T>
          </p>
        </div>
        <Button
          size="xs"
          variant="outline"
          disabled={!canEdit || busy || servers.length >= BOT_MCP_MAX_SERVERS}
          onClick={() => setEditor({ server: null })}
        >
          <PlusIcon />
          <T>Add integration</T>
        </Button>
      </div>

      <ul className="divide-y divide-border/70 rounded-lg border border-border bg-card shadow-xs/5 dark:bg-card/50">
        <li className="space-y-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div
              className={cn(
                "min-w-0 flex-1 space-y-0.5",
                composioConfigured && !composioEnabled && "opacity-60",
              )}
            >
              <p className="truncate text-sm font-medium">
                <T>Composio</T>
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {!composioConfigured ? (
                  <T>Save one API key to share across all bots.</T>
                ) : !composioEnabled ? (
                  <T>Account connected · off for this bot</T>
                ) : selectedToolkits.length === 0 ? (
                  <T>All connected apps enabled</T>
                ) : (
                  gt("Limited to {apps}", {
                    apps: selectedToolkits.map(formatComposioToolkitLabel).join(", "),
                  })
                )}
              </p>
            </div>
            <div className="-me-1.5 flex shrink-0 items-center gap-2">
              <Button
                size="xs"
                variant="ghost-muted"
                disabled={!canEdit || busy}
                onClick={() => setConfiguringComposio(true)}
              >
                <PlugIcon />
                {composioConfigured ? <T>Manage apps</T> : <T>Set up</T>}
              </Button>
              {composioConfigured ? (
                <Switch
                  checked={composioEnabled}
                  disabled={!canEdit || busy}
                  aria-label={gt("Enable Composio for this bot")}
                  onCheckedChange={() => void handleToggleComposio()}
                />
              ) : null}
            </div>
          </div>

          {composioConfigured && composioEnabled && composio?.supportsAppManagement ? (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-2.5">
              <Button
                size="xs"
                variant={selectedToolkits.length === 0 ? "secondary" : "ghost-muted"}
                disabled={!canEdit || busy}
                onClick={() => void handleAllowAllApps()}
              >
                <T>All apps</T>
              </Button>
              {toolkitChoices.map((slug) => {
                const active = selectedToolkits.includes(slug);
                return (
                  <Button
                    key={slug}
                    size="xs"
                    variant={active ? "secondary" : "outline"}
                    disabled={!canEdit || busy}
                    onClick={() => void handleToggleToolkit(slug)}
                  >
                    {active ? <CheckIcon /> : null}
                    {formatComposioToolkitLabel(slug)}
                  </Button>
                );
              })}
              {toolkitChoices.length === 0 ? (
                <span className="text-xs text-muted-foreground">
                  <T>
                    No apps connected yet. Click Manage apps to authorize Gmail, Slack, or GitHub.
                  </T>
                </span>
              ) : null}
            </div>
          ) : null}
        </li>

        <li className="flex items-center gap-3 px-4 py-3">
          <div
            className={cn(
              "min-w-0 flex-1 space-y-0.5",
              telegram?.hasBotToken && !telegram.enabled && "opacity-60",
            )}
          >
            <p className="truncate text-sm font-medium">
              <T>Telegram</T>
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {!telegram?.hasBotToken ? (
                <T>Chat from your phone and receive schedule or webhook replies.</T>
              ) : !telegram.enabled ? (
                telegram.botUsername ? (
                  gt("@{username} · paused", { username: telegram.botUsername })
                ) : (
                  <T>Paused</T>
                )
              ) : telegram.chatId ? (
                gt("@{username} · Paired with {chat}", {
                  username: telegram.botUsername ?? "bot",
                  chat: telegram.chatLabel ?? telegram.chatId,
                })
              ) : (
                gt("@{username} · Send /start in Telegram to pair", {
                  username: telegram.botUsername ?? "bot",
                })
              )}
            </p>
          </div>
          <div className="-me-1.5 flex shrink-0 items-center gap-2">
            <Button
              size="xs"
              variant="ghost-muted"
              disabled={!canEdit || busy}
              onClick={() => setConfiguringTelegram(true)}
            >
              <SendIcon />
              {telegram?.hasBotToken ? <T>Configure</T> : <T>Connect</T>}
            </Button>
            {telegram?.hasBotToken ? (
              <Switch
                checked={telegram.enabled}
                disabled={!canEdit || busy}
                aria-label={gt("Enable Telegram for this bot")}
                onCheckedChange={() => void handleToggleTelegram()}
              />
            ) : null}
          </div>
        </li>

        <li className="flex items-center gap-3 px-4 py-3">
          <div
            className={cn(
              "min-w-0 flex-1 space-y-0.5",
              outboundWebhook?.hasUrl && !outboundWebhook.enabled && "opacity-60",
            )}
          >
            <p className="truncate text-sm font-medium">
              <T>Notifications webhook</T>
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {!outboundWebhook?.hasUrl ? (
                <T>Post replies to Slack, Discord, or any HTTP webhook.</T>
              ) : !outboundWebhook.enabled ? (
                gt("{host} · paused", { host: outboundWebhook.hostLabel ?? "webhook" })
              ) : (
                gt("{format} · {host}", {
                  format: formatOutboundWebhookFormatLabel(outboundWebhook.format, gt),
                  host: outboundWebhook.hostLabel ?? "webhook",
                })
              )}
            </p>
          </div>
          <div className="-me-1.5 flex shrink-0 items-center gap-2">
            <Button
              size="xs"
              variant="ghost-muted"
              disabled={!canEdit || busy}
              onClick={() => setConfiguringWebhook(true)}
            >
              <WebhookIcon />
              {outboundWebhook?.hasUrl ? <T>Configure</T> : <T>Connect</T>}
            </Button>
            {outboundWebhook?.hasUrl ? (
              <Switch
                checked={outboundWebhook.enabled}
                disabled={!canEdit || busy}
                aria-label={gt("Enable notifications webhook for this bot")}
                onCheckedChange={() => void handleToggleOutboundWebhook()}
              />
            ) : null}
          </div>
        </li>

        <li className="flex items-center gap-3 px-4 py-3">
          <div
            className={cn(
              "min-w-0 flex-1 space-y-0.5",
              meetingConfigured && !meetingEnabled && "opacity-60",
            )}
          >
            <div className="flex items-center gap-2">
              <p className="truncate text-sm font-medium">
                <T>Google Meet</T>
              </p>
              {activeMeeting ? (
                <span className="inline-flex items-center gap-1 text-2xs font-medium text-success">
                  <span aria-hidden className="size-1.5 rounded-full bg-success" />
                  {formatMeetingStatusLabel(activeMeeting.status, gt)}
                </span>
              ) : null}
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {!meetingConfigured ? (
                <T>Join Google Meet calls automatically and summarize transcripts.</T>
              ) : activeMeeting ? (
                gt("{status} · {code}", {
                  status: formatMeetingStatusLabel(activeMeeting.status, gt),
                  code: activeMeeting.meetCode,
                })
              ) : !meetingEnabled ? (
                <T>Provider connected · off for this bot</T>
              ) : meeting?.autoJoinDesktop ? (
                gt("Auto-join on desktop · {provider}", {
                  provider: formatMeetingProviderLabel(meetingConfig?.provider ?? "recall"),
                })
              ) : (
                gt("Manual join · {provider}", {
                  provider: formatMeetingProviderLabel(meetingConfig?.provider ?? "recall"),
                })
              )}
            </p>
          </div>
          <div className="-me-1.5 flex shrink-0 items-center gap-2">
            <Button
              size="xs"
              variant="ghost-muted"
              disabled={!canEdit || busy}
              onClick={() => setConfiguringMeet(true)}
            >
              <VideoIcon />
              {meetingConfigured ? <T>Configure</T> : <T>Set up</T>}
            </Button>
            {meetingConfigured ? (
              <Switch
                checked={meetingEnabled}
                disabled={!canEdit || busy}
                aria-label={gt("Enable Google Meet for this bot")}
                onCheckedChange={() => void handleToggleMeeting()}
              />
            ) : null}
          </div>
        </li>

        {servers.map((server) => (
          <BotIntegrationRow
            key={server.id}
            environmentId={environmentId}
            botId={bot.id}
            server={server}
            disabled={!canEdit || busy}
            onToggle={() => void handleToggle(server)}
            onEdit={() => setEditor({ server })}
            onDelete={() => void handleDelete(server)}
          />
        ))}
      </ul>

      {editor ? (
        <BotMcpDialog
          key={editor.server?.id ?? "new"}
          environmentId={environmentId}
          botId={bot.id}
          server={editor.server}
          saving={busy}
          onClose={() => setEditor(null)}
          onSave={handleSave}
        />
      ) : null}
      {configuringComposio ? (
        <BotComposioConfigDialog
          environmentId={environmentId}
          config={composio}
          onClose={() => {
            setConfiguringComposio(false);
            if (composioConfigured && composio?.supportsAppManagement && composioEnabled) {
              void refreshConnectedApps();
            }
          }}
          onSaved={() => {
            if (composioEnabled) void refreshConnectedApps();
          }}
        />
      ) : null}
      {configuringTelegram ? (
        <BotTelegramDialog
          environmentId={environmentId}
          bot={bot}
          onClose={() => setConfiguringTelegram(false)}
        />
      ) : null}
      {configuringWebhook ? (
        <BotOutboundWebhookDialog
          environmentId={environmentId}
          bot={bot}
          onClose={() => setConfiguringWebhook(false)}
        />
      ) : null}
      {configuringMeet ? (
        <BotMeetDialog
          environmentId={environmentId}
          bot={bot}
          meetingConfig={meetingConfig}
          onClose={() => setConfiguringMeet(false)}
        />
      ) : null}
    </section>
  );
}

function BotIntegrationRow({
  environmentId,
  botId,
  server,
  disabled,
  onToggle,
  onEdit,
  onDelete,
}: {
  readonly environmentId: EnvironmentId;
  readonly botId: Bot["id"];
  readonly server: BotMcpServer;
  readonly disabled: boolean;
  readonly onToggle: () => void;
  readonly onEdit: () => void;
  readonly onDelete: () => void;
}) {
  const gt = useGT();
  const [testing, setTesting] = useState(false);
  const [toolCount, setToolCount] = useState<number | null>(null);
  const testMcpServer = useAtomCommand(serverEnvironment.testBotMcpServer, {
    label: "bot mcp test row",
  });

  const runTest = async () => {
    if (testing) return;
    setTesting(true);
    const result = await testMcpServer({
      environmentId,
      input: {
        botId,
        serverId: server.id,
        kind: server.kind,
        url: server.url,
        authHeaderName: server.authHeaderName ?? null,
      },
    });
    setTesting(false);
    if (result._tag === "Success") {
      setToolCount(result.value.toolCount);
      return;
    }
    if (!isAtomCommandInterrupted(result)) {
      setToolCount(null);
      reportBotFailure(gt("Connection failed"), squashAtomCommandFailure(result));
    }
  };

  const kindLabel = server.kind === "composio" ? gt("Composio") : gt("MCP");
  const showKindPrefix = server.name.trim().toLowerCase() !== kindLabel.trim().toLowerCase();

  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <div className={cn("min-w-0 flex-1 space-y-0.5", !server.enabled && "opacity-60")}>
        <p className="truncate text-sm font-medium">{server.name}</p>
        <p className="truncate text-xs text-muted-foreground tabular-nums">
          {showKindPrefix ? `${kindLabel} · ` : ""}
          {mcpHostLabel(server.url)}
          {toolCount !== null ? ` · ${gt("{count} tools", { count: toolCount })}` : ""}
        </p>
      </div>
      <div className="-me-1.5 flex shrink-0 items-center gap-2">
        <Button size="xs" variant="ghost-muted" disabled={testing} onClick={() => void runTest()}>
          <PlugIcon />
          {testing ? gt("Testing…") : gt("Test")}
        </Button>
        <Switch
          checked={server.enabled}
          disabled={disabled}
          aria-label={gt("Enable {name}", { name: server.name })}
          onCheckedChange={onToggle}
        />
        <Menu>
          <MenuTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost"
                disabled={disabled}
                aria-label={gt("Actions for {name}", { name: server.name })}
              />
            }
          >
            <MoreHorizontalIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem onClick={onEdit}>
              <PencilIcon />
              <T>Edit</T>
            </MenuItem>
            <MenuSeparator />
            <MenuItem variant="destructive" onClick={onDelete}>
              <Trash2Icon />
              <T context="verb, remove the integration">Remove</T>
            </MenuItem>
          </MenuPopup>
        </Menu>
      </div>
    </li>
  );
}
