// Lab 5.1 laboratory runner (never part of `vitest run`): alias @ -> src, Node forks.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = path.dirname(fileURLToPath(import.meta.url));
export default defineConfig({
  resolve: { alias: { "@": path.resolve(here, "../../src") } },
  test: {
    root: here,
    include: ["**/*.lab52.ts", "tests/**/*.test.ts"],
    testTimeout: 3 * 60 * 60 * 1000,
    hookTimeout: 60 * 60 * 1000,
    pool: "forks",
  },
});
