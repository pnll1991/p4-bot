// The bot tool adds bytes to upstream's exact agent-context budget, so the number conflicts on every
// sync. Take upstream's file, then write back what the budget test measures on the merged code.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const repo = NodePath.resolve(import.meta.dirname, "..");
const budgetPath = NodePath.join(repo, "apps/server/src/provider/agentContextBudget.json");
const run = () =>
  NodeChildProcess.spawnSync(
    "vp",
    [
      "test",
      "run",
      "apps/server/src/provider/AgentContextBudget.test.ts",
      "-t",
      "committed budget",
    ],
    { cwd: repo, encoding: "utf8" },
  );

const first = run();
if (first.status === 0) {
  console.log("agent context budget already matches");
  process.exit(0);
}
// Vitest prints the received (measured) values on `+` lines of the diff.
const budget = JSON.parse(NodeFS.readFileSync(budgetPath, "utf8"));
const output = `${first.stdout}\n${first.stderr}`;
let changed = 0;
for (const [, key, value] of output.matchAll(/^\+\s+"(\w+Bytes)": (\d+),?$/gm)) {
  if (key in budget && budget[key] !== Number(value)) {
    console.log(`${key}: ${budget[key]} -> ${value}`);
    budget[key] = Number(value);
    changed += 1;
  }
}
if (changed === 0) {
  console.error("The agent context budget test fails for another reason:\n" + output);
  process.exit(1);
}
NodeFS.writeFileSync(budgetPath, `${JSON.stringify(budget, null, 2)}\n`);
if (run().status !== 0) {
  console.error("The agent context budget test still fails after updating the measured values.");
  process.exit(1);
}
console.log("agent context budget updated");
