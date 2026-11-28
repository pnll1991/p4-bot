import { scheduleTimeZoneLabel } from "@t3tools/client-runtime/scheduled-task-time-zone";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  MIN_SCHEDULED_TASK_INTERVAL_MS,
  ProjectId,
  type Bot,
  type EnvironmentId,
  type ScheduledTask,
  type ScheduledTaskUpsertInput,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useRef, useState } from "react";

import { useEnvironment } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  EMPTY_DRAFT,
  scheduleDraftErrors,
  scheduleFromDraft,
  taskToDraft,
  toDateTimeLocalValue,
  type DraftState,
  type ScheduleMode,
} from "../settings/scheduledTasksSettings.logic";
import { Field, ScheduleTimeFields } from "../settings/ScheduleTimeFields";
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
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { reportBotFailure } from "./botActions";

/** Adds or edits a schedule or webhook that wakes the bot. */
export function BotTriggerDialog({
  environmentId,
  bot,
  task,
  timeZone,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly bot: Bot;
  readonly task: ScheduledTask | null;
  readonly timeZone: string | undefined;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const environment = useEnvironment(environmentId);
  // Older servers reject one-time schedules, so offer Once only where it can save.
  const offersOnce =
    environment?.serverConfig?.environment.capabilities.oneTimeSchedules === true ||
    task?.schedule.type === "once";
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const [draft, setDraft] = useState<DraftState>(() =>
    task === null ? { ...EMPTY_DRAFT } : taskToDraft(task),
  );
  const upsertTask = useAtomCommand(serverEnvironment.upsertScheduledTask, {
    label: "bot trigger upsert",
  });

  const submit = async () => {
    if (pending.current) return;
    if (!draft.title.trim() || !draft.prompt.trim()) {
      reportBotFailure(gt("Trigger is incomplete"), gt("Add a name and what the bot should do."));
      return;
    }
    const schedule = scheduleFromDraft(draft);
    if (schedule === null) {
      for (const error of scheduleDraftErrors(draft))
        reportBotFailure(error.title, error.description);
      return;
    }
    if (
      schedule.type === "interval" &&
      (!Number.isSafeInteger(schedule.everyMs) || schedule.everyMs < MIN_SCHEDULED_TASK_INTERVAL_MS)
    ) {
      reportBotFailure(gt("Invalid interval"), gt("Enter an interval of at least one minute."));
      return;
    }
    // The server resolves the bot's Scratch home and modes; these satisfy the task input shape.
    const input: ScheduledTaskUpsertInput = {
      ...(task === null ? {} : { id: task.id, requireExisting: true }),
      title: draft.title.trim(),
      prompt: draft.prompt.trim(),
      enabled: draft.enabled,
      schedule,
      projectId: ProjectId.make("bot-home"),
      workspaceStrategy: { type: "root" },
      modelSelection: bot.modelSelection,
      runtimeMode: bot.runtimeMode,
      interactionMode: bot.interactionMode,
      botId: bot.id,
      creationSource: "web",
    };
    pending.current = true;
    setSaving(true);
    const result = await upsertTask({ environmentId, input });
    setSaving(false);
    if (result._tag === "Failure") {
      pending.current = false;
      if (!isAtomCommandInterrupted(result)) {
        reportBotFailure(gt("Could not save trigger"), squashAtomCommandFailure(result));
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
          <DialogTitle>{task === null ? gt("New trigger") : gt("Edit trigger")}</DialogTitle>
          <DialogDescription>
            <T>
              Wake the bot on a schedule or incoming webhook with a message telling it what to do.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <fieldset disabled={saving} className="min-w-0 space-y-5">
            <Field label={gt("Name")} htmlFor="scheduled-task-title">
              <Input
                id="scheduled-task-title"
                placeholder={gt("e.g. Morning check-in")}
                value={draft.title}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, title: event.target.value }))
                }
              />
            </Field>
            <Field label={gt("Message")} htmlFor="scheduled-task-prompt">
              <Textarea
                id="scheduled-task-prompt"
                className="max-h-64 overflow-y-auto"
                placeholder={gt("What should the bot do when it wakes?")}
                value={draft.prompt}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, prompt: event.target.value }))
                }
              />
            </Field>
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label>
                  <T>Schedule</T>
                </Label>
                <ToggleGroup
                  aria-label={gt("Schedule type")}
                  value={[draft.scheduleMode]}
                  onValueChange={(values) => {
                    const mode = values[0] as ScheduleMode | undefined;
                    if (
                      mode !== "fixed" &&
                      mode !== "once" &&
                      mode !== "interval" &&
                      mode !== "webhook"
                    ) {
                      return;
                    }
                    setDraft((current) => {
                      const suggested =
                        mode === "once" && !current.runAt
                          ? new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000)
                          : null;
                      return {
                        ...current,
                        scheduleMode: mode,
                        ...(suggested === null
                          ? {}
                          : {
                              runAt: toDateTimeLocalValue(suggested),
                              savedRunAt: suggested.toISOString(),
                            }),
                      };
                    });
                  }}
                >
                  <Toggle value="fixed">
                    <T>At a time</T>
                  </Toggle>
                  {offersOnce || draft.scheduleMode === "once" ? (
                    <Toggle value="once">
                      <T>Once</T>
                    </Toggle>
                  ) : null}
                  <Toggle value="interval">
                    <T>Every interval</T>
                  </Toggle>
                  <Toggle value="webhook">
                    <T>Webhook</T>
                  </Toggle>
                </ToggleGroup>
              </div>
              {draft.scheduleMode === "webhook" ? (
                <p className="text-xs text-muted-foreground">
                  <T>
                    Saving creates a webhook URL you can copy into GitHub, Linear, or Composio. Use{" "}
                    {"{{body}}"} or {"{{body.path}}"} in the message to pass payload fields.
                  </T>
                </p>
              ) : (
                <ScheduleTimeFields
                  draft={draft}
                  setDraft={setDraft}
                  timeZoneLabel={scheduleTimeZoneLabel(timeZone)}
                />
              )}
            </div>
          </fieldset>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" size="sm" disabled={saving} />}>
            <T>Cancel</T>
          </DialogClose>
          <Button size="sm" disabled={saving} onClick={() => void submit()}>
            {task === null ? gt("Add trigger") : gt("Save trigger")}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
