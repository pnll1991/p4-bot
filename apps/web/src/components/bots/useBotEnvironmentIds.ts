import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { Bot, EnvironmentId, ThreadId } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";

import { useServerConfigs } from "../../state/entities";
import { useConnectedEnvironmentIds } from "../../state/environments";
import { environmentPresentations, environmentSummaries } from "../../state/presentation";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";

/** The connected environments whose server supports bots and has them turned on in Labs. */
export function useBotEnvironmentIds(): ReadonlyArray<EnvironmentId> {
  const connectedIds = useConnectedEnvironmentIds();
  const configs = useServerConfigs();
  return connectedIds.filter((id) => {
    const config = configs.get(id);
    return (
      config?.settings?.botsEnabled === true && config.environment?.capabilities?.bots === true
    );
  });
}

const botHomeThreadKeysAtom = Atom.make((get): ReadonlySet<string> => {
  const connectedIds = get(environmentSummaries.connectedEnvironmentIdsAtom);
  const configs = get(environmentPresentations.serverConfigsAtom);
  const keys = new Set<string>();
  for (const environmentId of connectedIds) {
    const config = configs.get(environmentId);
    if (config?.settings?.botsEnabled !== true || config.environment?.capabilities?.bots !== true) {
      continue;
    }
    const result = get(serverEnvironment.botsLive({ environmentId, input: {} }));
    const data = AsyncResult.getOrElse(result, () => null);
    if (!data) continue;
    for (const bot of data.bots) {
      if (bot.threadId !== null) {
        keys.add(scopedThreadKey(scopeThreadRef(environmentId, bot.threadId)));
      }
    }
  }
  return keys;
}).pipe(Atom.withLabel("bots:home-thread-keys"));

/** Scoped keys of live bot home threads so the main sidebar thread list does not duplicate them. */
export function useBotHomeThreadKeys(): ReadonlySet<string> {
  return useAtomValue(botHomeThreadKeysAtom);
}

export interface SidebarBotEntry {
  readonly environmentId: EnvironmentId;
  readonly bot: Bot;
}

const sidebarBotsAtom = Atom.make(
  (
    get,
  ): {
    readonly entries: ReadonlyArray<SidebarBotEntry>;
    readonly loaded: boolean;
  } => {
    const connectedIds = get(environmentSummaries.connectedEnvironmentIdsAtom);
    const configs = get(environmentPresentations.serverConfigsAtom);
    const entries: SidebarBotEntry[] = [];
    let loaded = true;
    for (const environmentId of connectedIds) {
      const config = configs.get(environmentId);
      if (config?.settings.botsEnabled !== true || config.environment.capabilities.bots !== true) {
        continue;
      }
      const result = get(serverEnvironment.botsLive({ environmentId, input: {} }));
      const data = AsyncResult.getOrElse(result, () => null);
      if (data === null) {
        loaded = false;
        continue;
      }
      for (const bot of data.bots) {
        entries.push({ environmentId, bot });
      }
    }
    entries.sort(
      (left, right) =>
        Number(right.bot.enabled) - Number(left.bot.enabled) ||
        left.bot.name.localeCompare(right.bot.name),
    );
    return { entries, loaded };
  },
).pipe(Atom.withLabel("bots:sidebar-entries"));

/** Live bot entries across all bot-enabled connected environments for the sidebar section. */
export function useSidebarBots(): {
  readonly entries: ReadonlyArray<SidebarBotEntry>;
  readonly loaded: boolean;
} {
  return useAtomValue(sidebarBotsAtom);
}

/** The bot whose home thread is open, or null if this is a normal thread or bots are off. */
export function useBotForThread(
  environmentId: EnvironmentId,
  threadId: ThreadId | null,
): Bot | null {
  const botEnvironmentIds = useBotEnvironmentIds();
  const enabled = threadId !== null && botEnvironmentIds.includes(environmentId);
  const bots = useEnvironmentQuery(
    enabled ? serverEnvironment.botsLive({ environmentId, input: {} }) : null,
  );
  return threadId === null
    ? null
    : (bots.data?.bots?.find((bot) => bot.threadId === threadId) ?? null);
}
