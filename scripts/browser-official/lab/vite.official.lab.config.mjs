// Laboratory build of the browser official-pipeline runner. Never used by the product build.
// - VITE_BROWSER_OFFICIAL_PARSER=lab (set by the caller) turns the runner on in THIS bundle.
// - LAB_RAISE_LIMIT=1 raises CLIENT_DEMO_MAX_BYTES in THIS bundle only (demos > 128 MiB are
//   measured in the lab; the repository constant is never edited).
// - The pinned Pyodide runtime and wheels are copied from PYODIDE_DIR / WHEELS_DIR (verified
//   again by SHA-256 inside the Worker before use).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");
const raise = process.env.LAB_RAISE_LIMIT === "1";
const LIMIT = "export const CLIENT_DEMO_MAX_BYTES = 128 * 1024 * 1024;";
const raiseLimit = () => ({
  name: "official-lab-only-raise-limit",
  transform(code, id) {
    if (!raise || !id.endsWith("clientParser.types.ts")) return null;
    if (!code.includes(LIMIT)) throw new Error("limit constant not found");
    return code.replace(
      LIMIT,
      "export const CLIENT_DEMO_MAX_BYTES = 1024 * 1024 * 1024; // LAB ONLY",
    );
  },
});
const RUNTIME = [
  "pyodide.js",
  "pyodide.mjs",
  "pyodide.asm.mjs",
  "pyodide.asm.wasm",
  "python_stdlib.zip",
  "pyodide-lock.json",
];
const copyPyodide = () => ({
  name: "official-lab-copy-pyodide",
  closeBundle() {
    const out = path.join(this.outDir ?? outDir, "client-parser/pyodide/314.0.8");
    fs.mkdirSync(out, { recursive: true });
    for (const f of RUNTIME)
      fs.copyFileSync(path.join(process.env.PYODIDE_DIR, f), path.join(out, f));
    for (const f of fs.readdirSync(process.env.WHEELS_DIR).filter((f) => f.endsWith(".whl")))
      fs.copyFileSync(path.join(process.env.WHEELS_DIR, f), path.join(out, f));
    // The experimental demoparser2 artifact (P3 frame exports): laboratory build only.
    const wasmOut = path.join(this.outDir ?? outDir, "browser-official/demoparser2/0.42.2");
    const wasmIn = path.join(repo, "scripts/browser-official/artifact/demoparser2-0.42.2");
    fs.mkdirSync(wasmOut, { recursive: true });
    for (const f of ["demoparser2.js", "demoparser2_bg.wasm"])
      fs.copyFileSync(path.join(wasmIn, f), path.join(wasmOut, f));
  },
});
if (process.env.VITE_BROWSER_OFFICIAL_PARSER !== "lab")
  throw new Error("set VITE_BROWSER_OFFICIAL_PARSER=lab");
if (!process.env.PYODIDE_DIR || !process.env.WHEELS_DIR)
  throw new Error("set PYODIDE_DIR and WHEELS_DIR");
const outDir =
  process.env.LAB_OUT_DIR ?? path.join("/tmp", raise ? "official-lab-large" : "official-lab");
export default defineConfig({
  mode: "development",
  root: path.join(here, "browser"),
  publicDir: path.join(repo, "public"),
  resolve: { alias: { "@": path.join(repo, "src") } },
  worker: { plugins: () => [raiseLimit()] },
  plugins: [raiseLimit(), copyPyodide()],
  build: { outDir, emptyOutDir: true, sourcemap: false, minify: true },
});
