// Keeps the fork's translations out of upstream's catalogs' history.
//   save  <app>: store this fork's keys (absent upstream) from apps/<app>/src/i18n/translations
//   apply <app>: write the stored translations back after `gt generate` reset them to English
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const [mode, app] = process.argv.slice(2);
const repo = NodePath.resolve(import.meta.dirname, "..");
const dir = NodePath.join(repo, "apps", app, "src/i18n/translations");
const overlayPath = NodePath.join(repo, "fork/i18n", `${app}.json`);
const read = (file) => JSON.parse(NodeFS.readFileSync(file, "utf8"));
const locales = NodeFS.readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "en.json");

if (mode === "save") {
  const upstreamEn = JSON.parse(
    NodeChildProcess.execFileSync(
      "git",
      ["show", `upstream/main:apps/${app}/src/i18n/translations/en.json`],
      {
        cwd: repo,
        encoding: "utf8",
      },
    ),
  );
  const en = read(NodePath.join(dir, "en.json"));
  const forkKeys = Object.keys(en).filter((key) => !(key in upstreamEn));
  const overlay = { en: Object.fromEntries(forkKeys.map((k) => [k, en[k]])) };
  for (const file of locales) {
    const catalog = read(NodePath.join(dir, file));
    overlay[file.replace(/\.json$/, "")] = Object.fromEntries(
      forkKeys.filter((k) => k in catalog).map((k) => [k, catalog[k]]),
    );
  }
  NodeFS.writeFileSync(overlayPath, `${JSON.stringify(overlay, null, 2)}\n`);
  console.log(`${app}: saved ${forkKeys.length} fork keys`);
} else if (mode === "apply") {
  const overlay = read(overlayPath);
  const en = read(NodePath.join(dir, "en.json"));
  // Keys hash the English text: a key that vanished means its English changed and needs translating.
  const stale = Object.keys(overlay.en).filter((k) => !(k in en));
  const fresh = Object.keys(en).filter((k) => en[k] === overlay.en[k]);
  for (const file of locales) {
    const target = NodePath.join(dir, file);
    const catalog = read(target);
    const translated = overlay[file.replace(/\.json$/, "")] ?? {};
    for (const k of fresh) if (k in catalog && k in translated) catalog[k] = translated[k];
    NodeFS.writeFileSync(target, `${JSON.stringify(catalog, null, 2)}\n`);
  }
  console.log(`${app}: applied ${fresh.length} translated keys`);
  if (stale.length > 0) {
    console.log(`${app}: ${stale.length} fork strings changed English and need new translations:`);
    for (const k of stale) console.log(`  ${overlay.en[k]}`);
  }
} else {
  console.error("usage: node fork/i18n-overlay.mjs <save|apply> <web|mobile>");
  process.exit(2);
}
