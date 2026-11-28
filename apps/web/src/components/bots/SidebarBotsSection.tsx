import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { Bot, EnvironmentId } from "@t3tools/contracts";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { BotIcon, PlusIcon, Settings2Icon } from "lucide-react";
import { memo, useState } from "react";

import { cn } from "../../lib/utils";
import { waitForThreadShell } from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { buildThreadRouteParams } from "../../threadRoutes";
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

  if (botEnvironmentIds.length === 0 || createEnvironmentId === null) {
    return null;
  }

  const closeMobileSidebar = () => {
    if (isMobile) setOpenMobile(false);
  };

  return (
    <SidebarGroup>
      <div className="flex items-center gap-0.5">
        <div className="min-w-0 flex-1">
          <CollapsibleSectionHeader
            expanded={expanded}
            onClick={() => setExpanded((current) => !current)}
          >
            <T>Bots</T>
          </CollapsibleSectionHeader>
        </div>
        <SharedTooltipTrigger
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt("Manage bots")}
              onClick={() => {
                closeMobileSidebar();
                void navigate({ to: "/bots" });
              }}
            />
          }
          label={gt("Manage bots")}
        >
          <BotIcon />
        </SharedTooltipTrigger>
        <SharedTooltipTrigger
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              disabled={!canCreate}
              aria-label={gt("New bot")}
              onClick={() => setCreating(true)}
            />
          }
          label={gt("New bot")}
        >
          <PlusIcon />
        </SharedTooltipTrigger>
      </div>
      {expanded ? (
        <ul className="mt-0.5 flex flex-col gap-0.5" aria-label={gt("Bots")}>
          {botEnvironmentIds.map((environmentId) => (
            <SidebarEnvironmentBotRows
              key={environmentId}
              environmentId={environmentId}
              showEmptyCta={botEnvironmentIds.length === 1 && canCreate}
              onCreateClick={() => setCreating(true)}
              onNavigate={closeMobileSidebar}
            />
          ))}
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
          className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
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
  const isActive = useLocation({
    select: (location) => {
      if (bot.threadId !== null && location.pathname === `/${environmentId}/${bot.threadId}`) {
        return true;
      }
      if (location.pathname === "/bots") {
        const params = new URLSearchParams(location.searchStr);
        return params.get("bot") === bot.id;
      }
      return false;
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
        "group/bot relative flex items-center rounded-md transition-colors hover:bg-sidebar-row-hover",
        isActive &&
          "bg-sidebar-row-active text-sidebar-foreground light:ring-1 light:ring-inset light:ring-sidebar-border/70",
      )}
    >
      <button
        type="button"
        disabled={opening}
        onClick={() => void openChat()}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 pr-7 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-60"
      >
        <BotAvatar
          name={bot.name}
          avatar={bot.avatar}
          seed={bot.id}
          className={cn("size-6 rounded-md", !bot.enabled && "opacity-55")}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-medium text-sidebar-foreground">
            {bot.name}
          </span>
          <span className="block truncate text-2xs text-sidebar-muted-foreground">
            <BotStatusLine bot={bot} environmentId={environmentId} />
          </span>
        </span>
      </button>
      <div className="absolute right-1 flex items-center opacity-0 transition-opacity group-focus-within/bot:opacity-100 group-hover/bot:opacity-100">
        <SharedTooltipTrigger
          render={
            <Button
              size="icon-micro"
              variant="ghost-muted"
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
