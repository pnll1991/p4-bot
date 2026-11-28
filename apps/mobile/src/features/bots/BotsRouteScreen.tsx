import { T, useGT } from "gt-react-native";
import { useAtomValue } from "@effect/atom-react";
import { useNavigation, type NavigationProp } from "@react-navigation/native";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts";
import { useState } from "react";
import { AppState, Platform, Pressable, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { EnvironmentMachineSymbol } from "../../components/EnvironmentMachineSymbol";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { useProjects } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { SettingsScreen } from "../settings/components/SettingsScreen";
import { SettingsSection } from "../settings/components/SettingsSection";
import { useSettingsEnvironmentFilter } from "../settings/settings-environment-filter";
import type { SettingsTarget } from "../settings/settings-environment-filter";
import { botStatusLine } from "./botDraft";
import { useBotsEnabledEnvironments } from "./useBotsAvailable";
import { useMessages } from "gt-react-native";

type BotRoutes = {
  SettingsBotEdit: { readonly environmentId: string; readonly botId?: string };
};

export function SettingsBotsRouteScreen() {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const [now, setNow] = useState(Date.now);
  useFocusEffect(() => {
    const updateNow = () => setNow(Date.now());
    updateNow();
    const timer = setInterval(updateNow, 60_000);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") updateNow();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  });
  const { selectedTargets } = useSettingsEnvironmentFilter();
  const enabled = useBotsEnabledEnvironments();
  const visible = selectedTargets.filter((target) => enabled.has(target.environmentId));

  return (
    <SettingsScreen title={gt("Bots")}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="gap-5 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 18 }}
      >
        {visible.length > 0 ? (
          visible.map((environment) => (
            <EnvironmentBots key={environment.environmentId} environment={environment} now={now} />
          ))
        ) : (
          <Text className="px-2 text-base text-foreground-muted">
            <T>
              Bots are off. Turn them on in Labs for an environment to create named assistants with
              their own chat.
            </T>
          </Text>
        )}
      </ScrollView>
    </SettingsScreen>
  );
}

function EnvironmentBots(props: { readonly environment: SettingsTarget; readonly now: number }) {
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation<NavigationProp<BotRoutes>>();
  const { environmentId } = props.environment;
  const bots = useEnvironmentQuery(serverEnvironment.botsLive({ environmentId, input: {} }));
  const projects = useProjects();
  const canOperate = useAtomValue(serverEnvironment.upsertBot.permissionAtom(environmentId));
  const open = (botId?: string) =>
    navigation.navigate("SettingsBotEdit", {
      environmentId: String(environmentId),
      ...(botId === undefined ? {} : { botId }),
    });

  return (
    <SettingsSection
      title={props.environment.label}
      titleIcon={
        <EnvironmentMachineSymbol
          kind={resolveEnvironmentMachineKind(props.environment.serverConfig)}
          size={16}
          tintColorClassName={
            Platform.OS === "android" ? "accent-primary" : "accent-foreground-muted"
          }
        />
      }
    >
      {bots.error ? (
        <Text className="p-4 text-base text-danger-foreground">{bots.error}</Text>
      ) : !bots.data ? (
        <Text className="p-4 text-base text-foreground-muted">
          <T>Loading bots…</T>
        </Text>
      ) : bots.data.bots.length === 0 ? (
        <Text className="p-4 text-base text-foreground-muted">
          <T>No bots yet.</T>
        </Text>
      ) : (
        bots.data.bots.map((bot, index) => {
          const project = projects.find(
            (entry) => entry.environmentId === environmentId && entry.id === bot.projectId,
          );
          return (
            <Pressable
              key={bot.id}
              accessibilityRole="button"
              accessibilityLabel={gt("Edit {name}", { name: bot.name })}
              onPress={() => open(bot.id)}
              className={
                index === 0
                  ? "min-h-14 flex-row items-center gap-3 px-4 py-3 active:opacity-70"
                  : "min-h-14 flex-row items-center gap-3 border-t border-border-subtle px-4 py-3 active:opacity-70"
              }
            >
              <View className="min-w-0 flex-1 gap-1">
                <Text textRole="body" className="text-foreground" numberOfLines={1}>
                  {bot.name}
                </Text>
                <Text className="text-sm text-foreground-muted" numberOfLines={1}>
                  {project
                    ? `${project.title} · ${botStatusLine(bot, props.now, m)}`
                    : botStatusLine(bot, props.now, m)}
                </Text>
              </View>
              <SymbolView
                name="chevron.right"
                size={14}
                tintColorClassName="accent-chevron"
                type="monochrome"
              />
            </Pressable>
          );
        })
      )}
      <Pressable
        accessibilityRole="button"
        disabled={!canOperate}
        onPress={() => open()}
        className="min-h-14 flex-row items-center gap-3 border-t border-border-subtle px-4 py-3 active:opacity-70 disabled:opacity-50"
      >
        <Text textRole="body" className="min-w-0 flex-1 text-foreground">
          <T>New bot</T>
        </Text>
        <SymbolView name="plus" size={16} tintColorClassName="accent-icon" />
      </Pressable>
    </SettingsSection>
  );
}
