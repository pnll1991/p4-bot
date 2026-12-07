// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it } from "@effect/vitest";

import { loadAvatarImageFromFile, resolveAndValidateAvatarFilePath } from "./BotAvatarFile.ts";

const ONE_PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

describe("BotAvatarFile path hardening", () => {
  const tempDirs: Array<string> = [];

  afterEach(async () => {
    await Promise.all(
      tempDirs.splice(0).map((dir) => NodeFSP.rm(dir, { recursive: true, force: true })),
    );
  });

  it("allows valid user image files while blocking sensitive, hidden, and symlink-traversal paths", async () => {
    const fakeHome = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-avatar-home-"));
    const fakeTmp = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-avatar-tmp-"));
    const outsideDir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-avatar-outside-"));
    tempDirs.push(fakeHome, fakeTmp, outsideDir);

    const picturesDir = NodePath.join(fakeHome, "Pictures");
    const scratchDir = NodePath.join(fakeHome, ".t3-bots", "scratch");
    const sshDir = NodePath.join(fakeHome, ".ssh");
    const userdataDir = NodePath.join(fakeHome, ".t3", "userdata");
    await NodeFSP.mkdir(picturesDir, { recursive: true });
    await NodeFSP.mkdir(scratchDir, { recursive: true });
    await NodeFSP.mkdir(sshDir, { recursive: true });
    await NodeFSP.mkdir(userdataDir, { recursive: true });

    const goodPicture = NodePath.join(picturesDir, "bot.png");
    const goodScratch = NodePath.join(scratchDir, "generated.png");
    const goodTemp = NodePath.join(fakeTmp, "upload.png");
    const sshSecret = NodePath.join(sshDir, "id_rsa.png");
    const dotEnvSecret = NodePath.join(picturesDir, ".env.png");
    const userdataSecret = NodePath.join(userdataDir, "avatar.png");
    const outsideSecret = NodePath.join(outsideDir, "outside.png");
    const symlinkToSsh = NodePath.join(picturesDir, "linked-ssh.png");
    const symlinkToOutside = NodePath.join(picturesDir, "linked-outside.png");

    await Promise.all([
      NodeFSP.writeFile(goodPicture, ONE_PIXEL_PNG),
      NodeFSP.writeFile(goodScratch, ONE_PIXEL_PNG),
      NodeFSP.writeFile(goodTemp, ONE_PIXEL_PNG),
      NodeFSP.writeFile(sshSecret, ONE_PIXEL_PNG),
      NodeFSP.writeFile(dotEnvSecret, ONE_PIXEL_PNG),
      NodeFSP.writeFile(userdataSecret, ONE_PIXEL_PNG),
      NodeFSP.writeFile(outsideSecret, ONE_PIXEL_PNG),
    ]);
    await NodeFSP.symlink(sshSecret, symlinkToSsh);
    await NodeFSP.symlink(outsideSecret, symlinkToOutside);

    const opts = { homeDir: fakeHome, tempDir: fakeTmp };

    const loadedPicture = await loadAvatarImageFromFile("~/Pictures/bot.png", opts);
    expect(loadedPicture.startsWith("data:image/png;base64,")).toBe(true);

    const loadedScratch = await loadAvatarImageFromFile(goodScratch, opts);
    expect(loadedScratch.startsWith("data:image/png;base64,")).toBe(true);

    const loadedTemp = await loadAvatarImageFromFile(goodTemp, opts);
    expect(loadedTemp.startsWith("data:image/png;base64,")).toBe(true);

    await expect(resolveAndValidateAvatarFilePath("~/.ssh/id_rsa.png", opts)).rejects.toThrow(
      /sensitive or hidden/i,
    );
    await expect(resolveAndValidateAvatarFilePath(dotEnvSecret, opts)).rejects.toThrow(
      /sensitive or hidden/i,
    );
    await expect(resolveAndValidateAvatarFilePath(userdataSecret, opts)).rejects.toThrow(
      /sensitive or hidden/i,
    );
    await expect(resolveAndValidateAvatarFilePath(symlinkToSsh, opts)).rejects.toThrow(
      /sensitive or hidden/i,
    );
    await expect(resolveAndValidateAvatarFilePath(symlinkToOutside, opts)).rejects.toThrow(
      /outside allowed/i,
    );
    await expect(resolveAndValidateAvatarFilePath("/etc/passwd", opts)).rejects.toThrow(
      /extension/i,
    );
  });
});
