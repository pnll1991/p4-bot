import { useAtomValue } from "@effect/atom-react";
import type {
  EnvironmentId,
  ModelSelection,
  ProviderInstanceId,
  RuntimeMode,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { useGT, useMessages } from "gt-react";
import type { ReactNode } from "react";

import { useEnvironmentSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { getCustomModelOptionsByInstance, selectsPlanAgent } from "../../modelSelection";
import { providerInstanceEntriesFor } from "../../providerInstances";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import {
  ComposerEffortColumn,
  ComposerTraitsFooter,
  describeComposerEffort,
} from "../chat/ComposerModelEffort";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { runtimeModeConfig, runtimeModeOptions } from "../chat/runtimeModeConfig";
import type { TraitsSelectionInput } from "../chat/TraitsPicker";
import { scheduledTaskDefaultModel } from "../settings/scheduledTasksSettings.logic";
import { SETTINGS_PICKER_TRIGGER_CLASSNAME } from "../settings/settingsLayout";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";

/** Quiet form field label tier so entered values read stronger than field names. */
export function BotField({
  label,
  htmlFor,
  children,
}: {
  readonly label: string;
  readonly htmlFor?: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      {htmlFor === undefined ? (
        <span className="block text-xs font-medium text-foreground/75">{label}</span>
      ) : (
        <label htmlFor={htmlFor} className="block text-xs font-medium text-foreground/75">
          {label}
        </label>
      )}
      {children}
    </div>
  );
}

/**
 * The model the bot runs with, falling back to the environment's default until one is picked.
 * Null while no provider is usable.
 */
export function useBotModelSelection(
  environmentId: EnvironmentId,
  picked: ModelSelection | null,
): ModelSelection | null {
  const settings = useEnvironmentSettings(environmentId);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  const entries = providerInstanceEntriesFor(providers, settings, null);
  return picked && entries.some((entry) => entry.instanceId === picked.instanceId && entry.enabled)
    ? picked
    : scheduledTaskDefaultModel(settings, null, entries);
}

export function BotModelFields({
  environmentId,
  selection,
  runtimeMode,
  disabled,
  onSelectionChange,
  onRuntimeModeChange,
}: {
  readonly environmentId: EnvironmentId;
  /** From {@link useBotModelSelection}. */
  readonly selection: ModelSelection | null;
  readonly runtimeMode: RuntimeMode;
  readonly disabled: boolean;
  readonly onSelectionChange: (selection: ModelSelection) => void;
  readonly onRuntimeModeChange: (mode: RuntimeMode) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const settings = useEnvironmentSettings(environmentId);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  const entries = providerInstanceEntriesFor(providers, settings, null);
  const instanceId = selection?.instanceId ?? entries[0]?.instanceId ?? ("" as ProviderInstanceId);
  const model = selection?.model ?? "";
  const entry = entries.find((candidate) => candidate.instanceId === instanceId);
  const modelOptionsByInstance = getCustomModelOptionsByInstance(
    settings,
    providers,
    instanceId,
    model,
  );
  const traitsInput: TraitsSelectionInput | null =
    selection && entry
      ? {
          provider: entry.driverKind,
          instanceId,
          models: entry.models,
          model,
          modelOptions: selection.options ?? [],
          allowPromptInjectedEffort: false,
          includePlanAgent: selectsPlanAgent(selection.options),
          onModelOptionsChange: (options) =>
            onSelectionChange(createModelSelection(instanceId, model, options)),
        }
      : null;
  const effort = describeComposerEffort(traitsInput, settings.effortDisplay, "sm", messages);
  return (
    <div className="grid gap-x-4 gap-y-5 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,14rem)]">
      <BotField label={gt("Model")}>
        <ProviderModelPicker
          environmentId={environmentId}
          disabled={disabled}
          activeInstanceId={instanceId}
          model={model}
          lockedProvider={null}
          instanceEntries={entries}
          modelOptionsByInstance={modelOptionsByInstance}
          isComposerOwned={false}
          showChevron
          triggerSuffix={effort.suffix}
          triggerDetail={effort.detail}
          effortColumn={traitsInput ? <ComposerEffortColumn traits={traitsInput} /> : undefined}
          footer={traitsInput ? <ComposerTraitsFooter traits={traitsInput} /> : undefined}
          triggerClassName={cn(
            SETTINGS_PICKER_TRIGGER_CLASSNAME,
            "group/model-trigger h-9 max-w-full px-2.5 sm:h-8 sm:max-w-full",
          )}
          onInstanceModelChange={(nextInstanceId, nextModel) => {
            if (nextInstanceId === selection?.instanceId && nextModel === selection.model) return;
            onSelectionChange(createModelSelection(nextInstanceId, nextModel));
          }}
        />
      </BotField>
      <BotField label={gt("Permissions")} htmlFor="bot-runtime-mode">
        <Select
          value={runtimeMode}
          disabled={disabled}
          onValueChange={(value) => {
            if (value !== null) onRuntimeModeChange(value);
          }}
        >
          <SelectTrigger id="bot-runtime-mode">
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
      </BotField>
    </div>
  );
}
