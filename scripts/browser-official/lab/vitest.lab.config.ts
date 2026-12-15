// Laboratory-only runner for the browser official-pipeline harness (never part of `vitest run`).
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = path.dirname(fileURLToPath(import.meta.url));
export default defineConfig({
  resolve: { alias: { "@": path.resolve(here, "../../../src") } },
  test: {
    root: here,
    include: ["*.lab.ts"],
    testTimeout: 3 * 60 * 60 * 1000,
    hookTimeout: 60 * 60 * 1000,
    pool: "forks",
  },
});
