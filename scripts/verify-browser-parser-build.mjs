import fs from "node:fs";
import path from "node:path";

const roots = [".output", "dist"].filter((candidate) => fs.existsSync(candidate));
if (roots.length === 0)
  throw new Error(
    "H3E91_BROWSER_BUILD_OUTPUT_MISSING: run the official build before this verifier; checked .output and dist",
  );

const forbidden = [
  "gamepro-client-parser-poc",
  "clientParser.worker",
  "clientParser.step.worker",
  "gamepro-client-parser-step",
  "CLIENT_DEM_PARSER_WASM_BINARY_URL",
  // P3-P8 browser official-pipeline runner (lab/flag-gated; never in a production bundle).
  "gamepro-browser-official-parser",
  "browserOfficial.worker",
  "cs2pro.browser-official-run/1",
  "cs2pro_browser_runner",
  // The experimental demoparser2 variant (P3 frame exports, incl. player-identity frames)
  // stays out of every production bundle and of the production artifact.
  "browser-official/demoparser2",
  "parseEventFrame",
  "parsePlayerInfoFrame",
  // Lab 4.0 experiments (prefetch Worker, accelerated Python copies): laboratory bundles only.
  "browserOfficial.prefetch",
  "cs2pro-lab-prefetch",
  "cs2pro_lab_accel",
];
const files = [];
const walk = (directory) => {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(target);
    else if (/\.(?:js|mjs|cjs|html|map)$/.test(entry.name)) files.push(target);
  }
};
roots.forEach(walk);
// A server-only directory or empty output cannot establish browser coverage.
const browserEntries = files.filter(
  (file) =>
    /(?:^|[\\/])(?:public|client|assets)[\\/]/.test(file) && /\.(?:js|mjs|html)$/.test(file),
);
if (browserEntries.length === 0)
  throw new Error("H3E91_BROWSER_BUILD_OUTPUT_MISSING: no emitted browser entries");

for (const file of files) {
  const source = fs.readFileSync(file, "utf8");
  const marker = forbidden.find((candidate) => source.includes(candidate));
  if (marker) throw new Error(`H3E91_BROWSER_PARSER_IN_PRODUCTION_BUILD:${marker}:${file}`);
}

console.log(`H3E91_BROWSER_PARSER_SEALED:${files.length}`);
