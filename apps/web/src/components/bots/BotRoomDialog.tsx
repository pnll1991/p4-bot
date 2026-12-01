import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  BOT_ROOM_NAME_MAX_LENGTH,
  BOT_ROOM_TOPIC_MAX_LENGTH,
  type Bot,
  type BotId,
  type BotRoom,
  type EnvironmentId,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CheckIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "../../lib/utils";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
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
import { reportBotFailure } from "./botActions";
import { BotField } from "./BotModelFields";
import { BotAvatar } from "./BotStatusLine";

export function BotRoomDialog({
  environmentId,
  bots,
  room,
  onClose,
  onSaved,
}: {
  readonly environmentId: EnvironmentId;
  readonly bots: ReadonlyArray<Bot>;
  readonly room?: BotRoom | undefined;
  readonly onClose: () => void;
  readonly onSaved: (room: BotRoom) => void;
}) {
  const gt = useGT();
  const [name, setName] = useState(room?.name ?? "");
  const [topic, setTopic] = useState(room?.topic ?? "");
  const [selectedIds, setSelectedIds] = useState<ReadonlyArray<BotId>>(
    room?.memberBotIds ?? bots.filter((bot) => bot.enabled).map((bot) => bot.id),
  );
  const [saving, setSaving] = useState(false);
  const upsertRoom = useAtomCommand(serverEnvironment.upsertBotRoom, { label: "bot room save" });

  const toggleBot = (botId: BotId) => {
    setSelectedIds((current) =>
      current.includes(botId) ? current.filter((id) => id !== botId) : [...current, botId],
    );
  };

  const submit = async () => {
    const trimmedName = name.trim();
    if (!trimmedName || selectedIds.length === 0) {
      reportBotFailure(
        gt("Room is incomplete"),
        gt("Add a room name and select at least one bot."),
      );
      return;
    }
    setSaving(true);
    const result = await upsertRoom({
      environmentId,
      input: {
        ...(room ? { id: room.id } : {}),
        name: trimmedName,
        topic: topic.trim(),
        memberBotIds: [...selectedIds],
      },
    });
    setSaving(false);
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        reportBotFailure(gt("Could not save room"), squashAtomCommandFailure(result));
      }
      return;
    }
    onSaved(result.value.room);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogPopup className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{room ? <T>Edit room</T> : <T>New bot room</T>}</DialogTitle>
          <DialogDescription>
            <T>
              A shared room where you and multiple bots can talk, mention each other with @BotName,
              and coordinate tasks together.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <BotField label={gt("Room name")} htmlFor="bot-room-name">
              <Input
                id="bot-room-name"
                autoFocus
                maxLength={BOT_ROOM_NAME_MAX_LENGTH}
                placeholder={gt("e.g. product-launch")}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </BotField>
            <BotField label={gt("Topic")} htmlFor="bot-room-topic">
              <Input
                id="bot-room-topic"
                maxLength={BOT_ROOM_TOPIC_MAX_LENGTH}
                placeholder={gt("Optional goal or context for this room")}
                value={topic}
                onChange={(event) => setTopic(event.target.value)}
              />
            </BotField>
            <BotField label={gt("Bots in this room")}>
              <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-border/70 p-1.5">
                {bots.map((bot) => {
                  const active = selectedIds.includes(bot.id);
                  return (
                    <button
                      key={bot.id}
                      type="button"
                      onClick={() => toggleBot(bot.id)}
                      className={cn(
                        "flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                        active ? "bg-accent" : "hover:bg-accent/50",
                      )}
                    >
                      <BotAvatar
                        name={bot.name}
                        avatar={bot.avatar}
                        seed={bot.id}
                        paused={!bot.enabled}
                        className="size-7 rounded-md"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium">{bot.name}</span>
                        {bot.persona ? (
                          <span className="block truncate text-2xs text-muted-foreground">
                            {bot.persona}
                          </span>
                        ) : null}
                      </span>
                      <span
                        aria-hidden
                        className={cn(
                          "flex size-4 shrink-0 items-center justify-center rounded-sm border",
                          active
                            ? "border-foreground bg-foreground text-background"
                            : "border-border",
                        )}
                      >
                        {active ? <CheckIcon className="size-3" /> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </BotField>
          </fieldset>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button size="sm" variant="outline" disabled={saving} />}>
            <T>Cancel</T>
          </DialogClose>
          <Button
            size="sm"
            disabled={saving || !name.trim() || selectedIds.length === 0}
            onClick={() => void submit()}
          >
            {room ? <T>Save room</T> : <T>Create room</T>}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
