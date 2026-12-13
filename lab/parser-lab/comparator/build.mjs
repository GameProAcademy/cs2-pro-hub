// Builds comparator/dist/chain.mjs (the official contract chain, for Node).
// The app's server-side Supabase client module is REPLACED by a stub that throws: the lab has
// no production credential, and with this stub it has no code path that could create a client
// either. Usage: node lab/parser-lab/comparator/build.mjs  (needs esbuild 0.28.2)
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");
const { build } = await import(process.env.ESBUILD ?? "esbuild");
const noProductionClient = {
  name: "parser-lab-no-production-client",
  setup(b) {
    b.onResolve({ filter: /integrations\/supabase\/client\.server(\.ts)?$/ }, () => ({
      path: "parser-lab-no-supabase",
      namespace: "parser-lab-stub",
    }));
    b.onLoad({ filter: /.*/, namespace: "parser-lab-stub" }, () => ({
      contents: `export const supabaseAdmin = new Proxy({}, { get() {
        throw new Error("CS2 PRO PARSER LAB: no production database client exists in the lab"); } });`,
      loader: "js",
    }));
  },
};
await build({
  entryPoints: [path.join(here, "chain.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  outfile: path.join(here, "dist/chain.mjs"),
  alias: { "@": path.join(repo, "src") },
  define: { "import.meta.env": JSON.stringify({ MODE: "lab", PROD: false, DEV: false }) },
  plugins: [noProductionClient],
  metafile: true,
  logLevel: "warning",
}).then((result) => {
  const leaked = Object.keys(result.metafile.inputs).filter((p) => p.includes("@supabase"));
  if (leaked.length) throw new Error(`Supabase client code reached the lab bundle: ${leaked[0]}`);
});
