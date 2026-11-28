import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { Bot, EnvironmentId } from "@t3tools/contracts";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { PlusIcon, Settings2Icon } from "lucide-react";
import { memo, useState } from "react";

import { cn } from "../../lib/utils";
import { waitForThreadShell } from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { buildThreadRouteParams, isThreadRoutePathname } from "../../threadRoutes";
import { SidebarHeaderIconButton } from "../sidebar/SidebarThreadHeader";
import { Button } from "../ui/button";
import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarGroup, useSidebar } from "../ui/sidebar";
import { reportBotFailure } from "./botActions";
import { BotCreateDialog } from "./BotCreateDialog";
import { sortBots } from "./bots.logic";
import { BotAvatar, BotStatusLine } from "./BotStatusLine";
import { useBotEnvironmentIds } from "./useBotEnvironmentIds";

/** Sidebar Bots section shown whenever at least one connected server has Bots enabled in Labs. */
export const SidebarBotsSection = memo(function SidebarBotsSection() {
  const gt = useGT();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebar();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const botEnvironmentIds = useBotEnvironmentIds();
  const [expanded, setExpanded] = useState(true);
  const [creating, setCreating] = useState(false);

  const createEnvironmentId =
    primaryEnvironmentId !== null && botEnvironmentIds.includes(primaryEnvironmentId)
      ? primaryEnvironmentId
      : (botEnvironmentIds[0] ?? null);
  const canCreate = useAtomValue(
    serverEnvironment.upsertBot.permissionAtom(createEnvironmentId ?? ("" as EnvironmentId)),
  );
  const primaryBots = useEnvironmentQuery(
    createEnvironmentId === null
      ? null
      : serverEnvironment.botsLive({ environmentId: createEnvironmentId, input: {} }),
    useMessages(),
  );

  if (botEnvironmentIds.length === 0 || createEnvironmentId === null) {
    return null;
  }

  const singleEmpty =
    botEnvironmentIds.length === 1 &&
    primaryBots.data !== null &&
    primaryBots.data.bots.length === 0;

  const closeMobileSidebar = () => {
    if (isMobile) setOpenMobile(false);
  };

  return (
    <SidebarGroup>
      <div className="border-b border-sidebar-border/50 pb-2">
        <div className="flex items-center">
          <div className="min-w-0 flex-1 pl-0.5">
            <CollapsibleSectionHeader
              expanded={expanded}
              onClick={() => setExpanded((current) => !current)}
            >
              <T>Bots</T>
            </CollapsibleSectionHeader>
          </div>
          {!singleEmpty ? (
            <div className="flex shrink-0 items-center">
              <SidebarHeaderIconButton
                label={gt("New bot")}
                disabled={!canCreate}
                onClick={() => setCreating(true)}
              >
                <PlusIcon />
              </SidebarHeaderIconButton>
            </div>
          ) : null}
        </div>
        {expanded ? (
          <ul className="mt-0.5 flex flex-col gap-0.5" aria-label={gt("Bots")}>
            {botEnvironmentIds.map((environmentId) => (
              <SidebarEnvironmentBotRows
                key={environmentId}
                environmentId={environmentId}
                showEmptyCta={singleEmpty && canCreate}
                onCreateClick={() => setCreating(true)}
                onNavigate={closeMobileSidebar}
              />
            ))}
          </ul>
        ) : null}
      </div>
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

function SidebarEnvironmentBotRows({
  environmentId,
  showEmptyCta,
  onCreateClick,
  onNavigate,
}: {
  readonly environmentId: EnvironmentId;
  readonly showEmptyCta: boolean;
  readonly onCreateClick: () => void;
  readonly onNavigate: () => void;
}) {
  const bots = useEnvironmentQuery(
    serverEnvironment.botsLive({ environmentId, input: {} }),
    useMessages(),
  );
  const sorted = bots.data ? sortBots(bots.data.bots) : [];

  if (sorted.length === 0) {
    if (!showEmptyCta || bots.data === null) return null;
    return (
      <li>
        <button
          type="button"
          onClick={onCreateClick}
          className="flex w-full cursor-pointer items-center gap-2 rounded-md px-(--sidebar-row-content-inset) py-1.5 text-left text-xs text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <PlusIcon className="size-3.5 shrink-0" />
          <span className="truncate">
            <T>New bot</T>
          </span>
        </button>
      </li>
    );
  }

  return (
    <>
      {sorted.map((bot) => (
        <SidebarBotRow
          key={bot.id}
          environmentId={environmentId}
          bot={bot}
          onNavigate={onNavigate}
        />
      ))}
    </>
  );
}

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
        "group/bot relative flex items-center rounded-md transition-colors",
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
        onClick={() => void openChat()}
        className={cn(
          "flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md px-(--sidebar-row-content-inset) py-1.5 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-60 group-focus-within/bot:pr-8 group-any-hover/bot:pr-8",
          isSettingsActive && "pr-8",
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
              "block truncate text-xs leading-tight font-medium",
              isChatActive || isSettingsActive
                ? "text-sidebar-foreground"
                : bot.enabled
                  ? "text-sidebar-foreground/85"
                  : "text-sidebar-muted-foreground",
            )}
          >
            {bot.name}
          </span>
          <span className="block truncate text-2xs leading-tight text-sidebar-muted-foreground">
            <BotStatusLine bot={bot} environmentId={environmentId} />
          </span>
        </span>
      </button>
      <div
        className={cn(
          "pointer-events-none absolute right-1.5 flex items-center opacity-0 transition-opacity group-focus-within/bot:pointer-events-auto group-focus-within/bot:opacity-100 group-any-hover/bot:pointer-events-auto group-any-hover/bot:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-60",
          isSettingsActive && "pointer-events-auto opacity-100",
        )}
      >
        <SharedTooltipTrigger
          render={
            <Button
              size="icon-micro"
              variant={isSettingsActive ? "secondary" : "ghost-muted"}
              aria-label={gt("Configure {name}", { name: bot.name })}
              onClick={() => {
                onNavigate();
                void navigate({ to: "/bots", search: { env: environmentId, bot: bot.id } });
              }}
            />
          }
          label={gt("Bot settings")}
        >
          <Settings2Icon />
        </SharedTooltipTrigger>
      </div>
    </li>
  );
}
