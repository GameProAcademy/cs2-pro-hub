#!/usr/bin/env node
// Lab 5.2 — builds the static browser test page (laboratory only).
// usage: ESBUILD=<esbuild module> node build.mjs <outDir> <expected.json> <identity.json> <pyodideDir> <wheelsDir> <commit>
// Output: index.html, page.js, supervisor-worker.js, engine-worker.js, pyodide/<pinned runtime>, wheels/<pinned wheels>.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");
const [, , out, expectedFile, identityFile, pyodideDir, wheelsDir, commit] = process.argv;
const esbuild = await import(process.env.ESBUILD ?? "esbuild");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, "pyodide"), { recursive: true });
fs.mkdirSync(path.join(out, "wheels"), { recursive: true });

const plugin = {
  name: "lab52",
  setup(b) {
    // `@/…` -> src/…, and Vite's `?raw` imports (official Python sources) as text
    b.onResolve({ filter: /^@\// }, (a) => {
      const p = path.join(repo, "src", a.path.slice(2));
      for (const c of [p, `${p}.ts`, `${p}.tsx`, path.join(p, "index.ts")]) if (fs.existsSync(c) && fs.statSync(c).isFile()) return { path: c };
      return { path: `${p}.ts` };
    });
    b.onResolve({ filter: /\?raw$/ }, (a) => ({ path: path.resolve(a.resolveDir, a.path.slice(0, -4)), namespace: "raw" }));
    b.onLoad({ filter: /.*/, namespace: "raw" }, (a) => ({ contents: fs.readFileSync(a.path, "utf8"), loader: "text" }));
  },
};
const expected = fs.readFileSync(expectedFile, "utf8");
const identity = fs.readFileSync(identityFile, "utf8");
await esbuild.build({
  entryPoints: {
    page: path.join(here, "page.ts"),
    "engine-worker": path.join(here, "engine-worker.ts"),
    "supervisor-worker": path.join(here, "../lifecycle/browser/supervisor-worker.ts"),
  },
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  outdir: out,
  plugins: [plugin],
  loader: { ".json": "json" },
  external: ["node:fs"],
  define: {
    EXPECTED: expected,
    IDENTITY: identity,
    BUILD: JSON.stringify({ commit, builtAt: new Date().toISOString() }),
  },
  conditions: ["browser"],
  logLevel: "warning",
});
fs.copyFileSync(path.join(here, "index.html"), path.join(out, "index.html"));
// remote mode: the UI fragment (styles + main) the bootstrap puts into the host page
{
  const html = fs.readFileSync(path.join(here, "index.html"), "utf8");
  const style = html.slice(html.indexOf("<style>"), html.indexOf("</style>") + 8);
  const main = html.slice(html.indexOf("<main>"), html.indexOf("</main>") + 7);
  fs.writeFileSync(path.join(out, "body.html"), main.replace("<main>", `<main>${style}`));
}
if (process.env.NO_ASSETS) {
  console.log(JSON.stringify({ out, files: fs.readdirSync(out) }));
  process.exit(0);
}
// pinned runtime and wheels (the engine checks every SHA-256 before use)
const constants = fs.readFileSync(path.join(repo, "src/lib/browser-official/browserOfficial.constants.ts"), "utf8");
const files = [...constants.matchAll(/file: "([^"]+)"/g)].map((m) => m[1]);
for (const f of files) {
  const src = [path.join(pyodideDir, f), path.join(wheelsDir, f)].find((p) => fs.existsSync(p));
  if (!src) throw new Error(`missing pinned asset ${f}`);
  fs.copyFileSync(src, path.join(out, f.endsWith(".whl") ? "wheels" : "pyodide", f));
}
// official demoparser2 browser artifact (engine "dp2", the Lab 4.0 baseline path)
fs.mkdirSync(path.join(out, "dp2"), { recursive: true });
for (const f of ["demoparser2.js", "demoparser2_bg.wasm"]) fs.copyFileSync(path.join(repo, "scripts/browser-official/artifact/demoparser2-0.42.2", f), path.join(out, "dp2", f));
console.log(JSON.stringify({ out, files: fs.readdirSync(out), assets: files.length }));
