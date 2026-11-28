import type { EnvironmentId } from "@t3tools/contracts";

import { useServerConfigs } from "../../state/entities";
import { useConnectedEnvironmentIds } from "../../state/environments";

/** The connected environments whose server supports bots and has them turned on in Labs. */
export function useBotEnvironmentIds(): ReadonlyArray<EnvironmentId> {
  const connectedIds = useConnectedEnvironmentIds();
  const configs = useServerConfigs();
  return connectedIds.filter((id) => {
    const config = configs.get(id);
    return config?.settings.botsEnabled === true && config.environment.capabilities.bots === true;
  });
}
