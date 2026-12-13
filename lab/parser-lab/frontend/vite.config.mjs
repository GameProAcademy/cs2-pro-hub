// CS2 PRO PARSER LAB — build of the temporary frontend (never part of the product build).
// Engine B (the experimental Browser Parser) is enabled in THIS bundle only, in development
// mode, so the official production refusal (import.meta.env.PROD) stays in force everywhere
// else. The 128 MiB admission limit is NOT raised. The pinned Pyodide runtime, the pinned
// wheels and the experimental demoparser2 artifact are copied next to the page; the Worker
// verifies every one of them by SHA-256 before use.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const lab = path.resolve(here, "..");
const repo = path.resolve(lab, "../..");
const PYODIDE_VERSION = "314.0.8";
const RUNTIME = [
  "pyodide.js",
  "pyodide.mjs",
  "pyodide.asm.mjs",
  "pyodide.asm.wasm",
  "python_stdlib.zip",
  "pyodide-lock.json",
];
const pyodideDir = process.env.PYODIDE_DIR ?? path.join(repo, "node_modules/pyodide");
const wheelsDir = process.env.WHEELS_DIR ?? path.join(lab, "vendor/pyodide-wheels");
const outDir = process.env.LAB_FRONTEND_OUT ?? path.join(here, "dist");

const copyAssets = () => ({
  name: "parser-lab-copy-assets",
  closeBundle() {
    const pyOut = path.join(outDir, "client-parser/pyodide", PYODIDE_VERSION);
    fs.mkdirSync(pyOut, { recursive: true });
    for (const f of RUNTIME) fs.copyFileSync(path.join(pyodideDir, f), path.join(pyOut, f));
    for (const f of fs.readdirSync(wheelsDir).filter((f) => f.endsWith(".whl")))
      fs.copyFileSync(path.join(wheelsDir, f), path.join(pyOut, f));
    const wasmOut = path.join(outDir, "browser-official/demoparser2/0.42.2");
    const wasmIn = path.join(repo, "scripts/browser-official/artifact/demoparser2-0.42.2");
    fs.mkdirSync(wasmOut, { recursive: true });
    for (const f of ["demoparser2.js", "demoparser2_bg.wasm"])
      fs.copyFileSync(path.join(wasmIn, f), path.join(wasmOut, f));
  },
});

export default defineConfig({
  mode: "development",
  root: here,
  publicDir: false,
  resolve: { alias: { "@": path.join(repo, "src") } },
  define: { "import.meta.env.VITE_BROWSER_OFFICIAL_PARSER": JSON.stringify("lab") },
  plugins: [copyAssets()],
  build: {
    outDir,
    emptyOutDir: true,
    sourcemap: false,
    minify: true,
    target: "es2022",
    rollupOptions: {
      input: {
        main: path.join(here, "index.html"),
        acceptance: path.join(here, "acceptance.html"),
      },
    },
  },
});
