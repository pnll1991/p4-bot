// @effect-diagnostics-next-line nodeBuiltinImport:off -- Temporary fixture directory for local skill discovery tests.
import * as NodeFSP from "node:fs/promises";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- Local HTTP fixture server for remote skill fetch tests.
import * as NodeHttp from "node:http";
import * as NodeOS from "node:os";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- Join temp paths for local skill tests.
import * as NodePath from "node:path";
import { afterEach, describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import {
  discoverLocalBotSkills,
  fetchRemoteBotSkill,
  parseSkillMarkdown,
  resolveSkillSourceCandidates,
  slugifySkillId,
} from "./BotSkillClient.ts";

describe("BotSkillClient", () => {
  const servers: Array<NodeHttp.Server> = [];
  const tempDirs: Array<string> = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map(
        (server) =>
          new Promise<void>((resolve) => {
            server.close(() => resolve());
          }),
      ),
    );
    await Promise.all(
      tempDirs.splice(0).map((dir) => NodeFSP.rm(dir, { recursive: true, force: true })),
    );
  });

  it("parses SKILL.md YAML frontmatter and falls back to headings when omitted", () => {
    const parsed = parseSkillMarkdown(
      [
        "---",
        "name: Release Checklist",
        "description: Verify changelogs and smoke tests before tagging.",
        "---",
        "",
        "# Release Checklist",
        "1. Run tests",
        "2. Tag release",
      ].join("\n"),
      "fallback",
    );
    expect(parsed).toEqual({
      name: "Release Checklist",
      description: "Verify changelogs and smoke tests before tagging.",
      content: "# Release Checklist\n1. Run tests\n2. Tag release",
    });

    const plain = parseSkillMarkdown(
      "# Inbox Triage\nSummarize urgent emails first.\n- Ignore newsletters",
      "fallback",
    );
    expect(plain.name).toBe("Inbox Triage");
    expect(plain.description).toBe("Summarize urgent emails first.");
    expect(slugifySkillId("PR & Release Guard!")).toBe("pr-release-guard");
  });

  it("resolves GitHub blob URLs, skills.sh URLs, and owner/repo shorthand", () => {
    const blob = resolveSkillSourceCandidates(
      "https://github.com/acme/skills/blob/main/skills/triage/SKILL.md",
    );
    expect(blob.urls).toEqual([
      "https://raw.githubusercontent.com/acme/skills/main/skills/triage/SKILL.md",
    ]);
    expect(blob.fallbackName).toBe("triage");

    const shorthand = resolveSkillSourceCandidates("acme/skills/triage");
    expect(shorthand.canonicalSource).toBe("github:acme/skills/triage");
    expect(shorthand.urls).toContain(
      "https://raw.githubusercontent.com/acme/skills/main/skills/triage/SKILL.md",
    );
    expect(shorthand.urls).toContain(
      "https://raw.githubusercontent.com/acme/skills/main/.agents/skills/triage/SKILL.md",
    );

    const skillsSh = resolveSkillSourceCandidates("https://skills.sh/acme/skills/triage");
    expect(skillsSh.canonicalSource).toBe("skills.sh/acme/skills/triage");
    expect(skillsSh.urls).toContain(
      "https://raw.githubusercontent.com/acme/skills/main/skills/triage/SKILL.md",
    );
  });

  it.effect("fetches remote SKILL.md via shorthand and rejects HTML error pages", () =>
    Effect.gen(function* () {
      const baseUrl = yield* Effect.promise(
        () =>
          new Promise<string>((resolve) => {
            const server = NodeHttp.createServer((req, res) => {
              if (req.url === "/acme/skills/main/skills/deploy/SKILL.md") {
                res.writeHead(200, { "Content-Type": "text/markdown" });
                res.end(
                  "---\nname: Deploy Guard\ndescription: Checks rollouts.\n---\nAlways check healthchecks.",
                );
                return;
              }
              if (req.url === "/html-page") {
                res.writeHead(200, { "Content-Type": "text/html" });
                res.end("<!DOCTYPE html><html><body>Not a skill</body></html>");
                return;
              }
              if (req.url === "/huge-stream") {
                res.writeHead(200, { "Content-Type": "text/markdown" });
                const chunk = Buffer.alloc(64 * 1024, "a");
                for (let i = 0; i < 5; i += 1) {
                  res.write(chunk);
                }
                res.end();
                return;
              }
              res.writeHead(404);
              res.end("Not found");
            });
            servers.push(server);
            server.listen(0, "127.0.0.1", () => {
              const addr = server.address();
              if (addr && typeof addr === "object") resolve(`http://127.0.0.1:${addr.port}`);
            });
          }),
      );

      const skill = yield* fetchRemoteBotSkill("acme/skills/deploy", {
        rawGitHubBaseUrl: baseUrl,
        allowPrivateHosts: true,
      });
      expect(skill).toEqual({
        name: "Deploy Guard",
        description: "Checks rollouts.",
        content: "Always check healthchecks.",
        source: "github:acme/skills/deploy",
      });

      const htmlFail = yield* fetchRemoteBotSkill(`${baseUrl}/html-page`, {
        allowPrivateHosts: true,
      }).pipe(Effect.result);
      expect(htmlFail._tag).toBe("Failure");
      if (htmlFail._tag === "Failure") {
        expect(htmlFail.failure.message).toContain("HTML");
      }

      const oversizeFail = yield* fetchRemoteBotSkill(`${baseUrl}/huge-stream`, {
        allowPrivateHosts: true,
      }).pipe(Effect.result);
      expect(oversizeFail._tag).toBe("Failure");
      if (oversizeFail._tag === "Failure") {
        expect(oversizeFail.failure.message).toContain("too large");
      }

      for (const blockedUrl of [
        `${baseUrl}/acme/skills/main/skills/deploy/SKILL.md`,
        "http://localhost:8080/SKILL.md",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.1/SKILL.md",
        "http://192.168.1.1/SKILL.md",
        "http://[::1]/SKILL.md",
      ]) {
        const ssrfFail = yield* fetchRemoteBotSkill(blockedUrl).pipe(Effect.result);
        expect(ssrfFail._tag).toBe("Failure");
        if (ssrfFail._tag === "Failure") {
          expect(ssrfFail.failure.message).toMatch(/loopback|private|link-local/i);
        }
      }
    }),
  );

  it.effect("discovers SKILL.md files from local agent skill directories", () =>
    Effect.gen(function* () {
      const tempHome = yield* Effect.promise(() =>
        NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-bot-skills-")),
      );
      tempDirs.push(tempHome);

      const agentsSkillDir = NodePath.join(tempHome, ".agents", "skills", "code-review");
      const claudeSkillDir = NodePath.join(tempHome, ".claude", "skills", "pr-summary");
      yield* Effect.promise(async () => {
        await NodeFSP.mkdir(agentsSkillDir, { recursive: true });
        await NodeFSP.mkdir(claudeSkillDir, { recursive: true });
        await NodeFSP.writeFile(
          NodePath.join(agentsSkillDir, "SKILL.md"),
          "---\nname: Code Review\ndescription: Focus on correctness and edge cases.\n---\nReview diffs carefully.",
          "utf8",
        );
        await NodeFSP.writeFile(
          NodePath.join(claudeSkillDir, "SKILL.md"),
          "# PR Summary\nWrite crisp release notes.\nList user-facing changes.",
          "utf8",
        );
      });

      const discovered = yield* discoverLocalBotSkills({ homeDir: tempHome });
      expect(discovered).toEqual([
        {
          id: "code-review",
          name: "Code Review",
          description: "Focus on correctness and edge cases.",
          content: "Review diffs carefully.",
          source: "local:~/.agents/skills/code-review",
          originLabel: "~/.agents/skills",
        },
        {
          id: "pr-summary",
          name: "PR Summary",
          description: "Write crisp release notes.",
          content: "# PR Summary\nWrite crisp release notes.\nList user-facing changes.",
          source: "local:~/.claude/skills/pr-summary",
          originLabel: "~/.claude/skills",
        },
      ]);
    }),
  );
});
