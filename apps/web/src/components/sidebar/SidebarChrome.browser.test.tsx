import { describe, expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { render } from "../../../test/render";
import { SidebarProvider } from "../ui/sidebar";
import { SidebarChromeFooter } from "./SidebarChrome";

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useLocation: (options?: { select?: (location: { pathname: string }) => unknown }) =>
    options?.select ? options.select({ pathname: "/" }) : { pathname: "/" },
  useNavigate: () => vi.fn(),
}));

vi.mock("../../env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../env")>()),
  isElectron: true,
}));

vi.mock("../../state/environments", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/environments")>()),
  usePullRequestsSupported: () => true,
  useIssuesSupported: () => true,
}));

vi.mock("./SidebarHostPressureWarning", () => ({
  SidebarHostPressureWarning: () => null,
}));

vi.mock("./SidebarProviderUpdatePill", () => ({
  SidebarProviderUpdatePill: () => null,
}));

vi.mock("./SidebarThreadUndoNotice", () => ({
  SidebarThreadUndoNotice: () => null,
}));

vi.mock("./useUpdateEverything", () => ({
  useUpdateEverything: () => ({
    hasUpdates: false,
    summary: "Update everything",
    version: null,
    providerCount: 0,
    rows: [],
    restarts: [],
    machines: [],
    run: async () => {},
  }),
}));

describe("SidebarChromeFooter", () => {
  it("fits all utility buttons inside the minimum sidebar width without a bots icon", async () => {
    await using screen = await render(
      <SidebarProvider>
        <div className="w-[208px] border-r border-sidebar-border">
          <SidebarChromeFooter />
        </div>
      </SidebarProvider>,
    );

    const footer = screen.container.querySelector<HTMLElement>('[data-slot="sidebar-footer"]');
    expect(footer).not.toBeNull();
    const footerRect = footer!.getBoundingClientRect();

    const buttons = [...footer!.querySelectorAll<HTMLButtonElement>("button")];
    expect(buttons).toHaveLength(5);
    expect(footer!.querySelector('button[aria-label="Bots"]')).toBeNull();

    for (const button of buttons) {
      const rect = button.getBoundingClientRect();
      expect(rect.left).toBeGreaterThanOrEqual(footerRect.left);
      expect(rect.right).toBeLessThanOrEqual(footerRect.right);
    }
  });
});
