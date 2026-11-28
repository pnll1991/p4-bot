import { BOT_AVATAR_IDS, type BotAvatarId } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { cn } from "../../lib/utils";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const BOT_AVATAR_NAMES: Record<BotAvatarId, string> = {
  mouse: "Mousebot",
  raccoon: "Rakazo",
  grok: "Grokbot",
  cat: "Catbot",
  owl: "Owlbot",
  fox: "Foxbot",
  octo: "Octobot",
  ghost: "Ghostbot",
  bear: "Bearbot",
  frog: "Frogbot",
  duck: "Duckbot",
  alien: "Alienbot",
};

/** Deterministic mascot when a bot has no explicit avatar stored yet. */
export function resolveBotAvatar(
  avatar: BotAvatarId | null | undefined,
  seed: string,
): BotAvatarId {
  if (avatar != null) return avatar;
  let hash = 2166136261;
  for (const ch of seed) {
    hash ^= ch.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return BOT_AVATAR_IDS[(hash >>> 0) % BOT_AVATAR_IDS.length] ?? "mouse";
}

/* oxlint-disable shadcn/no-raw-colors -- fixed mascot SVG illustration palette */
function AvatarArtwork({ avatar }: { readonly avatar: BotAvatarId }) {
  switch (avatar) {
    case "mouse":
      return (
        <>
          <rect width="32" height="32" rx="8" fill="#0f2933" />
          <circle cx="8.5" cy="9.5" r="5" fill="#94a3b8" />
          <circle cx="8.5" cy="9.5" r="2.8" fill="#f48fb1" />
          <circle cx="23.5" cy="9.5" r="5" fill="#94a3b8" />
          <circle cx="23.5" cy="9.5" r="2.8" fill="#f48fb1" />
          <rect x="6.5" y="10" width="19" height="16" rx="7.5" fill="#dce7ec" />
          <rect x="9" y="13.5" width="14" height="6.5" rx="3.25" fill="#13222b" />
          <circle cx="13" cy="16.75" r="1.75" fill="#5eead4" />
          <circle cx="19" cy="16.75" r="1.75" fill="#5eead4" />
          <circle cx="13.6" cy="16.1" r="0.55" fill="#ffffff" />
          <circle cx="19.6" cy="16.1" r="0.55" fill="#ffffff" />
          <ellipse cx="16" cy="22.2" rx="2" ry="1.35" fill="#f472b6" />
          <path
            d="M8.5 21.5h3M8.5 23.4h2.6M20.5 21.5h3M20.9 23.4h2.6"
            stroke="#64748b"
            strokeWidth="1.1"
            strokeLinecap="round"
          />
        </>
      );
    case "raccoon":
      return (
        <>
          <rect width="32" height="32" rx="8" fill="#1e2235" />
          <polygon points="7,14 9,6 15,11" fill="#94a3b8" />
          <polygon points="8.5,12.5 9.6,8 13,11" fill="#334155" />
          <polygon points="25,14 23,6 17,11" fill="#94a3b8" />
          <polygon points="23.5,12.5 22.4,8 19,11" fill="#334155" />
          <rect x="5.5" y="10.5" width="21" height="15.5" rx="7.5" fill="#cbd5e1" />
          <path
            d="M7.5 16.5c0-2.1 2-3.5 4.4-3.5 1.8 0 3.1.8 4.1 1.8 1-1 2.3-1.8 4.1-1.8 2.4 0 4.4 1.4 4.4 3.5 0 2.3-1.9 3.8-4.4 3.8-1.9 0-3.3-.9-4.1-2-.8 1.1-2.2 2-4.1 2-2.5 0-4.4-1.5-4.4-3.8Z"
            fill="#1e293b"
          />
          <circle cx="12.2" cy="16.6" r="1.75" fill="#fbbf24" />
          <circle cx="19.8" cy="16.6" r="1.75" fill="#fbbf24" />
          <circle cx="12.8" cy="16" r="0.55" fill="#ffffff" />
          <circle cx="20.4" cy="16" r="0.55" fill="#ffffff" />
          <ellipse cx="16" cy="22.3" rx="4.2" ry="2.6" fill="#f8fafc" />
          <ellipse cx="16" cy="21.4" rx="1.8" ry="1.2" fill="#0f172a" />
        </>
      );
    case "grok":
      return (
        <>
          <rect width="32" height="32" rx="8" fill="#141224" />
          <ellipse
            cx="16"
            cy="16.5"
            rx="12.5"
            ry="5.2"
            transform="rotate(-24 16 16.5)"
            fill="none"
            stroke="#38bdf8"
            strokeWidth="2"
          />
          <circle cx="16" cy="16" r="8.2" fill="#231f3d" stroke="#818cf8" strokeWidth="1.2" />
          <rect x="10.2" y="12.8" width="11.6" height="6.4" rx="3.2" fill="#090814" />
          <rect x="12.4" y="14.7" width="2.4" height="2.6" rx="1.2" fill="#7dd3fc" />
          <rect x="17.2" y="14.7" width="2.4" height="2.6" rx="1.2" fill="#7dd3fc" />
          <circle cx="24.5" cy="9.5" r="1.8" fill="#e0f2fe" />
        </>
      );
    case "cat":
      return (
        <>
          <rect width="32" height="32" rx="8" fill="#251738" />
          <polygon points="7,15 8,6 15,11" fill="#a78bfa" />
          <polygon points="8.6,13.2 9.2,8.3 13.3,11.2" fill="#f9a8d4" />
          <polygon points="25,15 24,6 17,11" fill="#a78bfa" />
          <polygon points="23.4,13.2 22.8,8.3 18.7,11.2" fill="#f9a8d4" />
          <rect x="6.5" y="10.5" width="19" height="15.5" rx="7" fill="#c4b5fd" />
          <rect x="9" y="14" width="14" height="6.2" rx="3.1" fill="#1e1530" />
          <circle cx="12.8" cy="17.1" r="1.7" fill="#34d399" />
          <circle cx="19.2" cy="17.1" r="1.7" fill="#34d399" />
          <circle cx="13.4" cy="16.5" r="0.55" fill="#ffffff" />
          <circle cx="19.8" cy="16.5" r="0.55" fill="#ffffff" />
          <path
            d="M13.5 22.4c.7.9 1.8.9 2.5 0 .7.9 1.8.9 2.5 0"
            fill="none"
            stroke="#3b0764"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      );
    case "owl":
      return (
        <>
          <rect width="32" height="32" rx="8" fill="#161f36" />
          <polygon points="7,12 9.5,6.5 14,10.5" fill="#b45309" />
          <polygon points="25,12 22.5,6.5 18,10.5" fill="#b45309" />
          <rect x="6.5" y="9.5" width="19" height="17" rx="8.5" fill="#d97706" />
          <circle cx="12.4" cy="16.5" r="4.3" fill="#fef3c7" />
          <circle cx="19.6" cy="16.5" r="4.3" fill="#fef3c7" />
          <circle cx="12.7" cy="16.5" r="2.1" fill="#0f172a" />
          <circle cx="19.3" cy="16.5" r="2.1" fill="#0f172a" />
          <circle cx="13.4" cy="15.7" r="0.7" fill="#ffffff" />
          <circle cx="20" cy="15.7" r="0.7" fill="#ffffff" />
          <polygon points="16,18.5 18.2,21.5 16,23.2 13.8,21.5" fill="#fbbf24" />
        </>
      );
    case "fox":
      return (
        <>
          <rect width="32" height="32" rx="8" fill="#2d1610" />
          <polygon points="6.5,15.5 8.5,5.8 15.2,11.2" fill="#f97316" />
          <polygon points="8.5,5.8 11.4,8.2 7.8,10" fill="#431407" />
          <polygon points="25.5,15.5 23.5,5.8 16.8,11.2" fill="#f97316" />
          <polygon points="23.5,5.8 20.6,8.2 24.2,10" fill="#431407" />
          <path
            d="M6.5 15.5c0-4.5 4.2-6 9.5-6s9.5 1.5 9.5 6c0 6-4.5 10.5-9.5 10.5S6.5 21.5 6.5 15.5Z"
            fill="#fb923c"
          />
          <path
            d="M7 18c2.6-1 5.2.5 9 3.5 3.8-3 6.4-4.5 9-3.5-.8 4.8-4.4 8-9 8s-8.2-3.2-9-8Z"
            fill="#ffedd5"
          />
          <circle cx="12.2" cy="16.2" r="1.7" fill="#1c1917" />
          <circle cx="19.8" cy="16.2" r="1.7" fill="#1c1917" />
          <circle cx="12.8" cy="15.6" r="0.55" fill="#ffffff" />
          <circle cx="20.4" cy="15.6" r="0.55" fill="#ffffff" />
          <ellipse cx="16" cy="21.5" rx="2" ry="1.35" fill="#1c1917" />
        </>
      );
    case "octo":
      return (
        <>
          <rect width="32" height="32" rx="8" fill="#2e1226" />
          <path
            d="M8 16c0-5 3.6-8.5 8-8.5s8 3.5 8 8.5v7.2c0 1.4-1.6 2-2.5 1-.7-.8-1.8-.8-2.4 0-.8 1-2.2 1-3.1 0-.9 1-2.3 1-3.1 0-.6-.8-1.7-.8-2.4 0-.9 1-2.5.4-2.5-1V16Z"
            fill="#ec4899"
          />
          <ellipse cx="12.8" cy="11" rx="2.4" ry="1.1" fill="#f9a8d4" opacity="0.55" />
          <circle cx="12.8" cy="16.5" r="2.4" fill="#fdf2f8" />
          <circle cx="19.2" cy="16.5" r="2.4" fill="#fdf2f8" />
          <circle cx="13.2" cy="16.7" r="1.2" fill="#1f1024" />
          <circle cx="19.6" cy="16.7" r="1.2" fill="#1f1024" />
          <circle cx="13.7" cy="16.1" r="0.45" fill="#ffffff" />
          <circle cx="20.1" cy="16.1" r="0.45" fill="#ffffff" />
        </>
      );
    case "ghost":
      return (
        <>
          <rect width="32" height="32" rx="8" fill="#112238" />
          <path
            d="M8.2 16c0-4.8 3.5-8.5 7.8-8.5s7.8 3.7 7.8 8.5v8.2l-2.6-1.8-2.6 1.8-2.6-1.8-2.6 1.8-2.6-1.8-2.6 1.8V16Z"
            fill="#bae6fd"
          />
          <rect x="10.2" y="13.2" width="11.6" height="5.4" rx="2.7" fill="#0c1929" />
          <rect x="12.2" y="14.7" width="2.2" height="2.4" rx="1.1" fill="#38bdf8" />
          <rect x="17.6" y="14.7" width="2.2" height="2.4" rx="1.1" fill="#38bdf8" />
        </>
      );
    case "bear":
      return (
        <>
          <rect width="32" height="32" rx="8" fill="#291c14" />
          <circle cx="9.2" cy="9.8" r="4" fill="#b45309" />
          <circle cx="9.2" cy="9.8" r="2.1" fill="#fde68a" />
          <circle cx="22.8" cy="9.8" r="4" fill="#b45309" />
          <circle cx="22.8" cy="9.8" r="2.1" fill="#fde68a" />
          <circle cx="16" cy="17.5" r="9.2" fill="#d97706" />
          <ellipse cx="16" cy="20.8" rx="4.8" ry="3.6" fill="#fef3c7" />
          <circle cx="12.2" cy="15.5" r="1.5" fill="#1c1917" />
          <circle cx="19.8" cy="15.5" r="1.5" fill="#1c1917" />
          <circle cx="12.7" cy="15" r="0.5" fill="#ffffff" />
          <circle cx="20.3" cy="15" r="0.5" fill="#ffffff" />
          <ellipse cx="16" cy="19.6" rx="1.9" ry="1.3" fill="#451a03" />
          <path
            d="M14.2 21.8c.9.9 2.7.9 3.6 0"
            fill="none"
            stroke="#451a03"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </>
      );
    case "frog":
      return (
        <>
          <rect width="32" height="32" rx="8" fill="#0d291c" />
          <circle cx="11" cy="11.5" r="4.3" fill="#22c55e" />
          <circle cx="21" cy="11.5" r="4.3" fill="#22c55e" />
          <ellipse cx="16" cy="19" rx="10" ry="7.2" fill="#22c55e" />
          <circle cx="11" cy="11.5" r="2.6" fill="#ffffff" />
          <circle cx="21" cy="11.5" r="2.6" fill="#ffffff" />
          <circle cx="11.4" cy="11.5" r="1.35" fill="#052e16" />
          <circle cx="21.4" cy="11.5" r="1.35" fill="#052e16" />
          <circle cx="11.9" cy="10.9" r="0.45" fill="#ffffff" />
          <circle cx="21.9" cy="10.9" r="0.45" fill="#ffffff" />
          <circle cx="9.6" cy="19.5" r="1.6" fill="#fb7185" opacity="0.6" />
          <circle cx="22.4" cy="19.5" r="1.6" fill="#fb7185" opacity="0.6" />
          <path
            d="M11.8 20.5c1.8 1.9 6.6 1.9 8.4 0"
            fill="none"
            stroke="#052e16"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </>
      );
    case "duck":
      return (
        <>
          <rect width="32" height="32" rx="8" fill="#10263b" />
          <path
            d="M15.5 6.2c.6 1.2 1.8 2 2.8 2.2-1.1.7-2.2.7-3.4.3.2-.9.3-1.7.6-2.5Z"
            fill="#facc15"
          />
          <circle cx="16" cy="17.2" r="9" fill="#facc15" />
          <circle cx="12.2" cy="15.2" r="1.65" fill="#1e293b" />
          <circle cx="19.8" cy="15.2" r="1.65" fill="#1e293b" />
          <circle cx="12.7" cy="14.6" r="0.55" fill="#ffffff" />
          <circle cx="20.3" cy="14.6" r="0.55" fill="#ffffff" />
          <ellipse cx="16" cy="20.4" rx="4.8" ry="2.6" fill="#f97316" />
          <path
            d="M13.2 20.5c1.6.9 4 .9 5.6 0"
            fill="none"
            stroke="#9a3412"
            strokeWidth="1.1"
            strokeLinecap="round"
          />
        </>
      );
    case "alien":
      return (
        <>
          <rect width="32" height="32" rx="8" fill="#0c2624" />
          <path
            d="M11.5 10.5L9.5 6.8M20.5 10.5l2-3.7"
            stroke="#4ade80"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <circle cx="9.2" cy="6.2" r="1.6" fill="#bef264" />
          <circle cx="22.8" cy="6.2" r="1.6" fill="#bef264" />
          <rect x="6.5" y="10" width="19" height="15.5" rx="7.5" fill="#4ade80" />
          <ellipse
            cx="12.2"
            cy="16.8"
            rx="2.6"
            ry="3.2"
            transform="rotate(-12 12.2 16.8)"
            fill="#052e16"
          />
          <ellipse
            cx="19.8"
            cy="16.8"
            rx="2.6"
            ry="3.2"
            transform="rotate(12 19.8 16.8)"
            fill="#052e16"
          />
          <circle cx="12.8" cy="15.7" r="0.8" fill="#a7f3d0" />
          <circle cx="19.2" cy="15.7" r="0.8" fill="#a7f3d0" />
          <path d="M13.8 22.1h4.4" stroke="#052e16" strokeWidth="1.4" strokeLinecap="round" />
        </>
      );
  }
}
/* oxlint-enable shadcn/no-raw-colors */

export function BotAvatarGlyph({
  avatar,
  className,
}: {
  readonly avatar: BotAvatarId;
  readonly className?: string;
}) {
  return (
    <svg aria-hidden viewBox="0 0 32 32" className={cn("size-full shrink-0", className)}>
      <AvatarArtwork avatar={avatar} />
    </svg>
  );
}

export function BotAvatarPicker({
  value,
  disabled,
  onChange,
}: {
  readonly value: BotAvatarId;
  readonly disabled?: boolean;
  readonly onChange: (avatar: BotAvatarId) => void;
}) {
  const gt = useGT();
  return (
    <div
      role="radiogroup"
      aria-label={gt("Bot avatar")}
      className="grid grid-cols-6 gap-2 sm:grid-cols-6"
    >
      {BOT_AVATAR_IDS.map((avatarId) => {
        const selected = avatarId === value;
        const label = BOT_AVATAR_NAMES[avatarId];
        return (
          <SharedTooltipTrigger
            key={avatarId}
            label={label}
            render={
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={label}
                disabled={disabled}
                onClick={() => onChange(avatarId)}
                className={cn(
                  "flex aspect-square cursor-pointer items-center justify-center rounded-xl p-1 transition-all focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
                  selected ? "bg-accent ring-2 ring-inset ring-primary" : "hover:bg-accent/60",
                )}
              />
            }
          >
            <BotAvatarGlyph avatar={avatarId} className="size-9 rounded-lg" />
          </SharedTooltipTrigger>
        );
      })}
    </div>
  );
}
