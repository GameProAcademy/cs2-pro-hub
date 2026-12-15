// Usage: node build-physical.mjs <esbuild-module-dir>
// Bundles physical.ts and the two product Workers as standalone files in ./physical/ (committed as
// evidence inputs, regenerated from source; never imported by the app).
import { mkdirSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const esbuild = await import(join(process.argv[2], "lib/main.js"));
const out = join(here, "physical");
mkdirSync(out, { recursive: true });
const common = {
  bundle: true,
  format: "esm",
  target: "chrome120",
  alias: { "@": join(repo, "src") },
  logLevel: "error",
  legalComments: "none",
};
await esbuild.build({
  ...common,
  entryPoints: [join(here, "physical.ts")],
  outfile: join(out, "physical.js"),
});
await esbuild.build({
  ...common,
  entryPoints: [join(repo, "src/lib/importer/zstd.worker.ts")],
  outfile: join(out, "zstd.worker.js"),
});
await esbuild.build({
  ...common,
  entryPoints: [join(repo, "src/lib/steam/autoimport/bunzip2.worker.ts")],
  outfile: join(out, "bunzip2.worker.js"),
});
console.log("ok");
