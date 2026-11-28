import type { Bot, EnvironmentId } from "@t3tools/contracts";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useMessages } from "gt-react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useThreadShell } from "../../state/entities";
import { cn } from "../../lib/utils";
import { botInitial, botStatus, botStatusLabel, isBotThreadWorking } from "./bots.logic";

export function BotAvatar({
  name,
  className,
}: {
  readonly name: string;
  readonly className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-medium text-secondary-foreground",
        className,
      )}
    >
      {botInitial(name)}
    </span>
  );
}

/** Paused, Working, Woke 5m ago, or Never woken. Reads only this bot's home thread. */
export function BotStatusLine({
  bot,
  environmentId,
}: {
  readonly bot: Bot;
  readonly environmentId: EnvironmentId;
}) {
  const messages = useMessages();
  // The minute tick keeps "Woke 5m ago" current without caching a render-time Date.now().
  const nowMinute = useNowMinute();
  const thread = useThreadShell(
    bot.threadId === null ? null : scopeThreadRef(environmentId, bot.threadId),
  );
  const status = botStatus(bot, isBotThreadWorking(thread));
  return (
    <span className={cn(status.kind === "working" && "text-info-foreground")}>
      {botStatusLabel(status, Date.parse(`${nowMinute}:00.000Z`), messages)}
    </span>
  );
}
