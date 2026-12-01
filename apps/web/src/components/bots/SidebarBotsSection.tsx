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
import { memo, useId, useState } from "react";

import { textDirection } from "~/textDirection";
import { cn } from "../../lib/utils";
import { waitForThreadShell } from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { buildThreadRouteParams, isThreadRoutePathname } from "../../threadRoutes";
import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarGroup, SidebarMenuButton, useSidebar } from "../ui/sidebar";
import { reportBotFailure } from "./botActions";
import { BotCreateDialog } from "./BotCreateDialog";
import { visibleSidebarBotEntries } from "./bots.logic";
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
  const listId = useId();

  const createEnvironmentId =
    primaryEnvironmentId !== null && botEnvironmentIds.includes(primaryEnvironmentId)
      ? primaryEnvironmentId
      : (botEnvironmentIds[0] ?? null);
  const canCreate = useAtomValue(
    serverEnvironment.upsertBot.permissionAtom(createEnvironmentId ?? ("" as EnvironmentId)),
  );

  const totalBots = entries.length;
  if (
    botEnvironmentIds.length === 0 ||
    createEnvironmentId === null ||
    (!canCreate && totalBots === 0)
  ) {
    return null;
  }

  const showEmptyCta = expanded && loaded && totalBots === 0 && canCreate;
  const showHeaderCreate = canCreate && loaded && !showEmptyCta;
  const showCollapsedCount = !expanded && totalBots > 0;
  const visibleEntries = visibleSidebarBotEntries(entries, expanded);
  const hasVisibleRows = visibleEntries.length > 0 || showEmptyCta;

  const closeMobileSidebar = () => {
    if (isMobile) setOpenMobile(false);
  };

  return (
    <SidebarGroup>
      <div className="group/bots-header relative">
        <CollapsibleSectionHeader
          expanded={expanded}
          aria-controls={hasVisibleRows ? listId : undefined}
          onClick={() => setExpanded((current) => !current)}
          accessory={
            showCollapsedCount ? (
              <span className="text-2xs font-normal tabular-nums text-secondary-label transition-colors group-hover/section-header:text-sidebar-foreground group-focus-visible/section-header:text-sidebar-foreground">
                {totalBots}
              </span>
            ) : undefined
          }
        >
          <T>Bots</T>
        </CollapsibleSectionHeader>
        {showHeaderCreate ? (
          <span
            className={cn(
              "absolute inset-y-0 flex items-center",
              showCollapsedCount
                ? "pointer-events-none end-11 opacity-0 transition-opacity group-has-focus-visible/bots-header:pointer-events-auto group-has-focus-visible/bots-header:opacity-100 group-any-hover/bots-header:pointer-events-auto group-any-hover/bots-header:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100"
                : "end-6",
            )}
          >
            <SharedTooltipTrigger
              render={
                <SidebarMenuButton
                  size="icon-xs"
                  aria-label={gt("New bot")}
                  onClick={() => setCreating(true)}
                />
              }
              label={gt("New bot")}
            >
              <PlusIcon aria-hidden className="size-3 stroke-2" />
            </SharedTooltipTrigger>
          </span>
        ) : null}
      </div>
      {hasVisibleRows ? (
        <ul id={listId} className="mt-0.5 flex flex-col gap-0.5" aria-label={gt("Bots")}>
          {showEmptyCta ? (
            <li>
              <button
                type="button"
                onClick={() => setCreating(true)}
                className="group/new-bot flex h-8 w-full cursor-pointer items-center gap-(--sidebar-control-gap) rounded-(--control-radius) px-(--sidebar-row-content-inset) text-left text-sm font-medium text-sidebar-foreground/75 transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:text-sidebar-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <PlusIcon
                  aria-hidden
                  className="size-4 shrink-0 text-(--sidebar-icon-color) transition-colors group-hover/new-bot:text-sidebar-foreground group-focus-visible/new-bot:text-sidebar-foreground"
                />
                <span className="truncate">
                  <T>New bot</T>
                </span>
              </button>
            </li>
          ) : (
            visibleEntries.map(({ environmentId, bot }) => (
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
      <div
        aria-hidden
        className={cn(
          "mx-(--sidebar-row-content-inset) h-px bg-sidebar-border/75 dark:bg-sidebar-border",
          hasVisibleRows ? "mt-2.5" : "mt-1.5",
        )}
      />
      {creating ? (
        <BotCreateDialog
          environmentId={createEnvironmentId}
          onClose={() => setCreating(false)}
          onCreated={(bot) => {
            setCreating(false);
            setExpanded(true);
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
      const params = new URLSearchParams(location.searchStr);
      if (params.get("bot") !== bot.id) return false;
      const env = params.get("env");
      return env === null || env === environmentId;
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
          ? "bg-sidebar-row-active text-sidebar-foreground light:ring-1 light:ring-inset light:ring-sidebar-border"
          : isSettingsActive
            ? "bg-sidebar-row-selected text-sidebar-foreground light:ring-1 light:ring-inset light:ring-sidebar-border"
            : "hover:bg-sidebar-row-hover",
      )}
    >
      <button
        type="button"
        disabled={opening}
        aria-busy={opening || undefined}
        onClick={() => void openChat()}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-(--control-radius) py-1 ps-(--sidebar-row-content-inset) pe-10 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-64 sm:pe-9"
      >
        <BotAvatar
          name={bot.name}
          avatar={bot.avatar}
          seed={bot.id}
          paused={!bot.enabled}
          className="size-6 rounded-md"
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <span
            dir={textDirection(bot.name)}
            className={cn(
              "block truncate text-sm leading-4.5 transition-colors",
              isChatActive || isSettingsActive ? "font-medium" : "font-normal",
              isChatActive || isSettingsActive
                ? bot.enabled
                  ? "text-sidebar-foreground"
                  : "text-sidebar-foreground/80"
                : bot.enabled
                  ? "text-sidebar-foreground/75 group-hover/bot:text-sidebar-foreground group-has-focus-visible/bot:text-sidebar-foreground"
                  : "text-sidebar-foreground/65 group-hover/bot:text-sidebar-foreground/85 group-has-focus-visible/bot:text-sidebar-foreground/85",
            )}
          >
            {bot.name}
          </span>
          <span className="block truncate text-2xs leading-3.5 text-secondary-label">
            <BotStatusLine bot={bot} environmentId={environmentId} />
          </span>
        </span>
      </button>
      <div
        className={cn(
          "pointer-events-none absolute end-1 flex items-center opacity-0 transition-opacity group-has-focus-visible/bot:pointer-events-auto group-has-focus-visible/bot:opacity-100 group-any-hover/bot:pointer-events-auto group-any-hover/bot:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100",
          isSettingsActive && "pointer-events-auto opacity-100",
        )}
      >
        <SharedTooltipTrigger
          render={
            <SidebarMenuButton
              size="icon-xs"
              isActive={isSettingsActive}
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
