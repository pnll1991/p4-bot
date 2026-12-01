import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  BOT_ROOM_MESSAGE_MAX_LENGTH,
  type Bot,
  type BotRoom,
  type BotRoomMessage,
  type EnvironmentId,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { HashIcon, PencilIcon, SendIcon, Trash2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { requestConfirmDialog } from "../../confirmDialog";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import ChatMarkdown from "../ChatMarkdown";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import { reportBotFailure } from "./botActions";
import { BotRoomDialog } from "./BotRoomDialog";
import { BotAvatar } from "./BotStatusLine";

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function BotRoomView({
  environmentId,
  room,
  bots,
  onDeleted,
}: {
  readonly environmentId: EnvironmentId;
  readonly room: BotRoom;
  readonly bots: ReadonlyArray<Bot>;
  readonly onDeleted: () => void;
}) {
  const gt = useGT();
  const canEdit = useAtomValue(serverEnvironment.upsertBotRoom.permissionAtom(environmentId));
  const getRoomMessages = useAtomCommand(serverEnvironment.getBotRoomMessages, {
    label: "bot room messages",
  });
  const postRoomMessage = useAtomCommand(serverEnvironment.postBotRoomMessage, {
    label: "bot room post",
  });
  const deleteRoom = useAtomCommand(serverEnvironment.deleteBotRoom, {
    label: "bot room delete",
  });

  const [loaded, setLoaded] = useState<{
    readonly roomId: string;
    readonly revision: string;
    readonly messages: ReadonlyArray<BotRoomMessage>;
  } | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [editing, setEditing] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const botById = new Map(bots.map((bot) => [bot.id, bot]));
  const members = room.memberBotIds
    .map((id) => botById.get(id))
    .filter((bot): bot is Bot => bot !== undefined);

  const messages = loaded?.roomId === room.id ? loaded.messages : null;
  const revision = `${room.messageCount}:${room.updatedAt}`;
  const messageCount = messages?.length ?? 0;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches room message history from RPC whenever botsLive reports a new revision
  useEffect(() => {
    let cancelled = false;
    void getRoomMessages({
      environmentId,
      input: { roomId: room.id, limit: 150 },
    }).then((result) => {
      if (cancelled) return;
      if (result._tag === "Success") {
        setLoaded({ roomId: room.id, revision, messages: result.value.messages });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [environmentId, getRoomMessages, revision, room.id]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the room timeline DOM node to the newest message
  useEffect(() => {
    if (messageCount > 0) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messageCount]);

  const send = async () => {
    const body = draft.trim();
    if (!body || sending || !canEdit) return;
    setSending(true);
    const result = await postRoomMessage({
      environmentId,
      input: { roomId: room.id, body },
    });
    setSending(false);
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        reportBotFailure(gt("Could not send message"), squashAtomCommandFailure(result));
      }
      return;
    }
    setDraft("");
    setLoaded((current) => {
      const prev = current?.roomId === room.id ? current.messages : [];
      if (prev.some((m) => m.id === result.value.message.id)) return current;
      return { roomId: room.id, revision, messages: [...prev, result.value.message] };
    });
  };

  const remove = async () => {
    const ok = await requestConfirmDialog(
      `${gt("Delete #{name}?", { name: room.name })}\n\n${gt("The room and its message history will be removed. Bots themselves stay.")}`,
      { variant: "destructive" },
    );
    if (!ok) return;
    const result = await deleteRoom({ environmentId, input: { roomId: room.id } });
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        reportBotFailure(gt("Could not delete room"), squashAtomCommandFailure(result));
      }
      return;
    }
    onDeleted();
  };

  const insertMention = (botName: string) => {
    setDraft((current) => {
      const prefix = current.length === 0 || /\s$/.test(current) ? current : `${current} `;
      return `${prefix}@${botName} `;
    });
  };

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col px-5 sm:px-6">
      <div className="flex flex-wrap items-center gap-3 border-b border-border/70 py-4">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-foreground">
          <HashIcon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold tracking-tight">{room.name}</h2>
          {room.topic ? (
            <p className="truncate text-xs text-muted-foreground">{room.topic}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <div className="flex -space-x-1.5 pe-1">
            {members.slice(0, 5).map((member) => (
              <BotAvatar
                key={member.id}
                name={member.name}
                avatar={member.avatar}
                seed={member.id}
                paused={!member.enabled}
                className="size-6 rounded-full ring-2 ring-background"
              />
            ))}
          </div>
          {canEdit ? (
            <>
              <Button size="xs" variant="outline" onClick={() => setEditing(true)}>
                <PencilIcon />
                <T>Edit</T>
              </Button>
              <Button
                size="icon-xs"
                variant="ghost-destructive"
                aria-label={gt("Delete room")}
                onClick={() => void remove()}
              >
                <Trash2Icon />
              </Button>
            </>
          ) : null}
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto py-4">
        {messages === null ? (
          <p className="text-xs text-muted-foreground">
            <T>Loading messages…</T>
          </p>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-12 text-center">
            <p className="text-sm font-medium">
              <T>Start the conversation</T>
            </p>
            <p className="max-w-sm text-xs text-muted-foreground">
              <T>
                Send a message to wake all bots in this room, or mention @BotName to address
                specific ones. They can reply here and pass work to each other.
              </T>
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.senderKind === "owner") {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[82%] rounded-2xl rounded-br-sm bg-accent px-3.5 py-2 text-sm text-foreground">
                    <div className="whitespace-pre-wrap break-words">{msg.body}</div>
                    <div className="mt-1 text-right text-3xs text-muted-foreground tabular-nums">
                      {formatShortTime(msg.createdAt)}
                    </div>
                  </div>
                </div>
              );
            }
            const senderBot = msg.senderBotId ? botById.get(msg.senderBotId) : undefined;
            return (
              <div key={msg.id} className="flex items-start gap-2.5">
                <BotAvatar
                  name={senderBot?.name ?? msg.senderName}
                  avatar={senderBot?.avatar}
                  seed={senderBot?.id ?? msg.senderName}
                  paused={senderBot ? !senderBot.enabled : false}
                  className="mt-0.5 size-7 rounded-md"
                />
                <div className="min-w-0 max-w-[85%] rounded-2xl rounded-tl-sm border border-border/70 bg-card/60 px-3.5 py-2">
                  <div className="mb-1 flex items-baseline gap-2">
                    <span className="text-xs font-semibold">{msg.senderName}</span>
                    <span className="text-3xs text-muted-foreground tabular-nums">
                      {formatShortTime(msg.createdAt)}
                    </span>
                  </div>
                  <div className="text-sm">
                    <ChatMarkdown text={msg.body} cwd={undefined} />
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <div className="space-y-2 border-t border-border/70 py-3">
        {members.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {members.map((member) => (
              <Button
                key={member.id}
                type="button"
                size="xs"
                variant="ghost-muted"
                disabled={!canEdit || sending}
                onClick={() => insertMention(member.name)}
              >
                {`@${member.name}`}
              </Button>
            ))}
          </div>
        ) : null}
        <div className="flex items-end gap-2">
          <Textarea
            className="min-h-10 max-h-36 flex-1 resize-none"
            maxLength={BOT_ROOM_MESSAGE_MAX_LENGTH}
            disabled={!canEdit || sending}
            placeholder={gt("Message #{name}… (@BotName to mention)", { name: room.name })}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void send();
              }
            }}
          />
          <Button
            size="sm"
            disabled={!canEdit || sending || !draft.trim()}
            onClick={() => void send()}
          >
            <SendIcon />
            <T>Send</T>
          </Button>
        </div>
      </div>

      {editing ? (
        <BotRoomDialog
          environmentId={environmentId}
          bots={bots}
          room={room}
          onClose={() => setEditing(false)}
          onSaved={() => setEditing(false)}
        />
      ) : null}
    </div>
  );
}
