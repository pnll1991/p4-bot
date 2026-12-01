import { useAtomValue } from "@effect/atom-react";
import { EnvironmentId, type Bot, type BotRoom } from "@t3tools/contracts";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { BotIcon, ChevronRightIcon, CrownIcon, HashIcon, PlugIcon, PlusIcon } from "lucide-react";
import { useState } from "react";

import { isElectron } from "~/env";
import { cn } from "../../lib/utils";
import {
  useConnectedEnvironmentIds,
  useEnvironments,
  usePrimaryEnvironmentId,
} from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SidebarInset } from "../ui/sidebar";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { BotComposioConfigDialog } from "./BotComposioConfigDialog";
import { BotCreateDialog } from "./BotCreateDialog";
import { BotEditor } from "./BotEditor";
import { BotRoomDialog } from "./BotRoomDialog";
import { BotRoomView } from "./BotRoomView";
import { BotAvatar, BotStatusLine } from "./BotStatusLine";
import { sortBots } from "./bots.logic";
import { useBotEnvironmentIds } from "./useBotEnvironmentIds";

export interface BotsSearch {
  readonly env?: string;
  readonly bot?: string;
  readonly room?: string;
}

export function BotsPage() {
  const search = useSearch({ from: "/_chat/bots" });
  const navigate = useNavigate();
  const gt = useGT();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const connectedIds = useConnectedEnvironmentIds();
  const { environments } = useEnvironments();
  const botIds = useBotEnvironmentIds();
  // Only servers with bots on in Labs can be picked; a connected one with them off says so.
  const available = environments.filter((environment) =>
    botIds.includes(environment.environmentId),
  );
  const asked = search.env === undefined ? null : EnvironmentId.make(search.env);
  const turnedOff =
    asked === null
      ? botIds.length === 0 && connectedIds.length > 0
      : connectedIds.includes(asked) && !botIds.includes(asked);
  const environmentId =
    asked !== null
      ? (available.find((environment) => environment.environmentId === asked)?.environmentId ??
        null)
      : (available.find((environment) => environment.environmentId === primaryEnvironmentId)
          ?.environmentId ??
        available[0]?.environmentId ??
        null);
  const bots = useEnvironmentQuery(
    environmentId === null ? null : serverEnvironment.botsLive({ environmentId, input: {} }),
    useMessages(),
  );
  const canCreate = useAtomValue(
    serverEnvironment.upsertBot.permissionAtom(environmentId ?? ("" as EnvironmentId)),
  );
  const [creating, setCreating] = useState(false);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [configuringComposio, setConfiguringComposio] = useState(false);
  const composioConfig = bots.data?.composio;
  const meetingConfig = bots.data?.meetingConfig;
  const rooms = bots.data?.rooms ?? [];
  const selected =
    search.bot === undefined ? undefined : bots.data?.bots.find((bot) => bot.id === search.bot);
  const selectedRoom =
    search.room === undefined ? undefined : rooms.find((room) => room.id === search.room);
  const isDetailView = search.bot !== undefined || search.room !== undefined;
  const pin = environmentId === null ? {} : { env: environmentId };
  const isEmptyList =
    environmentId !== null && !isDetailView && bots.data !== null && bots.data.bots.length === 0;

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b border-border/60">
          <WorkspaceBreadcrumb ariaLabel={gt("Bots breadcrumb")} className="flex-1">
            <WorkspaceBreadcrumbItem current={!isDetailView}>
              {!isDetailView ? (
                <h1 className="truncate">
                  <WorkspaceBreadcrumbText>
                    <T>Bots</T>
                  </WorkspaceBreadcrumbText>
                </h1>
              ) : (
                <Link
                  to="/bots"
                  search={pin}
                  className="inline-flex min-w-0 max-w-full items-center rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <WorkspaceBreadcrumbText>
                    <T>Bots</T>
                  </WorkspaceBreadcrumbText>
                </Link>
              )}
            </WorkspaceBreadcrumbItem>
            {isDetailView ? (
              <>
                <WorkspaceBreadcrumbSeparator>
                  <WorkspaceBreadcrumbText>/</WorkspaceBreadcrumbText>
                </WorkspaceBreadcrumbSeparator>
                <WorkspaceBreadcrumbItem current>
                  <h1 className="truncate">
                    <WorkspaceBreadcrumbText>
                      {search.room !== undefined
                        ? selectedRoom
                          ? `#${selectedRoom.name}`
                          : "…"
                        : (selected?.name ?? "…")}
                    </WorkspaceBreadcrumbText>
                  </h1>
                </WorkspaceBreadcrumbItem>
              </>
            ) : null}
          </WorkspaceBreadcrumb>
          {available.length > 1 && environmentId !== null ? (
            <Select
              value={environmentId}
              onValueChange={(value) => {
                if (value !== null) void navigate({ to: "/bots", search: { env: value } });
              }}
            >
              <SelectTrigger
                size="sm"
                aria-label={gt("Environment", { $context: "a T3 Code server to pick" })}
              >
                <SelectValue>
                  {available.find((environment) => environment.environmentId === environmentId)
                    ?.label ?? environmentId}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {available.map((environment) => (
                  <SelectItem key={environment.environmentId} value={environment.environmentId}>
                    {environment.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          ) : null}
          {environmentId !== null && !isDetailView ? (
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={!canCreate}
                onClick={() => setConfiguringComposio(true)}
              >
                <PlugIcon />
                <T>Composio</T>
                {composioConfig?.configured ? (
                  <span aria-hidden className="size-1.5 rounded-full bg-success" />
                ) : null}
              </Button>
              {!isEmptyList ? (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!canCreate}
                    onClick={() => setCreatingRoom(true)}
                  >
                    <HashIcon />
                    <T>New room</T>
                  </Button>
                  <Button size="sm" disabled={!canCreate} onClick={() => setCreating(true)}>
                    <PlusIcon />
                    <T>New bot</T>
                  </Button>
                </>
              ) : null}
            </div>
          ) : null}
        </WorkspacePageHeader>
        <div className="topbar-scroll-fade min-h-0 flex-1 overflow-y-auto">
          {environmentId === null ? (
            <BotsEmpty
              title={turnedOff ? <T>Bots are turned off</T> : <T>No environment connected</T>}
              description={
                turnedOff ? (
                  <T>Turn on Bots in Settings, under Labs, to use them on this server.</T>
                ) : (
                  <T>Connect an environment to manage bots.</T>
                )
              }
            />
          ) : bots.data === null ? (
            <p className="p-6 text-sm text-muted-foreground" role="status">
              {bots.error ?? <T>Loading bots…</T>}
            </p>
          ) : search.bot !== undefined ? (
            selected === undefined ? (
              <BotsEmpty
                title={<T>Bot not found</T>}
                description={<T>This bot no longer exists.</T>}
                action={
                  <Button size="sm" variant="outline" render={<Link to="/bots" search={pin} />}>
                    <T>Back to bots</T>
                  </Button>
                }
              />
            ) : (
              <BotEditor
                key={selected.id}
                environmentId={environmentId}
                bot={selected}
                composio={composioConfig}
                meetingConfig={meetingConfig}
                onDeleted={() => void navigate({ to: "/bots", search: pin, replace: true })}
              />
            )
          ) : search.room !== undefined ? (
            selectedRoom === undefined ? (
              <BotsEmpty
                title={<T>Room not found</T>}
                description={<T>This room no longer exists.</T>}
                action={
                  <Button size="sm" variant="outline" render={<Link to="/bots" search={pin} />}>
                    <T>Back to bots</T>
                  </Button>
                }
              />
            ) : (
              <BotRoomView
                key={selectedRoom.id}
                environmentId={environmentId}
                room={selectedRoom}
                bots={bots.data.bots}
                onDeleted={() => void navigate({ to: "/bots", search: pin, replace: true })}
              />
            )
          ) : bots.data.bots.length === 0 ? (
            <BotsEmpty
              title={<T>No bots yet</T>}
              description={
                <T>
                  A bot is a named assistant with its own chat and memory. Create one, then wake it
                  on a schedule or open its chat any time.
                </T>
              }
              action={
                <Button size="sm" disabled={!canCreate} onClick={() => setCreating(true)}>
                  <PlusIcon />
                  <T>New bot</T>
                </Button>
              }
            />
          ) : (
            <BotList
              environmentId={environmentId}
              bots={sortBots(bots.data.bots)}
              rooms={rooms}
              canCreate={canCreate}
              onCreateRoom={() => setCreatingRoom(true)}
            />
          )}
        </div>
      </div>
      {creating && environmentId !== null ? (
        <BotCreateDialog
          environmentId={environmentId}
          onClose={() => setCreating(false)}
          onCreated={(bot) => {
            setCreating(false);
            void navigate({ to: "/bots", search: { env: environmentId, bot: bot.id } });
          }}
        />
      ) : null}
      {creatingRoom && environmentId !== null && bots.data !== null ? (
        <BotRoomDialog
          environmentId={environmentId}
          bots={sortBots(bots.data.bots)}
          onClose={() => setCreatingRoom(false)}
          onSaved={(room) => {
            setCreatingRoom(false);
            void navigate({ to: "/bots", search: { env: environmentId, room: room.id } });
          }}
        />
      ) : null}
      {configuringComposio && environmentId !== null ? (
        <BotComposioConfigDialog
          environmentId={environmentId}
          config={composioConfig}
          onClose={() => setConfiguringComposio(false)}
        />
      ) : null}
    </SidebarInset>
  );
}

function BotsEmpty({
  title,
  description,
  action,
}: {
  readonly title: React.ReactNode;
  readonly description: React.ReactNode;
  readonly action?: React.ReactNode;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <BotIcon />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {action}
    </Empty>
  );
}

function BotList({
  environmentId,
  bots,
  rooms,
  canCreate,
  onCreateRoom,
}: {
  readonly environmentId: EnvironmentId;
  readonly bots: ReadonlyArray<Bot>;
  readonly rooms: ReadonlyArray<BotRoom>;
  readonly canCreate: boolean;
  readonly onCreateRoom: () => void;
}) {
  const botById = new Map(bots.map((bot) => [bot.id, bot]));
  return (
    <div className="mx-auto w-full max-w-3xl space-y-8 px-5 pt-6 pb-12 sm:px-6">
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            <T>Rooms</T>
          </h2>
          {rooms.length === 0 && canCreate ? (
            <Button size="xs" variant="ghost-muted" onClick={onCreateRoom}>
              <PlusIcon />
              <T>New room</T>
            </Button>
          ) : null}
        </div>
        {rooms.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            <T>
              Create a room to put multiple bots together so they can talk, coordinate, and reply in
              one shared channel.
            </T>
          </p>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {rooms.map((room) => {
              const members = room.memberBotIds
                .map((id) => botById.get(id))
                .filter((bot): bot is Bot => bot !== undefined);
              return (
                <li key={room.id}>
                  <Link
                    to="/bots"
                    search={{ env: environmentId, room: room.id }}
                    className="-mx-2.5 flex items-center gap-3.5 rounded-lg px-2.5 py-3 transition-colors hover:bg-accent/45 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-accent text-foreground">
                      <HashIcon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm leading-snug font-medium">
                        {room.name}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {room.lastMessagePreview ?? room.topic ?? ""}
                      </span>
                    </span>
                    <span className="flex shrink-0 -space-x-1.5">
                      {members.slice(0, 4).map((member) => (
                        <BotAvatar
                          key={member.id}
                          name={member.name}
                          avatar={member.avatar}
                          seed={member.id}
                          paused={!member.enabled}
                          className="size-6 rounded-full ring-2 ring-background"
                        />
                      ))}
                    </span>
                    <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-icon-muted" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          <T>Bots</T>
        </h2>
        <ul className="flex flex-col gap-0.5">
          {bots.map((bot) => (
            <li key={bot.id}>
              <Link
                to="/bots"
                search={{ env: environmentId, bot: bot.id }}
                className="-mx-2.5 flex items-center gap-3.5 rounded-lg px-2.5 py-3 transition-colors hover:bg-accent/45 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <BotAvatar
                  name={bot.name}
                  avatar={bot.avatar}
                  seed={bot.id}
                  paused={!bot.enabled}
                  className="size-8 rounded-md"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span
                      className={cn(
                        "truncate text-sm leading-snug font-medium",
                        !bot.enabled && "text-muted-foreground",
                      )}
                    >
                      {bot.name}
                    </span>
                    {bot.isOrchestrator ? (
                      <Badge variant="secondary" size="sm">
                        <CrownIcon className="size-3" />
                        <T>Orchestrator</T>
                      </Badge>
                    ) : null}
                  </span>
                  {bot.persona ? (
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                      {bot.persona}
                    </span>
                  ) : null}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  <BotStatusLine bot={bot} environmentId={environmentId} />
                </span>
                <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-icon-muted" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
