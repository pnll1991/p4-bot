import { useAtomValue } from "@effect/atom-react";
import {
  BOT_NAME_MAX_LENGTH,
  BOT_PERSONA_MAX_LENGTH,
  clampManagedRuntimeMode,
  type Bot,
  type EnvironmentId,
  type ModelSelection,
  type ProjectId,
  type RuntimeMode,
} from "@t3tools/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { DEFAULT_RUNTIME_MODE } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useRef, useState } from "react";

import { useProjects, useServerConfigs } from "../../state/entities";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Field } from "../settings/ScheduleTimeFields";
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
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { reportBotFailure } from "./botActions";
import { botProjectChoices } from "./bots.logic";
import { BotModelFields, useBotModelSelection } from "./BotModelFields";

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
  const [name, setName] = useState("");
  const [persona, setPersona] = useState("");
  const [projectId, setProjectId] = useState<ProjectId | "">("");
  const [picked, setPicked] = useState<ModelSelection | null>(null);
  const [runtimeMode, setRuntimeMode] = useState<RuntimeMode>(DEFAULT_RUNTIME_MODE);
  const projects = botProjectChoices(useProjects(), environmentId);
  const selectedProject =
    projects.find((project) => project.id === projectId) ?? projects[0] ?? null;
  const selection = useBotModelSelection(environmentId, selectedProject?.id ?? "", picked);
  const managedPolicy = useServerConfigs().get(environmentId)?.managedPolicy;
  const canCreate = useAtomValue(serverEnvironment.upsertBot.permissionAtom(environmentId));
  const upsertBot = useAtomCommand(serverEnvironment.upsertBot, { label: "bot create" });

  const submit = async () => {
    if (pending.current || !canCreate) return;
    if (!name.trim() || selectedProject === null || selection === null) {
      reportBotFailure(gt("Bot is incomplete"), gt("Add a name, a project, and a model."));
      return;
    }
    pending.current = true;
    setSaving(true);
    const result = await upsertBot({
      environmentId,
      input: {
        name: name.trim(),
        persona: persona.trim(),
        projectId: selectedProject.id,
        workspaceStrategy: { type: "root" },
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
          <fieldset disabled={saving} className="min-w-0 space-y-5">
            <Field label={gt("Name")} htmlFor="bot-name">
              <Input
                id="bot-name"
                maxLength={BOT_NAME_MAX_LENGTH}
                placeholder={gt("e.g. Release watcher")}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Field label={gt("Who it is and what it does")} htmlFor="bot-persona">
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
            </Field>
            <Field label={gt("Project")} htmlFor="bot-project">
              <Select
                value={selectedProject?.id ?? ""}
                onValueChange={(value) => {
                  if (value !== null) setProjectId(value as ProjectId);
                }}
              >
                <SelectTrigger size="sm" id="bot-project">
                  <SelectValue placeholder={gt("Select a project")}>
                    {selectedProject?.title}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  {projects.map((project) => (
                    <SelectItem key={project.id} value={project.id} label={project.title}>
                      <span className="block truncate">{project.title}</span>
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </Field>
            <BotModelFields
              environmentId={environmentId}
              projectId={selectedProject?.id ?? ""}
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
