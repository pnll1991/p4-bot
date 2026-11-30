import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  BOT_SKILL_CONTENT_MAX_LENGTH,
  BOT_SKILL_DESCRIPTION_MAX_LENGTH,
  BOT_SKILL_NAME_MAX_LENGTH,
  type BotId,
  type BotLocalSkill,
  type BotSkillSummary,
  type EnvironmentId,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CheckIcon, DownloadIcon, RefreshCwIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "../../lib/utils";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Badge } from "../ui/badge";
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
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { reportBotFailure } from "./botActions";
import { BotField } from "./BotModelFields";

type AddMode = "import" | "local" | "custom";

interface BotSkillDialogProps {
  readonly environmentId: EnvironmentId;
  readonly botId: BotId;
  readonly existingSkill: BotSkillSummary | null;
  readonly installedSkillIds: ReadonlySet<string>;
  readonly onClose: () => void;
}

const FRONTMATTER_REGEX = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

function extractFrontmatterFields(raw: string): {
  readonly name?: string;
  readonly description?: string;
  readonly body: string;
} | null {
  const match = FRONTMATTER_REGEX.exec(raw);
  if (!match) return null;
  const header = match[1] ?? "";
  let name: string | undefined;
  let description: string | undefined;
  for (const line of header.split(/\r?\n/)) {
    const nameMatch = /^name:\s*(.+)$/.exec(line.trim());
    if (nameMatch?.[1]) name = nameMatch[1].trim().replace(/^["']|["']$/g, "");
    const descMatch = /^description:\s*(.+)$/.exec(line.trim());
    if (descMatch?.[1]) description = descMatch[1].trim().replace(/^["']|["']$/g, "");
  }
  const body = raw.slice(match[0].length).trim();
  return {
    ...(name ? { name } : {}),
    ...(description ? { description } : {}),
    body,
  };
}

export function BotSkillDialog({
  environmentId,
  botId,
  existingSkill,
  installedSkillIds,
  onClose,
}: BotSkillDialogProps) {
  const gt = useGT();
  const isEditing = existingSkill !== null;
  const [mode, setMode] = useState<AddMode>(isEditing ? "custom" : "import");
  const [sourceInput, setSourceInput] = useState("");
  const [fetchedSource, setFetchedSource] = useState<string | null>(existingSkill?.source ?? null);
  const [name, setName] = useState(existingSkill?.name ?? "");
  const [description, setDescription] = useState(existingSkill?.description ?? "");
  const [content, setContent] = useState("");
  const [loadingExisting, setLoadingExisting] = useState(isEditing);
  const [fetching, setFetching] = useState(false);
  const [fetchMessage, setFetchMessage] = useState<{
    readonly ok: boolean;
    readonly text: string;
  } | null>(null);
  const [localSkills, setLocalSkills] = useState<ReadonlyArray<BotLocalSkill>>([]);
  const [localLoaded, setLocalLoaded] = useState(false);
  const [loadingLocal, setLoadingLocal] = useState(false);
  const [installingLocalId, setInstallingLocalId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const getSkill = useAtomCommand(serverEnvironment.getBotSkill, { label: "bot skill read" });
  const upsertSkill = useAtomCommand(serverEnvironment.upsertBotSkill, {
    label: "bot skill save",
  });
  const fetchSkillSource = useAtomCommand(serverEnvironment.fetchBotSkillSource, {
    label: "bot skill fetch",
  });
  const listLocalSkills = useAtomCommand(serverEnvironment.listLocalBotSkills, {
    label: "bot skill list local",
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Load the full SKILL.md body from the server when opening an existing skill for editing.
  useEffect(() => {
    if (!existingSkill) return;
    let cancelled = false;
    void getSkill({
      environmentId,
      input: { botId, skillId: existingSkill.id },
    }).then((result) => {
      if (cancelled) return;
      setLoadingExisting(false);
      if (result._tag === "Success") {
        setName(result.value.skill.name);
        setDescription(result.value.skill.description);
        setContent(result.value.skill.content);
        setFetchedSource(result.value.skill.source ?? null);
        return;
      }
      if (!isAtomCommandInterrupted(result)) {
        reportBotFailure(gt("Could not load skill"), squashAtomCommandFailure(result));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [botId, environmentId, existingSkill, getSkill, gt]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Discover local SKILL.md files on demand when the owner opens the Local tab.
  useEffect(() => {
    if (isEditing || mode !== "local" || localLoaded) return;
    let cancelled = false;
    void listLocalSkills({ environmentId, input: {} }).then((result) => {
      if (cancelled) return;
      setLocalLoaded(true);
      if (result._tag === "Success") {
        setLocalSkills(result.value.skills);
        return;
      }
      if (!isAtomCommandInterrupted(result)) {
        reportBotFailure(gt("Could not scan local skills"), squashAtomCommandFailure(result));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [environmentId, gt, isEditing, listLocalSkills, localLoaded, mode]);

  const refreshLocalSkills = async () => {
    if (loadingLocal) return;
    setLoadingLocal(true);
    const result = await listLocalSkills({ environmentId, input: {} });
    setLoadingLocal(false);
    setLocalLoaded(true);
    if (result._tag === "Success") {
      setLocalSkills(result.value.skills);
      return;
    }
    if (!isAtomCommandInterrupted(result)) {
      reportBotFailure(gt("Could not scan local skills"), squashAtomCommandFailure(result));
    }
  };

  const handleFetchSource = async () => {
    if (fetching || !sourceInput.trim()) return;
    setFetching(true);
    setFetchMessage(null);
    const result = await fetchSkillSource({
      environmentId,
      input: { source: sourceInput.trim() },
    });
    setFetching(false);
    if (result._tag === "Success") {
      setName(result.value.name);
      setDescription(result.value.description);
      setContent(result.value.content);
      setFetchedSource(result.value.source);
      setFetchMessage({
        ok: true,
        text: gt("Loaded {name}. Review below and click Install skill.", {
          name: result.value.name,
        }),
      });
      return;
    }
    if (!isAtomCommandInterrupted(result)) {
      const failure = squashAtomCommandFailure(result);
      setFetchMessage({
        ok: false,
        text: failure instanceof Error ? failure.message : String(failure),
      });
    }
  };

  const handleInstallLocal = async (skill: BotLocalSkill) => {
    if (installingLocalId !== null || saving) return;
    setInstallingLocalId(skill.id);
    const result = await upsertSkill({
      environmentId,
      input: {
        botId,
        skillId: skill.id,
        name: skill.name,
        description: skill.description,
        content: skill.content,
        source: skill.source,
        enabled: true,
      },
    });
    setInstallingLocalId(null);
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        reportBotFailure(gt("Could not install skill"), squashAtomCommandFailure(result));
      }
      return;
    }
    onClose();
  };

  const handleContentChange = (nextRaw: string) => {
    if (!isEditing && !name.trim() && nextRaw.startsWith("---")) {
      const extracted = extractFrontmatterFields(nextRaw);
      if (extracted && extracted.body.length > 0) {
        if (extracted.name) setName(extracted.name.slice(0, BOT_SKILL_NAME_MAX_LENGTH));
        if (extracted.description && !description.trim()) {
          setDescription(extracted.description.slice(0, BOT_SKILL_DESCRIPTION_MAX_LENGTH));
        }
        setContent(extracted.body.slice(0, BOT_SKILL_CONTENT_MAX_LENGTH));
        return;
      }
    }
    setContent(nextRaw);
  };

  const showEditorFields = isEditing || mode === "custom" || content.trim().length > 0;
  const canSubmit =
    !saving &&
    !loadingExisting &&
    showEditorFields &&
    name.trim().length > 0 &&
    content.trim().length > 0;

  const submit = async () => {
    if (!canSubmit) return;
    setSaving(true);
    const result = await upsertSkill({
      environmentId,
      input: {
        botId,
        ...(existingSkill ? { skillId: existingSkill.id } : {}),
        name: name.trim(),
        description: description.trim(),
        content: content.trim(),
        ...(fetchedSource ? { source: fetchedSource } : {}),
        enabled: existingSkill?.enabled ?? true,
      },
    });
    setSaving(false);
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        reportBotFailure(gt("Could not save skill"), squashAtomCommandFailure(result));
      }
      return;
    }
    onClose();
  };

  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open && !saving && installingLocalId === null) onClose();
      }}
    >
      <DialogPopup className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{isEditing ? gt("Edit skill") : gt("Add skill")}</DialogTitle>
          <DialogDescription>
            <T>
              Install a SKILL.md from GitHub, your machine, or write custom instructions scoped only
              to this bot.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <fieldset
            disabled={saving || loadingExisting || installingLocalId !== null}
            className="min-w-0 space-y-4"
          >
            {!isEditing ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  <T>Source</T>
                </span>
                <ToggleGroup
                  aria-label={gt("Skill source")}
                  value={[mode]}
                  onValueChange={(values) => {
                    const next = values[0] as AddMode | undefined;
                    if (next === "import" || next === "local" || next === "custom") {
                      setMode(next);
                    }
                  }}
                >
                  <Toggle value="import">
                    <T>GitHub / URL</T>
                  </Toggle>
                  <Toggle value="local">
                    <T>Local skills</T>
                  </Toggle>
                  <Toggle value="custom">
                    <T>Custom</T>
                  </Toggle>
                </ToggleGroup>
              </div>
            ) : null}

            {!isEditing && mode === "import" ? (
              <BotField
                label={gt("GitHub repo, skills.sh link, or SKILL.md URL")}
                htmlFor="bot-skill-source"
              >
                <div className="flex items-center gap-2">
                  <Input
                    id="bot-skill-source"
                    autoFocus
                    maxLength={1024}
                    placeholder={gt("e.g. owner/repo/skill-name or https://github.com/...")}
                    value={sourceInput}
                    onChange={(event) => {
                      setSourceInput(event.target.value);
                      setFetchMessage(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && sourceInput.trim()) {
                        event.preventDefault();
                        void handleFetchSource();
                      }
                    }}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={fetching || !sourceInput.trim()}
                    onClick={() => void handleFetchSource()}
                  >
                    <DownloadIcon />
                    {fetching ? gt("Fetching…") : gt("Fetch")}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  <T>
                    Accepts owner/repo/skill shorthand, skills.sh links, GitHub URLs, or any raw
                    SKILL.md URL. You can inspect instructions before installing.
                  </T>
                </p>
                {fetchMessage ? (
                  <p
                    role="status"
                    className={
                      fetchMessage.ok
                        ? "flex items-center gap-1.5 text-xs text-muted-foreground"
                        : "text-xs text-destructive"
                    }
                  >
                    {fetchMessage.ok ? (
                      <CheckIcon className="size-3.5 shrink-0 text-success" />
                    ) : null}
                    <span>{fetchMessage.text}</span>
                  </p>
                ) : null}
              </BotField>
            ) : null}

            {!isEditing && mode === "local" ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">
                    <T>
                      Skills found in ~/.agents, ~/.claude, ~/.codex, ~/.cursor, and ~/.gemini on
                      this machine.
                    </T>
                  </p>
                  <Button
                    size="xs"
                    variant="ghost-muted"
                    disabled={loadingLocal}
                    onClick={() => void refreshLocalSkills()}
                  >
                    <RefreshCwIcon className={cn(loadingLocal && "animate-spin")} />
                    <T>Refresh</T>
                  </Button>
                </div>
                {!localLoaded ? (
                  <p className="py-4 text-xs text-muted-foreground" role="status">
                    <T>Scanning local skills…</T>
                  </p>
                ) : localSkills.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-input/80 bg-accent/40 px-4 py-4 text-xs text-muted-foreground dark:bg-muted/50">
                    <T>No local SKILL.md files found yet. Use GitHub / URL or Custom to add one.</T>
                  </p>
                ) : (
                  <ul className="max-h-72 divide-y divide-border/70 overflow-y-auto rounded-lg border border-border bg-card dark:bg-card/50">
                    {localSkills.map((skill) => {
                      const alreadyInstalled = installedSkillIds.has(skill.id);
                      const busyInstalling = installingLocalId === skill.id;
                      return (
                        <li key={skill.id} className="flex items-center gap-3 px-3.5 py-2.5">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate text-sm font-medium">{skill.name}</p>
                              {alreadyInstalled ? (
                                <Badge variant="outline">{gt("Installed")}</Badge>
                              ) : null}
                            </div>
                            <p className="truncate text-xs text-muted-foreground">
                              {skill.description || skill.originLabel}
                            </p>
                          </div>
                          <Button
                            size="xs"
                            variant="outline"
                            disabled={installingLocalId !== null}
                            onClick={() => void handleInstallLocal(skill)}
                          >
                            {busyInstalling
                              ? gt("Installing…")
                              : alreadyInstalled
                                ? gt("Update")
                                : gt("Install")}
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ) : null}

            {loadingExisting ? (
              <p className="py-4 text-xs text-muted-foreground" role="status">
                <T>Loading skill…</T>
              </p>
            ) : showEditorFields && mode !== "local" ? (
              <>
                <BotField label={gt("Name")} htmlFor="bot-skill-name">
                  <Input
                    id="bot-skill-name"
                    autoFocus={mode === "custom" && !isEditing}
                    maxLength={BOT_SKILL_NAME_MAX_LENGTH}
                    placeholder={gt("e.g. Release checklist")}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                </BotField>
                <BotField label={gt("When to use it")} htmlFor="bot-skill-description">
                  <Input
                    id="bot-skill-description"
                    maxLength={BOT_SKILL_DESCRIPTION_MAX_LENGTH}
                    placeholder={gt("Short description so the bot knows when to load this skill.")}
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                  />
                </BotField>
                <BotField label={gt("Instructions (Markdown)")} htmlFor="bot-skill-content">
                  <Textarea
                    id="bot-skill-content"
                    className="max-h-64 min-h-40 overflow-y-auto"
                    maxLength={BOT_SKILL_CONTENT_MAX_LENGTH}
                    placeholder={gt("Paste a SKILL.md or write step-by-step instructions.")}
                    value={content}
                    onChange={(event) => handleContentChange(event.target.value)}
                  />
                </BotField>
                {fetchedSource ? (
                  <p className="truncate text-xs text-muted-foreground">
                    {gt("Source: {source}", { source: fetchedSource })}
                  </p>
                ) : null}
              </>
            ) : null}
          </fieldset>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" size="sm" disabled={saving} />}>
            <T>Cancel</T>
          </DialogClose>
          {mode !== "local" || isEditing ? (
            <Button size="sm" disabled={!canSubmit} onClick={() => void submit()}>
              {isEditing ? gt("Save skill") : gt("Install skill")}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
