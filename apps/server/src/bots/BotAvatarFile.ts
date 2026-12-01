// @effect-diagnostics nodeBuiltinImport:off
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeUtil from "node:util";
import {
  BOT_AVATAR_IMAGE_MAX_LENGTH,
  BotAvatarValue,
  type BotAvatarImageUrl,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";

const execFileAsync = NodeUtil.promisify(NodeChildProcess.execFile);
const isBotAvatarValue = Schema.is(BotAvatarValue);
const MAX_AVATAR_FILE_BYTES = 20 * 1024 * 1024;

function detectRasterImageMime(
  bytes: Buffer,
): "image/png" | "image/jpeg" | "image/webp" | "image/gif" | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  if (
    bytes.length >= 6 &&
    (bytes.subarray(0, 6).toString("ascii") === "GIF87a" ||
      bytes.subarray(0, 6).toString("ascii") === "GIF89a")
  ) {
    return "image/gif";
  }
  return null;
}

async function resizeAvatarWithTool(imagePath: string): Promise<BotAvatarImageUrl | null> {
  const attempts: ReadonlyArray<{
    readonly cmd: string;
    readonly args: ReadonlyArray<string>;
    readonly mime: "image/webp" | "image/jpeg";
  }> = [
    {
      cmd: "magick",
      args: [
        imagePath,
        "-auto-orient",
        "-thumbnail",
        "160x160^",
        "-gravity",
        "center",
        "-extent",
        "160x160",
        "-quality",
        "82",
        "webp:-",
      ],
      mime: "image/webp",
    },
    {
      cmd: "magick",
      args: [
        imagePath,
        "-auto-orient",
        "-thumbnail",
        "160x160^",
        "-gravity",
        "center",
        "-extent",
        "160x160",
        "-quality",
        "75",
        "jpeg:-",
      ],
      mime: "image/jpeg",
    },
    {
      cmd: "ffmpeg",
      args: [
        "-v",
        "error",
        "-i",
        imagePath,
        "-vf",
        "scale=160:160:force_original_aspect_ratio=increase,crop=160:160",
        "-frames:v",
        "1",
        "-f",
        "image2pipe",
        "-vcodec",
        "libwebp",
        "-q:v",
        "82",
        "-",
      ],
      mime: "image/webp",
    },
    {
      cmd: "ffmpeg",
      args: [
        "-v",
        "error",
        "-i",
        imagePath,
        "-vf",
        "scale=160:160:force_original_aspect_ratio=increase,crop=160:160",
        "-frames:v",
        "1",
        "-f",
        "image2pipe",
        "-vcodec",
        "mjpeg",
        "-q:v",
        "5",
        "-",
      ],
      mime: "image/jpeg",
    },
  ];
  for (const attempt of attempts) {
    try {
      const result = await execFileAsync(attempt.cmd, [...attempt.args], {
        encoding: "buffer",
        maxBuffer: 2 * 1024 * 1024,
        timeout: 10_000,
      });
      const buf = Buffer.isBuffer(result.stdout) ? result.stdout : Buffer.from(result.stdout);
      if (buf.length === 0) continue;
      const dataUrl = `data:${attempt.mime};base64,${buf.toString("base64")}`;
      if (dataUrl.length <= BOT_AVATAR_IMAGE_MAX_LENGTH && isBotAvatarValue(dataUrl)) {
        return dataUrl as BotAvatarImageUrl;
      }
    } catch {
      // Try next converter
    }
  }
  return null;
}

export async function loadAvatarImageFromFile(imagePath: string): Promise<BotAvatarImageUrl> {
  const trimmed = imagePath.trim();
  if (!trimmed) {
    throw new Error("imagePath cannot be empty.");
  }
  const stat = await NodeFSP.stat(trimmed);
  if (!stat.isFile()) {
    throw new Error("imagePath must point to a file.");
  }
  if (stat.size > MAX_AVATAR_FILE_BYTES) {
    throw new Error("Image file is too large (max 20 MB).");
  }
  const bytes = await NodeFSP.readFile(trimmed);
  const mime = detectRasterImageMime(bytes);
  if (mime === null) {
    throw new Error("Unsupported image format. Use a PNG, JPG, WebP, or GIF file.");
  }
  const direct = `data:${mime};base64,${bytes.toString("base64")}`;
  if (direct.length <= BOT_AVATAR_IMAGE_MAX_LENGTH && isBotAvatarValue(direct)) {
    return direct as BotAvatarImageUrl;
  }
  const resized = await resizeAvatarWithTool(trimmed);
  if (resized !== null) {
    return resized;
  }
  throw new Error(
    "Image exceeds avatar size limit and could not be resized automatically. Resize it to 160x160 PNG/WebP/JPG first.",
  );
}
