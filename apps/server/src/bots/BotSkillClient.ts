// @effect-diagnostics-next-line nodeBuiltinImport:off -- Local SKILL.md discovery across user skill directories.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- Join local skill directory paths safely.
import * as NodePath from "node:path";
import {
  BOT_SKILL_CONTENT_MAX_LENGTH,
  BOT_SKILL_DESCRIPTION_MAX_LENGTH,
  BOT_SKILL_NAME_MAX_LENGTH,
  type BotFetchSkillSourceResult,
  type BotLocalSkill,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { parse as parseYamlDocument } from "yaml";

import {
  assertPublicUrlSync,
  fetchWithSsrfGuard,
  readResponseTextBounded,
} from "./BotNetworkGuard.ts";

const FETCH_TIMEOUT_MS = 15_000;
const MAX_DOWNLOAD_BYTES = 200_000;
const MAX_LOCAL_SKILLS = 60;
const FRONTMATTER_PATTERN = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const GITHUB_SHORTHAND_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_./-]+)?$/;

export class BotSkillClientError extends Schema.TaggedError<BotSkillClientError>()(
  "BotSkillClientError",
  {
    message: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {}

const isBotSkillClientError = Schema.is(BotSkillClientError);

export function slugifySkillId(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return slug || "skill";
}

function clampString(value: string, maxLength: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return trimmed.slice(0, maxLength).trimEnd();
}

function extractFirstHeading(markdown: string): string {
  for (const line of markdown.split(/\r?\n/)) {
    const match = /^#\s+(.+)$/.exec(line.trim());
    if (match?.[1]) return match[1].trim();
  }
  return "";
}

function extractFirstParagraph(markdown: string): string {
  for (const line of markdown.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("#") || trimmed.startsWith("```") || trimmed.startsWith("---")) continue;
    return trimmed.replace(/^[-*]\s+/, "");
  }
  return "";
}

export function parseSkillMarkdown(
  raw: string,
  fallbackName: string,
): {
  readonly name: string;
  readonly description: string;
  readonly content: string;
} {
  let frontmatterName = "";
  let frontmatterDescription = "";
  let body = raw.trim();

  const match = FRONTMATTER_PATTERN.exec(raw);
  if (match) {
    const frontmatter = match[1] ?? "";
    body = raw.slice(match[0].length).trim();
    try {
      const parsed = parseYamlDocument(frontmatter) as Record<string, unknown> | null;
      if (parsed && typeof parsed === "object") {
        if (typeof parsed.name === "string") frontmatterName = parsed.name.trim();
        if (typeof parsed.description === "string") {
          frontmatterDescription = parsed.description.trim();
        }
      }
    } catch {
      // Ignore malformed YAML frontmatter and fall back to body extraction.
    }
  }

  const content = clampString(body || raw.trim(), BOT_SKILL_CONTENT_MAX_LENGTH);
  if (!content) {
    throw new BotSkillClientError({ message: "Skill file is empty." });
  }

  const name = clampString(
    frontmatterName || extractFirstHeading(content) || fallbackName || "Custom skill",
    BOT_SKILL_NAME_MAX_LENGTH,
  );
  const description = clampString(
    frontmatterDescription || extractFirstParagraph(content),
    BOT_SKILL_DESCRIPTION_MAX_LENGTH,
  );

  return { name, description, content };
}

function githubRawCandidates(
  owner: string,
  repo: string,
  subpath: string,
  rawBaseUrl: string,
  explicitBranch?: string,
): ReadonlyArray<string> {
  const base = rawBaseUrl.replace(/\/+$/, "");
  const cleanSubpath = subpath.replace(/^\/+|\/+$/g, "");
  const branches = explicitBranch ? [explicitBranch] : ["main", "master"];
  const paths: Array<string> = [];

  if (!cleanSubpath) {
    paths.push("SKILL.md", `skills/${repo}/SKILL.md`, `.agents/skills/${repo}/SKILL.md`);
  } else if (/\.md$/i.test(cleanSubpath)) {
    paths.push(cleanSubpath);
  } else {
    paths.push(
      `${cleanSubpath}/SKILL.md`,
      `skills/${cleanSubpath}/SKILL.md`,
      `.agents/skills/${cleanSubpath}/SKILL.md`,
      `.claude/skills/${cleanSubpath}/SKILL.md`,
    );
  }

  const urls: Array<string> = [];
  for (const branch of branches) {
    for (const candidatePath of paths) {
      urls.push(`${base}/${owner}/${repo}/${branch}/${candidatePath}`);
    }
  }
  return urls;
}

export function resolveSkillSourceCandidates(
  rawSource: string,
  options?: {
    readonly rawGitHubBaseUrl?: string;
    readonly allowPrivateHosts?: boolean;
  },
): {
  readonly canonicalSource: string;
  readonly fallbackName: string;
  readonly urls: ReadonlyArray<string>;
} {
  const trimmed = rawSource.trim();
  if (!trimmed) {
    throw new BotSkillClientError({
      message: "Enter a GitHub repository, skills.sh link, or SKILL.md URL.",
    });
  }
  const rawBase = options?.rawGitHubBaseUrl ?? "https://raw.githubusercontent.com";
  let parsedRawBase: URL;
  try {
    parsedRawBase = new URL(rawBase);
  } catch {
    throw new BotSkillClientError({ message: "Invalid raw GitHub base URL." });
  }
  assertPublicUrlSync(
    parsedRawBase,
    "Skill URL",
    (message) => new BotSkillClientError({ message }),
    options?.allowPrivateHosts === true,
  );

  // Shorthand like `vercel-labs/agent-skills/react-best-practices` or `owner/repo`
  if (!/^https?:\/\//i.test(trimmed) && GITHUB_SHORTHAND_PATTERN.test(trimmed)) {
    const parts = trimmed.split("/").filter(Boolean);
    const owner = parts[0]!;
    const repo = parts[1]!;
    const subpath = parts.slice(2).join("/");
    const fallbackName = parts.at(-1) ?? repo;
    return {
      canonicalSource: `github:${trimmed}`,
      fallbackName: fallbackName.replace(/\.md$/i, ""),
      urls: githubRawCandidates(owner, repo, subpath, rawBase),
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BotSkillClientError({
      message: "Enter a valid https:// URL or GitHub shorthand like owner/repo/skill-name.",
    });
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new BotSkillClientError({ message: "Skill URL must use http:// or https://." });
  }
  assertPublicUrlSync(
    parsed,
    "Skill URL",
    (message) => new BotSkillClientError({ message }),
    options?.allowPrivateHosts === true,
  );

  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname.split("/").filter(Boolean);

  if (host === "skills.sh" && segments.length >= 2) {
    const owner = segments[0]!;
    const repo = segments[1]!;
    const subpath = segments.slice(2).join("/");
    const fallbackName = segments.at(-1) ?? repo;
    return {
      canonicalSource: `skills.sh/${segments.join("/")}`,
      fallbackName,
      urls: githubRawCandidates(owner, repo, subpath, rawBase),
    };
  }

  if ((host === "github.com" || host === "www.github.com") && segments.length >= 2) {
    const owner = segments[0]!;
    const repo = segments[1]!.replace(/\.git$/i, "");
    if ((segments[2] === "blob" || segments[2] === "tree") && segments.length >= 4) {
      const branch = segments[3]!;
      const subpath = segments.slice(4).join("/");
      const fallbackName =
        (segments.at(-1)?.toLowerCase() === "skill.md" ? segments.at(-2) : segments.at(-1)) ?? repo;
      return {
        canonicalSource: parsed.toString(),
        fallbackName: fallbackName.replace(/\.md$/i, ""),
        urls: githubRawCandidates(owner, repo, subpath, rawBase, branch),
      };
    }
    const subpath = segments.slice(2).join("/");
    const fallbackName = segments.at(-1) ?? repo;
    return {
      canonicalSource: parsed.toString(),
      fallbackName: fallbackName.replace(/\.md$/i, ""),
      urls: githubRawCandidates(owner, repo, subpath, rawBase),
    };
  }

  const lastSegment = segments.at(-1) ?? "skill";
  const fallbackName =
    lastSegment.toLowerCase() === "skill.md"
      ? (segments.at(-2) ?? "skill")
      : lastSegment.replace(/\.md$/i, "");
  return {
    canonicalSource: parsed.toString(),
    fallbackName,
    urls: [parsed.toString()],
  };
}

function looksLikeHtmlDocument(contentType: string, text: string): boolean {
  if (contentType.includes("text/html")) return true;
  const head = text.trimStart().slice(0, 200).toLowerCase();
  return head.startsWith("<!doctype html") || head.startsWith("<html");
}

async function fetchSkillFromSource(
  rawSource: string,
  options?: {
    readonly rawGitHubBaseUrl?: string;
    readonly allowPrivateHosts?: boolean;
  },
): Promise<BotFetchSkillSourceResult> {
  const resolved = resolveSkillSourceCandidates(rawSource, options);
  let lastError = "Could not find a SKILL.md at that source.";

  for (const url of resolved.urls) {
    let res: Response;
    try {
      res = await fetchWithSsrfGuard({
        url,
        init: {
          method: "GET",
          headers: {
            Accept: "text/markdown, text/plain;q=0.9, */*;q=0.1",
            "User-Agent": "T3-Code-Bot/1.0",
          },
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        },
        label: "Skill URL",
        createError: (message) => new BotSkillClientError({ message }),
        allowPrivateHosts: options?.allowPrivateHosts === true,
      });
    } catch (cause) {
      if (isBotSkillClientError(cause)) {
        throw cause;
      }
      const detail = cause instanceof Error ? cause.message : String(cause);
      lastError = `Could not reach ${url}: ${detail}`;
      continue;
    }

    if (res.status === 404) {
      await res.body?.cancel().catch(() => {});
      lastError = "No SKILL.md was found at that repository or URL.";
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      lastError = `Source returned HTTP ${res.status}.`;
      continue;
    }

    const text = await readResponseTextBounded(
      res,
      MAX_DOWNLOAD_BYTES,
      () =>
        new BotSkillClientError({
          message: "Skill file is too large (maximum 200 KB).",
        }),
    );
    const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
    if (looksLikeHtmlDocument(contentType, text)) {
      lastError = "URL returned an HTML page instead of a Markdown SKILL.md file.";
      continue;
    }

    const parsed = parseSkillMarkdown(text, resolved.fallbackName);
    return {
      name: parsed.name,
      description: parsed.description,
      content: parsed.content,
      source: resolved.canonicalSource,
    };
  }

  throw new BotSkillClientError({ message: lastError });
}

export const fetchRemoteBotSkill = (
  rawSource: string,
  options?: {
    readonly rawGitHubBaseUrl?: string;
    readonly allowPrivateHosts?: boolean;
  },
): Effect.Effect<BotFetchSkillSourceResult, BotSkillClientError> =>
  Effect.tryPromise({
    try: () => fetchSkillFromSource(rawSource, options),
    catch: (cause) =>
      isBotSkillClientError(cause)
        ? cause
        : new BotSkillClientError({
            message: cause instanceof Error ? cause.message : "Could not fetch skill.",
            cause,
          }),
  });

async function scanLocalSkillRoots(options?: {
  readonly homeDir?: string;
  readonly extraRoots?: ReadonlyArray<{ readonly dir: string; readonly label: string }>;
}): Promise<ReadonlyArray<BotLocalSkill>> {
  const home = options?.homeDir ?? NodeOS.homedir();
  const roots: Array<{ readonly dir: string; readonly label: string }> = [
    ...(options?.extraRoots ?? []),
    { dir: NodePath.join(home, ".agents", "skills"), label: "~/.agents/skills" },
    { dir: NodePath.join(home, ".claude", "skills"), label: "~/.claude/skills" },
    { dir: NodePath.join(home, ".codex", "skills"), label: "~/.codex/skills" },
    { dir: NodePath.join(home, ".cursor", "skills"), label: "~/.cursor/skills" },
    {
      dir: NodePath.join(home, ".gemini", "antigravity", "skills"),
      label: "~/.gemini/antigravity/skills",
    },
  ];

  const found = new Map<string, BotLocalSkill>();

  for (const root of roots) {
    if (found.size >= MAX_LOCAL_SKILLS) break;
    let entries;
    try {
      entries = await NodeFSP.readdir(root.dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (found.size >= MAX_LOCAL_SKILLS) break;
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const skillFile = NodePath.join(root.dir, entry.name, "SKILL.md");
      let raw: string;
      try {
        const stat = await NodeFSP.stat(skillFile);
        if (!stat.isFile() || stat.size > MAX_DOWNLOAD_BYTES) continue;
        raw = await NodeFSP.readFile(skillFile, "utf8");
      } catch {
        continue;
      }

      try {
        const parsed = parseSkillMarkdown(raw, entry.name);
        const id = slugifySkillId(parsed.name || entry.name);
        if (found.has(id)) continue;
        found.set(id, {
          id,
          name: parsed.name,
          description: parsed.description,
          content: parsed.content,
          source: `local:${root.label}/${entry.name}`,
          originLabel: root.label,
        });
      } catch {
        continue;
      }
    }
  }

  return [...found.values()].toSorted((a, b) => a.name.localeCompare(b.name));
}

export const discoverLocalBotSkills = (options?: {
  readonly homeDir?: string;
  readonly extraRoots?: ReadonlyArray<{ readonly dir: string; readonly label: string }>;
}): Effect.Effect<ReadonlyArray<BotLocalSkill>, BotSkillClientError> =>
  Effect.tryPromise({
    try: () => scanLocalSkillRoots(options),
    catch: (cause) =>
      isBotSkillClientError(cause)
        ? cause
        : new BotSkillClientError({
            message: cause instanceof Error ? cause.message : "Could not scan local skills.",
            cause,
          }),
  });
