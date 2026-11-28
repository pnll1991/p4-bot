// Rebuilds apps/web/src/routeTree.gen.ts the way the Vite router plugin does, without a build.
import * as NodeModule from "node:module";
import * as NodePath from "node:path";
const webRoot = process.argv[2];
const req = NodeModule.createRequire(
  NodeModule.createRequire(NodePath.join(webRoot, "package.json")).resolve(
    "@tanstack/router-plugin/package.json",
  ),
);
const gen = await import(req.resolve("@tanstack/router-generator"));
const config = gen.getConfig({ autoCodeSplitting: true }, webRoot);
await new gen.Generator({ config, root: webRoot }).run();
console.log("routeTree regenerated");
