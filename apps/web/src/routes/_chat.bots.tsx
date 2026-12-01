import { splitsSurrogatePair } from "@t3tools/shared/assistantCitations";
import { createFileRoute } from "@tanstack/react-router";

import { BotsPage, type BotsSearch } from "../components/bots/BotsPage";

const sliceParam = (value: string) => value.slice(0, splitsSurrogatePair(value, 200) ? 199 : 200);

export const Route = createFileRoute("/_chat/bots")({
  validateSearch: (raw: Record<string, unknown>): BotsSearch => ({
    ...(typeof raw.env === "string" && raw.env ? { env: sliceParam(raw.env) } : {}),
    ...(typeof raw.bot === "string" && raw.bot ? { bot: sliceParam(raw.bot) } : {}),
    ...(typeof raw.room === "string" && raw.room ? { room: sliceParam(raw.room) } : {}),
  }),
  component: BotsPage,
});
