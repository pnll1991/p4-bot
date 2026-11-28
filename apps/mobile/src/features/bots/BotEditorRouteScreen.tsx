import { T, useGT, useLocale, useMessages } from "gt-react-native";
import { useAtomValue } from "@effect/atom-react";
import { useNavigation, usePreventRemove, type StaticScreenProps } from "@react-navigation/native";
import {
  AuthOrchestrationOperateScope,
  BOT_NAME_MAX_LENGTH,
  BOT_NOTES_MAX_LENGTH,
  BOT_PERSONA_MAX_LENGTH,
  BotId,
  EnvironmentId,
  ThreadId,
} from "@t3tools/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { useRef, useState } from "react";
import { Pressable, TextInput as RNTextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";
import { Menu } from "../../components/ui/Menu";
import { SymbolView } from "../../components/ui/AppSymbol";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { ThemedSwitch } from "../../components/ui/ThemedSwitch";
import { buildModelOptions } from "../../lib/modelOptions";
import { withImplicitFastModeSelection } from "../../lib/providerOptions";
import { useEnvironmentServerConfig, useProjects } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { readEnvironmentScope } from "../../state/session";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import { SettingsScreen } from "../settings/components/SettingsScreen";
import { SettingsSection } from "../settings/components/SettingsSection";
import { describeScheduledTaskSchedule } from "../settings/SettingsScheduledTasksRouteScreen";
import { scheduledTaskDefaultModel } from "../settings/scheduledTaskDraft";
import {
  botDraftHasChanges,
  botDraftProblem,
  botTriggers,
  botUpsertInput,
  createBotDraft,
  editBotDraft,
  type BotDraft,
} from "./botDraft";

export type BotEditorParams = {
  readonly environmentId: string;
  readonly botId?: string;
};

function TextField(props: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly maxLength: number;
  readonly placeholder?: string;
  readonly multiline?: boolean;
  readonly disabled?: boolean;
  readonly borderTop?: boolean;
}) {
  return (
    <View
      className={
        props.borderTop ? "gap-2 border-t border-border-subtle px-4 py-3" : "gap-2 px-4 py-3"
      }
    >
      <Text className="text-sm text-foreground-muted">{props.label}</Text>
      <RNTextInput
        accessibilityLabel={props.label}
        value={props.value}
        readOnly={props.disabled}
        onChangeText={props.onChange}
        maxLength={props.maxLength}
        multiline={props.multiline}
        textAlignVertical={props.multiline ? "top" : "center"}
        placeholder={props.placeholder}
        placeholderTextColorClassName="accent-foreground-muted"
        className={
          props.multiline
            ? "min-h-24 font-sans text-base text-foreground"
            : "min-h-8 font-sans text-base text-foreground"
        }
      />
    </View>
  );
}

function SelectRow(props: {
  readonly label: string;
  readonly value: string;
  readonly actions: Parameters<typeof Menu>[0]["actions"];
  readonly onSelect: (id: string) => void;
  readonly borderTop?: boolean;
}) {
  const gt = useGT();
  return (
    <Menu
      actions={props.actions}
      onPressAction={({ nativeEvent }) => props.onSelect(nativeEvent.event)}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gt("{label}, {value}", { label: props.label, value: props.value })}
        className={
          props.borderTop
            ? "min-h-14 flex-row items-center gap-3 border-t border-border-subtle px-4 py-3 active:opacity-70"
            : "min-h-14 flex-row items-center gap-3 px-4 py-3 active:opacity-70"
        }
      >
        <Text textRole="body" className="text-foreground">
          {props.label}
        </Text>
        <Text
          textRole="footnote"
          className="min-w-0 flex-1 text-right text-foreground-muted"
          numberOfLines={1}
        >
          {props.value}
        </Text>
        <SymbolView
          name="chevron.down"
          size={14}
          tintColorClassName="accent-chevron"
          type="monochrome"
        />
      </Pressable>
    </Menu>
  );
}

export function SettingsBotEditRouteScreen({ route }: StaticScreenProps<BotEditorParams>) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const selectDetail = useSelectWorkspaceDetail();
  const environmentId = EnvironmentId.make(route.params.environmentId);
  const botId = route.params.botId === undefined ? null : BotId.make(route.params.botId);
  const config = useEnvironmentServerConfig(environmentId);
  const projects = useProjects()
    .filter((project) => project.environmentId === environmentId && project.archivedAt == null)
    .sort((left, right) => Number(right.pinnedAt != null) - Number(left.pinnedAt != null));
  const bots = useEnvironmentQuery(serverEnvironment.botsLive({ environmentId, input: {} }));
  const tasks = useEnvironmentQuery(
    serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
  );
  const canOperate = useAtomValue(serverEnvironment.upsertBot.permissionAtom(environmentId));
  const upsert = useAtomCommand(serverEnvironment.upsertBot, {
    label: "bot upsert",
    reportFailure: false,
  });
  const remove = useAtomCommand(serverEnvironment.deleteBot, {
    label: "bot delete",
    reportFailure: false,
  });
  const wake = useAtomCommand(serverEnvironment.wakeBot, {
    label: "bot wake",
    reportFailure: false,
  });

  const bot = botId === null ? null : (bots.data?.bots.find((entry) => entry.id === botId) ?? null);
  const loading = botId !== null && bots.data === null && bots.error === null;
  const defaultProject = projects[0] ?? null;
  const base: BotDraft | null =
    botId === null
      ? createBotDraft(
          defaultProject?.id ?? null,
          scheduledTaskDefaultModel(config, defaultProject),
        )
      : bot === null
        ? null
        : editBotDraft(bot);
  // The owner's edits overlay the live bot, so changes made elsewhere still show in fields not touched.
  const [edits, setEdits] = useState<Partial<BotDraft>>({});
  const draft = base === null ? null : { ...base, ...edits };
  const hasChanges = base !== null && draft !== null && botDraftHasChanges(base, draft);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const saved = useRef(false);
  const edit = (patch: Partial<BotDraft>) => {
    if (!saving) setEdits((current) => ({ ...current, ...patch }));
  };

  usePreventRemove(hasChanges || saving, ({ data }) => {
    if (saved.current) {
      navigation.dispatch(data.action);
      return;
    }
    if (saving) {
      Dialog.alert(gt("Saving bot"), gt("Wait for the bot to finish saving before leaving."));
      return;
    }
    Dialog.alert(gt("Discard changes?"), gt("Your unsaved changes will be lost."), [
      { text: gt("Keep editing"), style: "cancel" },
      {
        text: gt("Discard changes"),
        style: "destructive",
        onPress: () => navigation.dispatch(data.action),
      },
    ]);
  });

  const failure = (title: string, result: AtomCommandResult<unknown, unknown>) => {
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      Dialog.alert(title, String(squashAtomCommandFailure(result)));
    }
  };

  const save = async () => {
    if (!draft || saving || !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) {
      return;
    }
    const problem = botDraftProblem(draft);
    if (problem !== null) {
      Dialog.alert(
        gt("Incomplete bot"),
        problem === "tooLong"
          ? gt("A name, persona or notes field is too long.")
          : gt("Add a name, project and model."),
      );
      return;
    }
    const input = botUpsertInput(
      draft,
      draft.modelSelection &&
        withImplicitFastModeSelection(draft.modelSelection, config?.providers ?? []),
    );
    if (input === null) return;
    setSaving(true);
    const result = await upsert({ environmentId, input });
    setSaving(false);
    if (result._tag === "Failure") {
      failure(gt("Could not save bot"), result);
      return;
    }
    saved.current = true;
    if (navigation.isFocused()) navigation.goBack();
  };

  const openChat = async () => {
    if (!bot || busy || !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) return;
    setBusy(true);
    const result = await wake({ environmentId, input: { id: bot.id } });
    setBusy(false);
    if (result._tag === "Failure") {
      failure(gt("Could not open chat"), result);
      return;
    }
    selectDetail({
      name: "Thread",
      params: {
        environmentId: String(environmentId),
        threadId: String(ThreadId.make(result.value.threadId)),
      },
    });
  };

  const confirmDelete = () => {
    if (!bot) return;
    Dialog.alert(
      gt("Delete bot?"),
      gt("{name} and its triggers will be removed.", { name: bot.name }),
      [
        { text: gt("Cancel"), style: "cancel" },
        {
          text: gt("Delete"),
          style: "destructive",
          onPress: () => {
            void (async () => {
              setBusy(true);
              const result = await remove({ environmentId, input: { id: bot.id } });
              setBusy(false);
              if (result._tag === "Failure") {
                failure(gt("Could not delete bot"), result);
                return;
              }
              saved.current = true;
              if (navigation.isFocused()) navigation.goBack();
            })();
          },
        },
      ],
    );
  };

  const modelOptions = buildModelOptions(config, null, undefined, draft?.projectId ?? null);
  const selectedModel = draft?.modelSelection ?? null;
  const modelLabel =
    modelOptions.find(
      (option) =>
        option.selection.instanceId === selectedModel?.instanceId &&
        option.selection.model === selectedModel?.model,
    )?.label ??
    selectedModel?.model ??
    (modelOptions.length ? gt("Choose model") : gt("No models available"));
  const triggers = botId === null ? [] : botTriggers(tasks.data?.tasks ?? [], botId);

  return (
    <SettingsScreen
      title={botId === null ? gt("New bot") : gt("Edit bot")}
      guardBack={hasChanges || saving}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="gap-5 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 18 }}
      >
        {draft === null ? (
          <Text className="px-2 text-base text-foreground-muted">
            {loading ? gt("Loading bot…") : gt("This bot no longer exists.")}
          </Text>
        ) : (
          <View className="gap-5" pointerEvents={saving ? "none" : "auto"}>
            <SettingsSection>
              <TextField
                label={gt("Name")}
                value={draft.name}
                maxLength={BOT_NAME_MAX_LENGTH}
                placeholder={gt("Issue triager")}
                disabled={saving}
                onChange={(name) => edit({ name })}
              />
              <TextField
                borderTop
                multiline
                label={gt("Who it is and what it does")}
                value={draft.persona}
                maxLength={BOT_PERSONA_MAX_LENGTH}
                disabled={saving}
                onChange={(persona) => edit({ persona })}
              />
              <TextField
                borderTop
                multiline
                label={gt("Notes")}
                value={draft.notes}
                maxLength={BOT_NOTES_MAX_LENGTH}
                placeholder={gt("The bot keeps its own memory here.")}
                disabled={saving}
                onChange={(notes) => edit({ notes })}
              />
            </SettingsSection>
            <SettingsSection
              title={gt("Context", { $context: "section heading: project and model" })}
            >
              <SelectRow
                label={gt("Project")}
                value={
                  projects.find((project) => project.id === draft.projectId)?.title ??
                  (projects.length ? gt("Choose project") : gt("No projects available"))
                }
                actions={projects.map((project) => ({
                  id: project.id,
                  title: project.title,
                  state: project.id === draft.projectId ? ("on" as const) : undefined,
                }))}
                onSelect={(id) => {
                  const project = projects.find((item) => item.id === id);
                  if (project) edit({ projectId: project.id });
                }}
              />
              <SelectRow
                borderTop
                label={gt("Model")}
                value={modelLabel}
                actions={modelOptions.map((option) => ({
                  id: option.key,
                  title: option.label,
                  subtitle: option.providerLabel,
                  state:
                    option.selection.instanceId === selectedModel?.instanceId &&
                    option.selection.model === selectedModel?.model
                      ? ("on" as const)
                      : undefined,
                }))}
                onSelect={(id) => {
                  const option = modelOptions.find((item) => item.key === id);
                  if (option) edit({ modelSelection: option.selection });
                }}
              />
              <View className="min-h-14 flex-row items-center gap-3 border-t border-border-subtle px-4 py-3">
                <Text textRole="body" className="min-w-0 flex-1 text-foreground">
                  {gt("Enabled", { $context: "switch label, whether the bot is active" })}
                </Text>
                <ThemedSwitch
                  accessibilityLabel={gt("Bot enabled")}
                  value={draft.enabled}
                  onValueChange={(enabled) => edit({ enabled })}
                />
              </View>
            </SettingsSection>
            {bot ? (
              <SettingsSection title={gt("Triggers")}>
                {triggers.length === 0 ? (
                  <Text className="p-4 text-base text-foreground-muted">
                    <T>No triggers yet.</T>
                  </Text>
                ) : (
                  triggers.map((task, index) => (
                    <View
                      key={task.id}
                      className={
                        index === 0
                          ? "gap-1 px-4 py-3"
                          : "gap-1 border-t border-border-subtle px-4 py-3"
                      }
                    >
                      <Text textRole="body" className="text-foreground" numberOfLines={1}>
                        {task.title}
                      </Text>
                      <Text className="text-sm text-foreground-muted" numberOfLines={2}>
                        {task.enabled
                          ? describeScheduledTaskSchedule(task, tasks.data?.timeZone, m, locale)
                          : gt("{schedule} · Paused", {
                              schedule: describeScheduledTaskSchedule(
                                task,
                                tasks.data?.timeZone,
                                m,
                                locale,
                              ),
                            })}
                      </Text>
                    </View>
                  ))
                )}
                <Text className="border-t border-border-subtle px-4 py-3 text-sm text-foreground-muted">
                  <T>Add or change triggers from the web app or ask the bot to schedule them.</T>
                </Text>
              </SettingsSection>
            ) : null}
            <View className="gap-3">
              <Button
                tone="primary"
                fullWidth
                label={botId === null ? gt("Create bot") : gt("Save")}
                loading={saving}
                disabled={!canOperate || (botId !== null && !hasChanges)}
                onPress={() => void save()}
              />
              {bot ? (
                <>
                  <Button
                    fullWidth
                    icon="bubble.left"
                    label={gt("Open chat")}
                    loading={busy}
                    disabled={!canOperate || !bot.enabled || hasChanges}
                    onPress={() => void openChat()}
                  />
                  <Button
                    tone="danger"
                    fullWidth
                    label={gt("Delete bot")}
                    disabled={!canOperate || busy}
                    onPress={confirmDelete}
                  />
                </>
              ) : null}
            </View>
          </View>
        )}
      </ScrollView>
    </SettingsScreen>
  );
}
