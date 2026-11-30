import {
  BOT_AVATAR_IDS,
  BOT_AVATAR_IMAGE_MAX_LENGTH,
  isBotAvatarImage,
  type BotAvatarId,
  type BotAvatarImageUrl,
  type BotAvatarValue,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { ImagePlusIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";

import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { reportBotFailure } from "./botActions";

const BOT_AVATAR_CANVAS_SIZE = 160;
const BOT_AVATAR_DATA_URL_PATTERN = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

const BOT_AVATAR_NAMES: Record<BotAvatarId, string> = {
  mouse: "Mouse",
  raccoon: "Raccoon",
  grok: "Orbit",
  cat: "Cat",
  owl: "Owl",
  fox: "Fox",
  octo: "Octopus",
  ghost: "Ghost",
  bear: "Bear",
  frog: "Frog",
  duck: "Duck",
  alien: "Alien",
};

/** Deterministic mascot when a bot has no explicit avatar stored yet. */
function resolveBotAvatarId(seed: string): BotAvatarId {
  let hash = 2166136261;
  for (const ch of seed) {
    hash ^= ch.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return BOT_AVATAR_IDS[(hash >>> 0) % BOT_AVATAR_IDS.length] ?? "mouse";
}

export function resolveBotAvatar(
  avatar: BotAvatarValue | null | undefined,
  seed: string,
): BotAvatarValue {
  if (avatar != null) return avatar;
  return resolveBotAvatarId(seed);
}

async function loadImageSource(file: File): Promise<{
  readonly width: number;
  readonly height: number;
  readonly draw: (
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    size: number,
  ) => void;
  readonly cleanup: () => void;
}> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, sx, sy, sw, sh, size) => ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, size, size),
      cleanup: () => bitmap.close(),
    };
  }
  const objectUrl = URL.createObjectURL(file);
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not decode image."));
    img.src = objectUrl;
  });
  return {
    width: image.naturalWidth,
    height: image.naturalHeight,
    draw: (ctx, sx, sy, sw, sh, size) => ctx.drawImage(image, sx, sy, sw, sh, 0, 0, size, size),
    cleanup: () => URL.revokeObjectURL(objectUrl),
  };
}

/** Center-crops and compresses an uploaded image file to a compact square data URL. */
export async function processBotAvatarFile(file: File): Promise<BotAvatarImageUrl> {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") {
    throw new Error("Choose a PNG, JPG, WebP, or GIF image.");
  }
  const source = await loadImageSource(file);
  try {
    if (source.width <= 0 || source.height <= 0) {
      throw new Error("Image has no visible pixels.");
    }
    const canvas = document.createElement("canvas");
    canvas.width = BOT_AVATAR_CANVAS_SIZE;
    canvas.height = BOT_AVATAR_CANVAS_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas is unavailable.");
    }
    const side = Math.min(source.width, source.height);
    const sx = (source.width - side) / 2;
    const sy = (source.height - side) / 2;
    source.draw(ctx, sx, sy, side, side, BOT_AVATAR_CANVAS_SIZE);

    const attempts: ReadonlyArray<readonly [string, number | undefined]> = [
      ["image/webp", 0.85],
      ["image/webp", 0.7],
      ["image/jpeg", 0.82],
      ["image/jpeg", 0.65],
      ["image/png", undefined],
    ];
    for (const [mimeType, quality] of attempts) {
      const encoded = canvas.toDataURL(mimeType, quality);
      if (
        encoded.length <= BOT_AVATAR_IMAGE_MAX_LENGTH &&
        BOT_AVATAR_DATA_URL_PATTERN.test(encoded)
      ) {
        return encoded as BotAvatarImageUrl;
      }
    }
    throw new Error("Image is too large even after compression.");
  } finally {
    source.cleanup();
  }
}

/* oxlint-disable shadcn/no-raw-colors -- fixed mascot SVG illustration palette */
function AvatarArtwork({ avatar }: { readonly avatar: BotAvatarId }) {
  switch (avatar) {
    case "mouse":
      return (
        <>
          <rect width="32" height="32" fill="#132933" />
          <circle cx="8.5" cy="9.5" r="5" fill="#94a3b8" />
          <circle cx="8.5" cy="9.5" r="2.6" fill="#e598b3" />
          <circle cx="23.5" cy="9.5" r="5" fill="#94a3b8" />
          <circle cx="23.5" cy="9.5" r="2.6" fill="#e598b3" />
          <rect x="6.5" y="10" width="19" height="16" rx="7.5" fill="#d8e3ea" />
          <rect x="9" y="13.5" width="14" height="6.5" rx="3.25" fill="#122029" />
          <circle cx="13" cy="16.75" r="1.75" fill="#5eead4" />
          <circle cx="19" cy="16.75" r="1.75" fill="#5eead4" />
          <ellipse cx="16" cy="22.3" rx="2.1" ry="1.35" fill="#e580a7" />
        </>
      );
    case "raccoon":
      return (
        <>
          <rect width="32" height="32" fill="#1e2234" />
          <polygon points="7,14 9,6 15,11" fill="#94a3b8" />
          <polygon points="8.6,12.5 9.7,8.2 13,11" fill="#334155" />
          <polygon points="25,14 23,6 17,11" fill="#94a3b8" />
          <polygon points="23.4,12.5 22.3,8.2 19,11" fill="#334155" />
          <rect x="5.5" y="10.5" width="21" height="15.5" rx="7.5" fill="#cbd5e1" />
          <path
            d="M7.5 16.5c0-2.1 2-3.5 4.4-3.5 1.8 0 3.1.8 4.1 1.8 1-1 2.3-1.8 4.1-1.8 2.4 0 4.4 1.4 4.4 3.5 0 2.3-1.9 3.8-4.4 3.8-1.9 0-3.3-.9-4.1-2-.8 1.1-2.2 2-4.1 2-2.5 0-4.4-1.5-4.4-3.8Z"
            fill="#1b2434"
          />
          <circle cx="12.2" cy="16.6" r="1.75" fill="#f5be4f" />
          <circle cx="19.8" cy="16.6" r="1.75" fill="#f5be4f" />
          <ellipse cx="16" cy="22.4" rx="4.2" ry="2.6" fill="#eef2f6" />
          <ellipse cx="16" cy="21.5" rx="1.8" ry="1.2" fill="#0f172a" />
        </>
      );
    case "grok":
      return (
        <>
          <rect width="32" height="32" fill="#17162a" />
          <path
            d="M3.6 16.5A12.4 5 0 0 1 28.4 16.5"
            transform="rotate(-24 16 16.5)"
            fill="none"
            stroke="#5cc8f5"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <circle cx="16" cy="16" r="8.8" fill="#3e396e" stroke="#a5b4fc" strokeWidth="1.2" />
          <rect x="9.8" y="12.6" width="12.4" height="6.6" rx="3.3" fill="#100e20" />
          <rect x="12.2" y="14.6" width="2.5" height="2.7" rx="1.2" fill="#7dd3fc" />
          <rect x="17.3" y="14.6" width="2.5" height="2.7" rx="1.2" fill="#7dd3fc" />
          <path
            d="M28.4 16.5A12.4 5 0 0 1 3.6 16.5"
            transform="rotate(-24 16 16.5)"
            fill="none"
            stroke="#7dd3fc"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <circle cx="24.6" cy="8.8" r="1.9" fill="#e0f2fe" />
        </>
      );
    case "cat":
      return (
        <>
          <rect width="32" height="32" fill="#231a34" />
          <polygon points="7,15 8.2,6.2 15,11" fill="#a794e8" />
          <polygon points="8.7,13.2 9.4,8.5 13.3,11.2" fill="#e8a2c8" />
          <polygon points="25,15 23.8,6.2 17,11" fill="#a794e8" />
          <polygon points="23.3,13.2 22.6,8.5 18.7,11.2" fill="#e8a2c8" />
          <rect x="6.5" y="10.5" width="19" height="15.5" rx="7" fill="#bfb2ed" />
          <rect x="9" y="14" width="14" height="6.2" rx="3.1" fill="#1c152c" />
          <circle cx="12.8" cy="17.1" r="1.75" fill="#4fd1a5" />
          <circle cx="19.2" cy="17.1" r="1.75" fill="#4fd1a5" />
          <ellipse cx="16" cy="22.3" rx="1.6" ry="1.1" fill="#4c1d95" />
        </>
      );
    case "owl":
      return (
        <>
          <rect width="32" height="32" fill="#182034" />
          <polygon points="7,12 9.5,6.5 14,10.5" fill="#9c6228" />
          <polygon points="25,12 22.5,6.5 18,10.5" fill="#9c6228" />
          <rect x="6.5" y="9.5" width="19" height="17" rx="8.5" fill="#c47e38" />
          <circle cx="12.4" cy="16.5" r="4.3" fill="#f3e6c8" />
          <circle cx="19.6" cy="16.5" r="4.3" fill="#f3e6c8" />
          <circle cx="12.7" cy="16.5" r="2.1" fill="#131c2e" />
          <circle cx="19.3" cy="16.5" r="2.1" fill="#131c2e" />
          <polygon points="16,18.7 18.3,21.6 16,23.3 13.7,21.6" fill="#e5b14a" />
        </>
      );
    case "fox":
      return (
        <>
          <rect width="32" height="32" fill="#291a14" />
          <polygon points="6.5,15.5 8.5,6 15.2,11.2" fill="#d97538" />
          <polygon points="8.5,6 11.4,8.3 7.8,10.2" fill="#3b1d12" />
          <polygon points="25.5,15.5 23.5,6 16.8,11.2" fill="#d97538" />
          <polygon points="23.5,6 20.6,8.3 24.2,10.2" fill="#3b1d12" />
          <path
            d="M6.5 15.5c0-4.5 4.2-6 9.5-6s9.5 1.5 9.5 6c0 6-4.5 10.5-9.5 10.5S6.5 21.5 6.5 15.5Z"
            fill="#e38a52"
          />
          <path
            d="M7 18c2.6-1 5.2.5 9 3.5 3.8-3 6.4-4.5 9-3.5-.8 4.8-4.4 8-9 8s-8.2-3.2-9-8Z"
            fill="#f5e6d8"
          />
          <circle cx="12.2" cy="16.2" r="1.8" fill="#1c1917" />
          <circle cx="19.8" cy="16.2" r="1.8" fill="#1c1917" />
          <ellipse cx="16" cy="21.6" rx="2" ry="1.35" fill="#1c1917" />
        </>
      );
    case "octo":
      return (
        <>
          <rect width="32" height="32" fill="#2a1626" />
          <path
            d="M7.5 16c0-5 3.8-8.5 8.5-8.5s8.5 3.5 8.5 8.5v6.8c0 1.4-1.8 2.2-3.2 1.2-1-.7-2.2-.7-3.1 0-1.2.9-3.2.9-4.4 0-.9-.7-2.1-.7-3.1 0-1.4 1-3.2.2-3.2-1.2V16Z"
            fill="#de6b9e"
          />
          <rect x="9.5" y="13.4" width="13" height="6" rx="3" fill="#241020" />
          <circle cx="13" cy="16.4" r="1.75" fill="#f9c2da" />
          <circle cx="19" cy="16.4" r="1.75" fill="#f9c2da" />
        </>
      );
    case "ghost":
      return (
        <>
          <rect width="32" height="32" fill="#142336" />
          <path
            d="M8 16c0-4.9 3.6-8.5 8-8.5s8 3.6 8 8.5v7.4c0 1.1-1.4 1.7-2.4 1-1-.7-2.3-.7-3.2 0-1.3.9-3.5.9-4.8 0-.9-.7-2.2-.7-3.2 0-1 .7-2.4.1-2.4-1V16Z"
            fill="#bdddf0"
          />
          <rect x="10" y="13.2" width="12" height="5.6" rx="2.8" fill="#0d1a2a" />
          <rect x="12.2" y="14.7" width="2.3" height="2.6" rx="1.1" fill="#5cc8f5" />
          <rect x="17.5" y="14.7" width="2.3" height="2.6" rx="1.1" fill="#5cc8f5" />
        </>
      );
    case "bear":
      return (
        <>
          <rect width="32" height="32" fill="#261c16" />
          <circle cx="9.2" cy="9.8" r="4" fill="#9c6638" />
          <circle cx="9.2" cy="9.8" r="2.1" fill="#e6cfa8" />
          <circle cx="22.8" cy="9.8" r="4" fill="#9c6638" />
          <circle cx="22.8" cy="9.8" r="2.1" fill="#e6cfa8" />
          <circle cx="16" cy="17.5" r="9.2" fill="#ba7d48" />
          <ellipse cx="16" cy="20.8" rx="4.8" ry="3.6" fill="#efe0c6" />
          <circle cx="12.2" cy="15.5" r="1.65" fill="#1c1917" />
          <circle cx="19.8" cy="15.5" r="1.65" fill="#1c1917" />
          <ellipse cx="16" cy="19.8" rx="2" ry="1.35" fill="#3b2010" />
        </>
      );
    case "frog":
      return (
        <>
          <rect width="32" height="32" fill="#12261e" />
          <circle cx="11" cy="11.5" r="4.3" fill="#4ead73" />
          <circle cx="21" cy="11.5" r="4.3" fill="#4ead73" />
          <ellipse cx="16" cy="19" rx="10" ry="7.2" fill="#4ead73" />
          <circle cx="11" cy="11.5" r="2.6" fill="#edf7f0" />
          <circle cx="21" cy="11.5" r="2.6" fill="#edf7f0" />
          <circle cx="11.4" cy="11.5" r="1.45" fill="#0d2619" />
          <circle cx="21.4" cy="11.5" r="1.45" fill="#0d2619" />
          <path
            d="M11.8 20.4c1.8 1.8 6.6 1.8 8.4 0"
            fill="none"
            stroke="#0d2619"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </>
      );
    case "duck":
      return (
        <>
          <rect width="32" height="32" fill="#142538" />
          <circle cx="16" cy="16.8" r="9" fill="#e2c25b" />
          <rect x="9.2" y="11.8" width="13.6" height="5.4" rx="2.7" fill="#172030" />
          <circle cx="12.6" cy="14.5" r="1.55" fill="#fde68a" />
          <circle cx="19.4" cy="14.5" r="1.55" fill="#fde68a" />
          <ellipse cx="16" cy="20.6" rx="4.9" ry="2.6" fill="#de8243" />
        </>
      );
    case "alien":
      return (
        <>
          <rect width="32" height="32" fill="#112624" />
          <path
            d="M11.5 10.5L9.5 6.8M20.5 10.5l2-3.7"
            stroke="#62c48c"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          <circle cx="9.2" cy="6.2" r="1.7" fill="#a7e08c" />
          <circle cx="22.8" cy="6.2" r="1.7" fill="#a7e08c" />
          <rect x="6.5" y="10" width="19" height="15.5" rx="7.5" fill="#62c48c" />
          <ellipse
            cx="12.2"
            cy="16.8"
            rx="2.6"
            ry="3.1"
            transform="rotate(-12 12.2 16.8)"
            fill="#0d261c"
          />
          <ellipse
            cx="19.8"
            cy="16.8"
            rx="2.6"
            ry="3.1"
            transform="rotate(12 19.8 16.8)"
            fill="#0d261c"
          />
          <path d="M13.8 22.1h4.4" stroke="#0d261c" strokeWidth="1.6" strokeLinecap="round" />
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
  fallbackSeed,
  disabled,
  onChange,
}: {
  readonly value: BotAvatarValue;
  readonly fallbackSeed?: string | undefined;
  readonly disabled?: boolean;
  readonly onChange: (avatar: BotAvatarValue) => void;
}) {
  const gt = useGT();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [processing, setProcessing] = useState(false);
  const customImage = isBotAvatarImage(value) ? value : null;

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setProcessing(true);
    try {
      const dataUrl = await processBotAvatarFile(file);
      onChange(dataUrl);
    } catch (error) {
      reportBotFailure(
        gt("Could not load image"),
        error instanceof Error ? error.message : gt("Choose a PNG, JPG, WebP, or GIF image."),
      );
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="@container space-y-2.5">
      <div
        role="radiogroup"
        aria-label={gt("Bot avatar")}
        className="-mx-1 grid w-fit grid-cols-6 gap-1.5 @[32rem]:grid-cols-12"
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
                  disabled={disabled || processing}
                  onClick={() => onChange(avatarId)}
                  className={cn(
                    "flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg p-1 transition-[background-color,opacity,box-shadow] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50",
                    selected
                      ? "bg-accent ring-2 ring-inset ring-foreground/55 dark:ring-foreground/65"
                      : "hover:bg-accent/60 dark:opacity-75 dark:hover:opacity-100",
                  )}
                />
              }
            >
              <span className="inline-flex size-7 overflow-hidden rounded-sm ring-1 ring-inset ring-foreground/10">
                <BotAvatarGlyph avatar={avatarId} />
              </span>
            </SharedTooltipTrigger>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          disabled={disabled || processing}
          onChange={(event) => void handleFileChange(event)}
        />
        {customImage ? (
          <span className="inline-flex size-8 shrink-0 overflow-hidden rounded-md ring-2 ring-foreground/55">
            <img src={customImage} alt={gt("Custom image")} className="size-full object-cover" />
          </span>
        ) : null}
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={disabled || processing}
          onClick={() => fileInputRef.current?.click()}
        >
          <ImagePlusIcon />
          {customImage ? <T>Change image</T> : <T>Upload image</T>}
        </Button>
        {customImage ? (
          <Button
            type="button"
            size="xs"
            variant="ghost-muted"
            disabled={disabled || processing}
            onClick={() => onChange(resolveBotAvatarId(fallbackSeed ?? "bot"))}
          >
            <XIcon />
            <T>Remove image</T>
          </Button>
        ) : null}
      </div>
    </div>
  );
}
