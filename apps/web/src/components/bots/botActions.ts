import { thrownErrorMessage } from "@t3tools/client-runtime/errors";

import { m } from "../../i18n/messages";
import { stackedThreadToast, toastManager } from "../ui/toast";

export function reportBotFailure(title: string, error: unknown) {
  toastManager.add(
    stackedThreadToast({
      type: "error",
      title,
      description:
        error instanceof Error ? (thrownErrorMessage(error, m) ?? error.message) : String(error),
    }),
  );
}
