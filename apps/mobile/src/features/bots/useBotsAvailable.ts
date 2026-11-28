import type { EnvironmentId } from "@t3tools/contracts";

import { useServerConfigs } from "../../state/entities";

/** Bots are a beta: an environment offers them only when it supports them and the flag is on. */
export function useBotsEnabledEnvironments(): ReadonlySet<EnvironmentId> {
  const enabled = new Set<EnvironmentId>();
  for (const [environmentId, config] of useServerConfigs()) {
    if (config.environment.capabilities.bots === true && config.settings.botsEnabled === true) {
      enabled.add(environmentId);
    }
  }
  return enabled;
}
