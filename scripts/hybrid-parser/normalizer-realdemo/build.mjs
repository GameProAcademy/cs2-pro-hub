// Usage: node build.mjs <esbuild-module-dir> → ./normalizer-realdemo.mjs (Node bundle, committed)
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const esbuild = await import(join(process.argv[2], "lib/main.js"));
await esbuild.build({
  entryPoints: [join(here, "cli.ts")],
  outfile: join(here, "normalizer-realdemo.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  alias: { "@": join(repo, "src") },
  logLevel: "error",
  legalComments: "none",
});
console.log("ok");
