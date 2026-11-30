import { useAtomValue } from "@effect/atom-react";
import {
  BOT_AVATAR_IDS,
  BOT_NAME_MAX_LENGTH,
  BOT_PERSONA_MAX_LENGTH,
  clampManagedRuntimeMode,
  DEFAULT_RUNTIME_MODE,
  type Bot,
  type BotAvatarId,
  type BotAvatarValue,
  type EnvironmentId,
  type ModelSelection,
  type RuntimeMode,
} from "@t3tools/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { T, useGT } from "gt-react";
import { useRef, useState } from "react";

import { useServerConfigs } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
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
import { Textarea } from "../ui/textarea";
import { reportBotFailure } from "./botActions";
import { BotAvatarPicker } from "./BotAvatarArt";
import { formatComposioToolkitLabel } from "./BotComposioConfigDialog";
import { BotField, BotModelFields, useBotModelSelection } from "./BotModelFields";

type BotTemplateId = "blank" | "inbox" | "release" | "briefing" | "webhook";

interface BotTemplate {
  readonly id: BotTemplateId;
  readonly label: string;
  readonly name: string;
  readonly avatar: BotAvatarId;
  readonly persona: string;
  readonly composioToolkits: ReadonlyArray<string>;
}

export function BotCreateDialog({
  environmentId,
  onClose,
  onCreated,
}: {
  readonly environmentId: EnvironmentId;
  readonly onClose: () => void;
  readonly onCreated: (bot: Bot) => void;
}) {
  const gt = useGT();
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const [templateId, setTemplateId] = useState<BotTemplateId>("blank");
  const [templateToolkits, setTemplateToolkits] = useState<ReadonlyArray<string>>([]);
  const [name, setName] = useState("");
  const [persona, setPersona] = useState("");
  const [avatar, setAvatar] = useState<BotAvatarValue>(
    () => BOT_AVATAR_IDS[Math.floor(Math.random() * BOT_AVATAR_IDS.length)] ?? "mouse",
  );
  const [picked, setPicked] = useState<ModelSelection | null>(null);
  const [runtimeMode, setRuntimeMode] = useState<RuntimeMode>(DEFAULT_RUNTIME_MODE);
  const selection = useBotModelSelection(environmentId, picked);
  const managedPolicy = useServerConfigs().get(environmentId)?.managedPolicy;
  const botsQuery = useEnvironmentQuery(serverEnvironment.botsLive({ environmentId, input: {} }));
  const composioConfigured = botsQuery.data?.composio?.configured === true;
  const canCreate = useAtomValue(serverEnvironment.upsertBot.permissionAtom(environmentId));
  const upsertBot = useAtomCommand(serverEnvironment.upsertBot, { label: "bot create" });

  const templates: ReadonlyArray<BotTemplate> = [
    {
      id: "blank",
      label: gt("Blank"),
      name: "",
      avatar: "mouse",
      persona: "",
      composioToolkits: [],
    },
    {
      id: "inbox",
      label: gt("Inbox & Calendar"),
      name: gt("Inbox Assistant"),
      avatar: "owl",
      persona: gt(
        "You triage unread emails and upcoming calendar meetings, highlight what needs a reply today, and draft concise responses for approval.",
      ),
      composioToolkits: ["gmail", "googlecalendar"],
    },
    {
      id: "release",
      label: gt("PR & Release Guard"),
      name: gt("Release Guard"),
      avatar: "fox",
      persona: gt(
        "You monitor pull requests, CI runs, and release branches. Flag failing checks, risky diffs, or stale reviews in short actionable updates.",
      ),
      composioToolkits: ["github"],
    },
    {
      id: "briefing",
      label: gt("Daily Briefing"),
      name: gt("Daily Briefing"),
      avatar: "raccoon",
      persona: gt(
        "You prepare a crisp morning digest of priorities, key updates, and open threads. Keep it scannable with bullet points and avoid fluff.",
      ),
      composioToolkits: [],
    },
    {
      id: "webhook",
      label: gt("Webhook Ops"),
      name: gt("Ops Watcher"),
      avatar: "octo",
      persona: gt(
        "You triage incoming webhook alerts, summarize root causes, deduplicate noisy events in your notes, and notify the right channel only when action is needed.",
      ),
      composioToolkits: ["slack", "linear"],
    },
  ];

  const applyTemplate = (template: BotTemplate) => {
    setTemplateId(template.id);
    setName(template.name);
    setPersona(template.persona);
    setTemplateToolkits(template.composioToolkits);
    if (template.id !== "blank") {
      setAvatar(template.avatar);
    }
  };

  const submit = async () => {
    if (pending.current || !canCreate) return;
    if (!name.trim() || selection === null) {
      reportBotFailure(gt("Bot is incomplete"), gt("Add a name and a model."));
      return;
    }
    pending.current = true;
    setSaving(true);
    const shouldEnableComposio = composioConfigured && templateToolkits.length > 0;
    const result = await upsertBot({
      environmentId,
      input: {
        name: name.trim(),
        persona: persona.trim(),
        avatar,
        ...(shouldEnableComposio
          ? { composioEnabled: true, composioToolkits: [...templateToolkits] }
          : {}),
        modelSelection: selection,
        runtimeMode: clampManagedRuntimeMode(managedPolicy, runtimeMode) ?? runtimeMode,
        interactionMode: "default",
        enabled: true,
      },
    });
    setSaving(false);
    if (result._tag === "Failure") {
      pending.current = false;
      if (!isAtomCommandInterrupted(result)) {
        reportBotFailure(gt("Could not create bot"), squashAtomCommandFailure(result));
      }
      return;
    }
    onCreated(result.value.bot);
  };

  return (
    <Dialog
      open
      // A stray click outside would discard the draft; Escape and Cancel still close it.
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogPopup className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            <T>New bot</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              A bot is an assistant with its own chat and memory. Schedules can wake it, and you can
              open its chat any time.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <BotField label={gt("Template")}>
              <div className="flex flex-wrap gap-1.5">
                {templates.map((template) => (
                  <Button
                    key={template.id}
                    size="xs"
                    variant={templateId === template.id ? "secondary" : "outline"}
                    onClick={() => applyTemplate(template)}
                  >
                    {template.label}
                  </Button>
                ))}
              </div>
              {composioConfigured && templateToolkits.length > 0 ? (
                <p className="text-xs text-muted-foreground">
                  {gt("Will enable Composio ({apps}) automatically.", {
                    apps: templateToolkits.map(formatComposioToolkitLabel).join(", "),
                  })}
                </p>
              ) : null}
            </BotField>
            <BotField label={gt("Name")} htmlFor="bot-name">
              <Input
                id="bot-name"
                autoFocus
                maxLength={BOT_NAME_MAX_LENGTH}
                placeholder={gt("e.g. Release watcher")}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </BotField>
            <BotField label={gt("Avatar")}>
              <BotAvatarPicker value={avatar} disabled={saving} onChange={setAvatar} />
            </BotField>
            <BotField label={gt("Who it is and what it does")} htmlFor="bot-persona">
              <Textarea
                id="bot-persona"
                className="max-h-64 overflow-y-auto"
                maxLength={BOT_PERSONA_MAX_LENGTH}
                placeholder={gt(
                  "e.g. You keep an eye on our CI and tell me in plain words when something is stuck.",
                )}
                value={persona}
                onChange={(event) => setPersona(event.target.value)}
              />
            </BotField>
            <BotModelFields
              environmentId={environmentId}
              selection={selection}
              runtimeMode={runtimeMode}
              disabled={saving}
              onSelectionChange={setPicked}
              onRuntimeModeChange={setRuntimeMode}
            />
          </fieldset>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" size="sm" disabled={saving} />}>
            <T>Cancel</T>
          </DialogClose>
          <Button size="sm" disabled={saving || !canCreate} onClick={() => void submit()}>
            <T>Create bot</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
