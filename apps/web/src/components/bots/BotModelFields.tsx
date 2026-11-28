import { useAtomValue } from "@effect/atom-react";
import type {
  EnvironmentId,
  ModelSelection,
  ProjectId,
  ProviderInstanceId,
  RuntimeMode,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { useGT, useMessages } from "gt-react";

import { useEnvironmentSettings } from "../../hooks/useSettings";
import { getCustomModelOptionsByInstance, selectsPlanAgent } from "../../modelSelection";
import { providerInstanceEntriesFor } from "../../providerInstances";
import { useProjects } from "../../state/entities";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { runtimeModeConfig, runtimeModeOptions } from "../chat/runtimeModeConfig";
import { TraitsPicker } from "../chat/TraitsPicker";
import { scheduledTaskDefaultModel } from "../settings/scheduledTasksSettings.logic";
import { Field } from "../settings/ScheduleTimeFields";
import { SETTINGS_PICKER_TRIGGER_CLASSNAME } from "../settings/settingsLayout";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";

/**
 * The model the bot runs with, falling back to the project's default until one is picked.
 * Null while no provider is usable.
 */
export function useBotModelSelection(
  environmentId: EnvironmentId,
  projectId: ProjectId | "",
  picked: ModelSelection | null,
): ModelSelection | null {
  const project = useProjects().find(
    (entry) => entry.environmentId === environmentId && entry.id === projectId,
  );
  const settings = useEnvironmentSettings(environmentId);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  const entries = providerInstanceEntriesFor(providers, settings, project?.id ?? null);
  return picked && entries.some((entry) => entry.instanceId === picked.instanceId && entry.enabled)
    ? picked
    : scheduledTaskDefaultModel(settings, project ?? null, entries);
}

export function BotModelFields({
  environmentId,
  projectId,
  selection,
  runtimeMode,
  disabled,
  onSelectionChange,
  onRuntimeModeChange,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | "";
  /** From {@link useBotModelSelection}. */
  readonly selection: ModelSelection | null;
  readonly runtimeMode: RuntimeMode;
  readonly disabled: boolean;
  readonly onSelectionChange: (selection: ModelSelection) => void;
  readonly onRuntimeModeChange: (mode: RuntimeMode) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const project = useProjects().find(
    (entry) => entry.environmentId === environmentId && entry.id === projectId,
  );
  const settings = useEnvironmentSettings(environmentId);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  const entries = providerInstanceEntriesFor(providers, settings, project?.id ?? null);
  const instanceId = selection?.instanceId ?? entries[0]?.instanceId ?? ("" as ProviderInstanceId);
  const model = selection?.model ?? "";
  const entry = entries.find((candidate) => candidate.instanceId === instanceId);
  const modelOptionsByInstance = getCustomModelOptionsByInstance(
    settings,
    providers,
    instanceId,
    model,
  );
  return (
    <>
      <Field label={gt("Model")}>
        <div className="flex flex-wrap items-center gap-1.5">
          <ProviderModelPicker
            environmentId={environmentId}
            disabled={disabled}
            activeInstanceId={instanceId}
            model={model}
            lockedProvider={null}
            instanceEntries={entries}
            modelOptionsByInstance={modelOptionsByInstance}
            isComposerOwned={false}
            triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
            onInstanceModelChange={(nextInstanceId, nextModel) => {
              if (nextInstanceId === selection?.instanceId && nextModel === selection.model) return;
              onSelectionChange(createModelSelection(nextInstanceId, nextModel));
            }}
          />
          {selection && entry ? (
            <TraitsPicker
              provider={entry.driverKind}
              models={entry.models}
              model={model}
              modelOptions={selection.options ?? []}
              allowPromptInjectedEffort={false}
              includePlanAgent={selectsPlanAgent(selection.options)}
              disabled={disabled}
              triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
              onModelOptionsChange={(options) =>
                onSelectionChange(createModelSelection(instanceId, model, options))
              }
            />
          ) : null}
        </div>
      </Field>
      <Field label={gt("Permissions")} htmlFor="bot-runtime-mode">
        <Select
          value={runtimeMode}
          disabled={disabled}
          onValueChange={(value) => {
            if (value !== null) onRuntimeModeChange(value);
          }}
        >
          <SelectTrigger size="sm" id="bot-runtime-mode">
            <SelectValue>{messages(runtimeModeConfig[runtimeMode].label)}</SelectValue>
          </SelectTrigger>
          <SelectPopup>
            {runtimeModeOptions.map((mode) => (
              <SelectItem key={mode} value={mode} label={messages(runtimeModeConfig[mode].label)}>
                <span className="block">{messages(runtimeModeConfig[mode].label)}</span>
                <span className="block text-xs text-muted-foreground">
                  {messages(runtimeModeConfig[mode].description)}
                </span>
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </Field>
    </>
  );
}
