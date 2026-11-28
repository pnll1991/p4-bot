import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  AuthOrchestrationOperateScope,
  BOT_NAME_MAX_LENGTH,
  BOT_NOTES_MAX_LENGTH,
  BOT_PERSONA_MAX_LENGTH,
  clampManagedRuntimeMode,
  type Bot,
  type BotAvatarId,
  type EnvironmentId,
  type ModelSelection,
  type RuntimeMode,
  type ScheduledTask,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useLocale, useMessages } from "gt-react";
import {
  MessageSquareIcon,
  MoreHorizontalIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { useState } from "react";

import { requestConfirmDialog } from "../../confirmDialog";
import { useClientSettings } from "../../hooks/useSettings";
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
import { BotAvatarPicker, resolveBotAvatar } from "./BotAvatarArt";
import { botTriggers } from "./bots.logic";
import { BotField, BotModelFields, useBotModelSelection } from "./BotModelFields";
import { BotAvatar, BotStatusLine } from "./BotStatusLine";
import { BotTriggerDialog } from "./BotTriggerDialog";

interface BotDraft {
  readonly name?: string;
  readonly persona?: string;
  readonly notes?: string;
  readonly avatar?: BotAvatarId;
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
  onDeleted,
}: {
  readonly environmentId: EnvironmentId;
  readonly bot: Bot;
  readonly onDeleted: () => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const managedPolicy = useServerConfigs().get(environmentId)?.managedPolicy;
  const canEdit = useAtomValue(serverEnvironment.upsertBot.permissionAtom(environmentId));
  const [draft, setDraft] = useState<BotDraft>({});
  const [busy, setBusy] = useState(false);
  const upsertBot = useAtomCommand(serverEnvironment.upsertBot, { label: "bot update" });
  const setEnabled = useAtomCommand(serverEnvironment.setBotEnabled, { label: "bot enabled" });
  const deleteBot = useAtomCommand(serverEnvironment.deleteBot, { label: "bot delete" });
  const wakeBot = useAtomCommand(serverEnvironment.wakeBot, { label: "bot open chat" });

  const name = draft.name ?? bot.name;
  const persona = draft.persona ?? bot.persona;
  const notes = draft.notes ?? bot.notes;
  const avatar = draft.avatar ?? resolveBotAvatar(bot.avatar, bot.id);
  const runtimeMode = draft.runtimeMode ?? bot.runtimeMode;
  const selection = useBotModelSelection(environmentId, draft.modelSelection ?? bot.modelSelection);
  const dirty =
    (draft.name !== undefined && draft.name !== bot.name) ||
    (draft.persona !== undefined && draft.persona !== bot.persona) ||
    (draft.notes !== undefined && draft.notes !== bot.notes) ||
    (draft.avatar !== undefined && draft.avatar !== resolveBotAvatar(bot.avatar, bot.id)) ||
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

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-5 pt-6 pb-12 sm:px-6">
      <div className="flex flex-wrap items-center gap-3.5 border-b border-border/60 pb-5">
        <BotAvatar
          name={name}
          avatar={avatar}
          seed={bot.id}
          paused={!bot.enabled}
          className="size-11"
        />
        <div className="min-w-0 flex-1 space-y-0.5">
          <h2 className="truncate text-lg leading-snug font-semibold tracking-tight">
            {name.trim() || bot.name}
          </h2>
          <p className="truncate text-xs text-muted-foreground tabular-nums">
            <BotStatusLine bot={bot} environmentId={environmentId} />
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            size="sm"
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

      <fieldset disabled={busy || !canEdit} className="min-w-0 space-y-4">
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
            disabled={busy || !canEdit}
            onChange={(next) => setDraft((current) => ({ ...current, avatar: next }))}
          />
        </BotField>
        <BotField label={gt("Who it is and what it does")} htmlFor="bot-persona">
          <Textarea
            id="bot-persona"
            className="max-h-72 overflow-y-auto"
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
            className="max-h-72 overflow-y-auto"
            maxLength={BOT_NOTES_MAX_LENGTH}
            placeholder={gt("Empty. The bot writes here to remember things between wakes.")}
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
        {dirty || busy ? (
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

      <BotTriggers environmentId={environmentId} bot={bot} canEdit={canEdit} />
    </div>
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
    <section className="space-y-3 border-t border-border/60 pt-6">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">
            <T>Triggers</T>
          </h3>
          <p className="text-xs text-muted-foreground">
            <T>Schedules that wake this bot with a message.</T>
          </p>
        </div>
        <Button
          size="xs"
          variant="ghost-muted"
          disabled={!canEdit || tasks.data === null}
          onClick={() => setEditor({ task: null })}
        >
          <PlusIcon className="size-3" />
          <T>New trigger</T>
        </Button>
      </div>
      {tasks.error ? (
        <p className="text-sm text-destructive" role="status">
          {tasks.error}
        </p>
      ) : null}
      {triggers.length === 0 && tasks.data !== null ? (
        <p className="rounded-lg border border-dashed border-border/60 px-4 py-5 text-center text-xs text-muted-foreground">
          <T>No triggers yet. The bot only wakes when you open its chat.</T>
        </p>
      ) : (
        <ul className="divide-y divide-border/50 rounded-lg border border-border/60">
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
      )}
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
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const [busy, setBusy] = useState(false);
  const toggle = useAtomCommand(serverEnvironment.setScheduledTaskEnabled, {
    label: "bot trigger enabled",
  });
  const remove = useAtomCommand(serverEnvironment.deleteScheduledTask, {
    label: "bot trigger delete",
  });
  const isWebhook = task.schedule.type === "webhook";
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
      <div className="min-w-0 flex-1">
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
      {isWebhook ? <Badge variant="outline">{gt("Webhook")}</Badge> : null}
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
          <MoreHorizontalIcon className="size-4" />
        </MenuTrigger>
        <MenuPopup align="end">
          {isWebhook ? null : (
            <>
              <MenuItem onClick={onEdit}>
                <PencilIcon />
                <T>Edit</T>
              </MenuItem>
              <MenuSeparator />
            </>
          )}
          <MenuItem onClick={() => void act("delete")}>
            <Trash2Icon />
            <T context="verb, delete the trigger">Delete</T>
          </MenuItem>
        </MenuPopup>
      </Menu>
    </li>
  );
}
