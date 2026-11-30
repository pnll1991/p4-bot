import {
  isBotAvatarImage,
  type Bot,
  type BotAvatarValue,
  type EnvironmentId,
} from "@t3tools/contracts";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useMessages } from "gt-react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useThreadShell } from "../../state/entities";
import { cn } from "../../lib/utils";
import { BotAvatarGlyph, resolveBotAvatar } from "./BotAvatarArt";
import { botStatus, botStatusLabel, isBotThreadWorking } from "./bots.logic";

export function BotAvatar({
  name,
  avatar,
  seed,
  paused = false,
  className,
}: {
  readonly name: string;
  readonly avatar?: BotAvatarValue | null | undefined;
  readonly seed?: string | undefined;
  readonly paused?: boolean;
  readonly className?: string;
}) {
  const resolved = resolveBotAvatar(avatar, seed ?? name);
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-9 shrink-0 overflow-hidden rounded-lg ring-1 ring-inset ring-foreground/10",
        className,
      )}
    >
      <span className={cn("inline-flex size-full", paused && "opacity-55 saturate-50")}>
        {isBotAvatarImage(resolved) ? (
          <img src={resolved} alt="" className="size-full object-cover" />
        ) : (
          <BotAvatarGlyph avatar={resolved} />
        )}
      </span>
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
    <span
      className={cn(
        "tabular-nums",
        status.kind === "working" && "font-medium text-info-foreground",
      )}
    >
      {botStatusLabel(status, Date.parse(`${nowMinute}:00.000Z`), messages)}
    </span>
  );
}
