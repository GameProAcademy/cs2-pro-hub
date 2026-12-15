// P2 laboratory build. Never used by the product build (vite.config.ts).
// LAB_RAISE_LIMIT=1 raises CLIENT_DEMO_MAX_BYTES *in this laboratory bundle only*, so
// demos above 128 MiB can be measured; the repository constant is never edited.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");
const raise = process.env.LAB_RAISE_LIMIT === "1";
const LIMIT = "export const CLIENT_DEMO_MAX_BYTES = 128 * 1024 * 1024;";
const raiseLimit = () => ({
  name: "p2-lab-only-raise-limit",
  transform(code, id) {
    if (!raise || !id.endsWith("clientParser.types.ts")) return null;
    if (!code.includes(LIMIT)) throw new Error("limit constant not found");
    return code.replace(
      LIMIT,
      "export const CLIENT_DEMO_MAX_BYTES = 1024 * 1024 * 1024; // LAB ONLY",
    );
  },
});

// The POC refuses to run when import.meta.env.PROD (dev-only by design), so the lab bundle
// is built in development mode; minification stays on.
// LAB_DISABLE=byob,compact switches one P2 change off *in this laboratory bundle only*, so
// each change can be measured on its own (experiment isolation). Fails if a target moved.
const disabled = new Set((process.env.LAB_DISABLE ?? "").split(",").filter(Boolean));
const SWITCHES = {
  compact: [
    "clientParser.columns.ts",
    'export const COMPACT_GRENADE_EXPORT = "parseGrenadesColumnsCompact";',
    'export const COMPACT_GRENADE_EXPORT = "__p2_lab_compact_disabled__";',
  ],
  byob: ["clientParser.wasmGlue.ts", "const reader = byobReader(blob);", "const reader = null;"],
};
for (const name of disabled) if (!SWITCHES[name]) throw new Error(`unknown LAB_DISABLE ${name}`);
const labSwitches = () => ({
  name: "p2-lab-only-switches",
  transform(code, id) {
    let out = code;
    for (const name of disabled) {
      const [file, from, to] = SWITCHES[name];
      if (!id.endsWith(file)) continue;
      if (!out.includes(from)) throw new Error(`switch target not found: ${name}`);
      out = out.replace(from, to);
    }
    return out === code ? null : out;
  },
});

export default defineConfig({
  mode: "development",
  root: path.join(here, "lab"),
  publicDir: path.join(repo, "public"),
  resolve: { alias: { "@": path.join(repo, "src") } },
  worker: { plugins: () => [raiseLimit(), labSwitches()] },
  plugins: [raiseLimit(), labSwitches()],
  build: {
    outDir: process.env.LAB_OUT_DIR ?? path.join("/tmp", raise ? "p2-lab-large" : "p2-lab"),
    emptyOutDir: true,
    sourcemap: false,
    minify: true,
  },
});
