import { create } from "zustand";

interface BotChatViewState {
  readonly showActivityByBotId: Readonly<Record<string, boolean>>;
  readonly toggleShowActivity: (botId: string) => void;
}

/** Keeps bot home threads in clean WhatsApp-style Zen mode unless the owner toggles activity on. */
export const useBotChatViewStore = create<BotChatViewState>((set) => ({
  showActivityByBotId: {},
  toggleShowActivity: (botId) =>
    set((state) => ({
      showActivityByBotId: {
        ...state.showActivityByBotId,
        [botId]: !state.showActivityByBotId[botId],
      },
    })),
}));
