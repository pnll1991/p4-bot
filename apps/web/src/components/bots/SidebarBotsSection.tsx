import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { Bot, EnvironmentId } from "@t3tools/contracts";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { PlusIcon, Settings2Icon } from "lucide-react";
import { memo, useState } from "react";

import { cn } from "../../lib/utils";
import { waitForThreadShell } from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { buildThreadRouteParams, isThreadRoutePathname } from "../../threadRoutes";
import { Button } from "../ui/button";
import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarGroup, useSidebar } from "../ui/sidebar";
import { reportBotFailure } from "./botActions";
import { BotCreateDialog } from "./BotCreateDialog";
import { BotAvatar, BotStatusLine } from "./BotStatusLine";
import { useBotEnvironmentIds, useSidebarBots } from "./useBotEnvironmentIds";

/** Sidebar Bots section shown whenever at least one connected server has Bots enabled in Labs. */
export const SidebarBotsSection = memo(function SidebarBotsSection() {
  const gt = useGT();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebar();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const botEnvironmentIds = useBotEnvironmentIds();
  const { entries, loaded } = useSidebarBots();
  const [expanded, setExpanded] = useState(true);
  const [creating, setCreating] = useState(false);

  const createEnvironmentId =
    primaryEnvironmentId !== null && botEnvironmentIds.includes(primaryEnvironmentId)
      ? primaryEnvironmentId
      : (botEnvironmentIds[0] ?? null);
  const canCreate = useAtomValue(
    serverEnvironment.upsertBot.permissionAtom(createEnvironmentId ?? ("" as EnvironmentId)),
  );

  if (botEnvironmentIds.length === 0 || createEnvironmentId === null) {
    return null;
  }

  const totalBots = entries.length;
  const showEmptyCta = expanded && loaded && totalBots === 0 && canCreate;
  const showHeaderCreate = canCreate && !showEmptyCta;
  const showCollapsedCount = !expanded && totalBots > 0;
  const hasVisibleRows = expanded && (totalBots > 0 || showEmptyCta);

  const closeMobileSidebar = () => {
    if (isMobile) setOpenMobile(false);
  };

  return (
    <SidebarGroup>
      <div className="group/bots-header relative mx-0.5">
        <CollapsibleSectionHeader
          expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
          accessory={
            showCollapsedCount ? (
              <span
                className={cn(
                  "font-normal tabular-nums",
                  showHeaderCreate &&
                    "group-hover/bots-header:invisible group-has-focus-visible/bots-header:invisible pointer-coarse:invisible",
                )}
              >
                {totalBots}
              </span>
            ) : undefined
          }
        >
          <T>Bots</T>
        </CollapsibleSectionHeader>
        {showHeaderCreate ? (
          <span className="pointer-events-none absolute inset-y-0 right-6 flex items-center opacity-0 transition-opacity group-has-focus-visible/bots-header:pointer-events-auto group-has-focus-visible/bots-header:opacity-100 group-hover/bots-header:pointer-events-auto group-hover/bots-header:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100">
            <span className="flex rounded-(--control-radius) bg-sidebar">
              <SharedTooltipTrigger
                render={
                  <Button
                    size="icon-xs"
                    variant="ghost-muted"
                    aria-label={gt("New bot")}
                    onClick={() => setCreating(true)}
                  />
                }
                label={gt("New bot")}
              >
                <PlusIcon aria-hidden />
              </SharedTooltipTrigger>
            </span>
          </span>
        ) : null}
      </div>
      {hasVisibleRows ? (
        <ul className="mt-0.5 flex flex-col gap-0.5" aria-label={gt("Bots")}>
          {showEmptyCta ? (
            <li>
              <button
                type="button"
                onClick={() => setCreating(true)}
                className="group/new-bot flex h-8 w-full cursor-pointer items-center gap-(--sidebar-control-gap) rounded-(--control-radius) px-(--sidebar-row-content-inset) text-left text-sm font-medium text-sidebar-foreground/80 transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <PlusIcon
                  aria-hidden
                  className="size-4 shrink-0 text-(--sidebar-icon-color) transition-colors group-hover/new-bot:text-sidebar-foreground"
                />
                <span className="truncate">
                  <T>New bot</T>
                </span>
              </button>
            </li>
          ) : (
            entries.map(({ environmentId, bot }) => (
              <SidebarBotRow
                key={`${environmentId}:${bot.id}`}
                environmentId={environmentId}
                bot={bot}
                onNavigate={closeMobileSidebar}
              />
            ))
          )}
        </ul>
      ) : null}
      {creating ? (
        <BotCreateDialog
          environmentId={createEnvironmentId}
          onClose={() => setCreating(false)}
          onCreated={(bot) => {
            setCreating(false);
            closeMobileSidebar();
            void navigate({ to: "/bots", search: { env: createEnvironmentId, bot: bot.id } });
          }}
        />
      ) : null}
    </SidebarGroup>
  );
});

function SidebarBotRow({
  environmentId,
  bot,
  onNavigate,
}: {
  readonly environmentId: EnvironmentId;
  readonly bot: Bot;
  readonly onNavigate: () => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const [opening, setOpening] = useState(false);
  const wakeBot = useAtomCommand(serverEnvironment.wakeBot, { label: "bot open chat" });
  const isChatActive = useLocation({
    select: (location) =>
      bot.threadId !== null &&
      isThreadRoutePathname(location.pathname, scopeThreadRef(environmentId, bot.threadId)),
  });
  const isSettingsActive = useLocation({
    select: (location) => {
      if (location.pathname !== "/bots") return false;
      return new URLSearchParams(location.searchStr).get("bot") === bot.id;
    },
  });

  const openChat = async () => {
    if (opening) return;
    if (bot.threadId === null && !bot.enabled) {
      onNavigate();
      void navigate({ to: "/bots", search: { env: environmentId, bot: bot.id } });
      return;
    }
    setOpening(true);
    let threadId = bot.threadId;
    if (threadId === null) {
      const result = await wakeBot({ environmentId, input: { id: bot.id } });
      if (result._tag === "Failure") {
        setOpening(false);
        if (!isAtomCommandInterrupted(result)) {
          reportBotFailure(gt("Could not open the chat"), squashAtomCommandFailure(result));
        }
        return;
      }
      threadId = result.value.threadId;
    }
    const ref = scopeThreadRef(environmentId, threadId);
    await waitForThreadShell(ref);
    setOpening(false);
    onNavigate();
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
  };

  return (
    <li
      className={cn(
        "group/bot relative flex items-center rounded-(--control-radius) transition-colors",
        isChatActive
          ? "bg-sidebar-row-active text-sidebar-foreground light:ring-1 light:ring-inset light:ring-sidebar-border/70"
          : isSettingsActive
            ? "bg-sidebar-row-selected text-sidebar-foreground light:ring-1 light:ring-inset light:ring-sidebar-border/70"
            : "hover:bg-sidebar-row-hover",
      )}
    >
      <button
        type="button"
        disabled={opening}
        aria-busy={opening || undefined}
        onClick={() => void openChat()}
        className={cn(
          "flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-(--control-radius) px-(--sidebar-row-content-inset) py-1.5 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-60 group-has-focus-visible/bot:pr-9 group-any-hover/bot:pr-9 pointer-coarse:pr-9",
          isSettingsActive && "pr-9",
        )}
      >
        <BotAvatar
          name={bot.name}
          avatar={bot.avatar}
          seed={bot.id}
          paused={!bot.enabled}
          className="size-7 rounded-md"
        />
        <span className="min-w-0 flex-1 space-y-0.5">
          <span
            className={cn(
              "block truncate text-sm leading-snug transition-colors",
              bot.enabled || isChatActive || isSettingsActive ? "font-medium" : "font-normal",
              isChatActive || isSettingsActive
                ? bot.enabled
                  ? "text-sidebar-foreground"
                  : "text-sidebar-foreground/80"
                : bot.enabled
                  ? "text-sidebar-foreground/85 group-hover/bot:text-sidebar-foreground group-has-focus-visible/bot:text-sidebar-foreground"
                  : "text-sidebar-muted-foreground group-hover/bot:text-sidebar-foreground/85 group-has-focus-visible/bot:text-sidebar-foreground/85",
            )}
          >
            {bot.name}
          </span>
          <span
            className={cn(
              "block truncate text-xs leading-4",
              bot.enabled ? "text-secondary-label" : "text-sidebar-muted-foreground/75",
            )}
          >
            <BotStatusLine bot={bot} environmentId={environmentId} />
          </span>
        </span>
      </button>
      <div
        className={cn(
          "pointer-events-none absolute right-1.5 flex items-center opacity-0 transition-opacity group-has-focus-visible/bot:pointer-events-auto group-has-focus-visible/bot:opacity-100 group-any-hover/bot:pointer-events-auto group-any-hover/bot:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100",
          isSettingsActive && "pointer-events-auto opacity-100",
        )}
      >
        <SharedTooltipTrigger
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              data-pressed={isSettingsActive ? "" : undefined}
              aria-label={gt("Configure {name}", { name: bot.name })}
              onClick={() => {
                onNavigate();
                void navigate({ to: "/bots", search: { env: environmentId, bot: bot.id } });
              }}
            />
          }
          label={gt("Configure {name}", { name: bot.name })}
        >
          <Settings2Icon aria-hidden />
        </SharedTooltipTrigger>
      </div>
    </li>
  );
}
