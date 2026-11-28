import type { ComponentProps, ReactNode } from "react";
import { ChevronDownIcon } from "lucide-react";
import { cn } from "../../lib/utils";

const tones = {
  muted: {
    label:
      "text-sidebar-muted-foreground hover:text-sidebar-foreground focus-visible:text-sidebar-foreground",
    line: "bg-sidebar-border",
    chevron:
      "text-(--sidebar-icon-color) group-hover/section-header:text-sidebar-foreground group-focus-visible/section-header:text-sidebar-foreground",
  },
  emphasized: {
    label:
      "text-sidebar-foreground/80 hover:text-sidebar-foreground focus-visible:text-sidebar-foreground",
    line: "bg-sidebar-foreground/25",
    chevron: "",
  },
  accent: {
    label: "text-primary",
    line: "bg-primary/50",
    chevron: "",
  },
} as const;

export function CollapsibleSectionHeader({
  children,
  expanded,
  tone = "muted",
  variant = "default",
  accessory,
  ...buttonProps
}: Omit<ComponentProps<"button">, "className" | "style" | "aria-expanded"> & {
  expanded: boolean;
  tone?: keyof typeof tones;
  variant?: "default" | "panel";
  accessory?: ReactNode;
}) {
  return (
    <button
      {...buttonProps}
      type="button"
      aria-expanded={expanded}
      className={cn(
        "group/section-header flex h-8 w-full cursor-pointer items-center gap-2 rounded-(--control-radius) text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
        variant === "panel" ? "ps-2 pe-2.5" : "ps-(--sidebar-row-content-inset) pe-2",
        tones[tone].label,
      )}
    >
      <span className="min-w-0 truncate tracking-[0.01em]">{children}</span>
      {variant === "panel" ? (
        <span
          aria-hidden
          // A header with a trailing count drops its rule so it doesn't read as a leader.
          className={cn("h-px min-w-2 flex-1", tones[tone].line, accessory && "invisible")}
        />
      ) : (
        <span aria-hidden className="min-w-2 flex-1" />
      )}
      {accessory}
      <ChevronDownIcon
        aria-hidden
        className={cn(
          "size-3 shrink-0 stroke-2 transition-[transform,color]",
          tones[tone].chevron,
          !expanded && "-rotate-90",
        )}
      />
    </button>
  );
}

export function SectionHeaderStatus({ children }: { children: ReactNode }) {
  return (
    <span className="shrink-0 text-3xs leading-none text-destructive-foreground">{children}</span>
  );
}
