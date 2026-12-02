import { msg, plural, T, useGT, useLocale, useMessages } from "gt-react";
import type { Dispatch, ReactNode, SetStateAction } from "react";

import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { type DraftState, weekdayShortLabel } from "./scheduledTasksSettings.logic";

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
const WEEKDAY_SHORT = [
  msg({ context: "two-letter Sunday" })`Su`,
  msg({ context: "two-letter Monday" })`Mo`,
  msg({ context: "two-letter Tuesday" })`Tu`,
  msg({ context: "two-letter Wednesday" })`We`,
  msg({ context: "two-letter Thursday" })`Th`,
  msg({ context: "two-letter Friday" })`Fr`,
  msg({ context: "two-letter Saturday" })`Sa`,
] as const;

export function Field({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  hint?: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="flex items-baseline justify-between" htmlFor={htmlFor}>
        <span>{label}</span>
        {hint ? (
          <span className="font-normal text-2xs text-muted-foreground/80">{hint}</span>
        ) : null}
      </Label>
      {children}
    </div>
  );
}

/** The inputs of an interval, fixed-time or one-time schedule; webhooks have their own fields. */
export function ScheduleTimeFields({
  draft,
  setDraft,
  timeZoneLabel,
}: {
  readonly draft: DraftState;
  readonly setDraft: Dispatch<SetStateAction<DraftState>>;
  readonly timeZoneLabel: string | undefined;
}) {
  const messages = useMessages();
  const locale = useLocale();
  const gt = useGT();
  if (draft.scheduleMode === "once") {
    return (
      <div className="flex items-center gap-2">
        <Label htmlFor="scheduled-task-run-at">
          <T>Run on</T>
        </Label>
        <Input
          type="datetime-local"
          id="scheduled-task-run-at"
          nativeInput
          className="w-56"
          value={draft.runAt}
          onChange={(event) => setDraft((current) => ({ ...current, runAt: event.target.value }))}
        />
      </div>
    );
  }
  if (draft.scheduleMode === "fixed") {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <Label htmlFor="scheduled-task-time">
            <T>Run at</T>
          </Label>
          <Input
            type="time"
            id="scheduled-task-time"
            aria-describedby={timeZoneLabel === undefined ? undefined : "scheduled-task-time-zone"}
            nativeInput
            className="w-32"
            value={draft.timeOfDay}
            onChange={(event) =>
              setDraft((current) => ({ ...current, timeOfDay: event.target.value }))
            }
          />
          {timeZoneLabel === undefined ? null : (
            <span id="scheduled-task-time-zone" className="text-xs text-muted-foreground">
              {timeZoneLabel}
            </span>
          )}
          <span className="text-xs text-muted-foreground">
            <T context="between the run time and the weekday buttons, as in Run at 9:00 on Mon Wed">
              on
            </T>
          </span>
        </div>
        <ToggleGroup
          multiple
          variant="outline"
          size="sm"
          aria-label={gt`Days to run`}
          value={[...draft.weekdays].map(String)}
          onValueChange={(values) => {
            if (values.length === 0) return;
            setDraft((current) => ({ ...current, weekdays: new Set(values.map(Number)) }));
          }}
        >
          {WEEKDAY_ORDER.map((day) => (
            <Toggle key={day} value={String(day)} aria-label={weekdayShortLabel(day, locale)}>
              {messages(WEEKDAY_SHORT[day])}
            </Toggle>
          ))}
        </ToggleGroup>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor="scheduled-task-interval">
        <T>Run every</T>
      </Label>
      <Input
        type="number"
        id="scheduled-task-interval"
        nativeInput
        min={1}
        step="any"
        className="w-24"
        value={draft.intervalMinutes}
        onChange={(event) =>
          setDraft((current) => ({ ...current, intervalMinutes: event.target.value }))
        }
      />
      <span className="text-xs text-muted-foreground">
        {gt`${plural(
          { count: Number(draft.intervalMinutes) },
          {
            one: "minute",
            other: "minutes",
          },
        )}`}
      </span>
    </div>
  );
}
