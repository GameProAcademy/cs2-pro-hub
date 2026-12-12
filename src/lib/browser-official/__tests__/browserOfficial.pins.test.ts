/**
 * The browser runner executes the official code byte for byte. These pins tie the runner to
 * the exact official modules whose browser execution was compared with CPython (P6). A change
 * to the official parser fails here until the comparison is re-run and the pins move.
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  OFFICIAL_MODULES,
  OFFICIAL_MODULE_SHA256,
  PYODIDE_PACKAGE_WHEELS,
  PYODIDE_RUNTIME_ASSETS,
  PYODIDE_VERSION,
  RUNNER_SHA256,
  SHIM_SHA256,
} from "../browserOfficial.constants";

const repo = (p: string) => new URL(`../../../../${p}`, import.meta.url);
const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

describe("browser official runner pins", () => {
  it("pins every official module it loads to its current bytes", () => {
    for (const name of OFFICIAL_MODULES)
      expect(sha256(readFileSync(repo(`services/cs2-demo-parser/${name}`))), name).toBe(
        OFFICIAL_MODULE_SHA256[name],
      );
  });

  it("pins the demoparser2 shim and the runner, which decide equivalence", () => {
    expect(
      sha256(readFileSync(repo("src/lib/browser-official/python/demoparser2/__init__.py"))),
    ).toBe(SHIM_SHA256);
    expect(
      sha256(readFileSync(repo("src/lib/browser-official/python/cs2pro_browser_runner.py"))),
    ).toBe(RUNNER_SHA256);
  });

  it("loads the whole import closure of parser.py, raw_evidence.prepare_evidence and hot_payload", () => {
    const local = new Set(
      readdirSync(repo("services/cs2-demo-parser"))
        .filter((f) => f.endsWith(".py"))
        .map((f) => f.replace(/\.py$/, "")),
    );
    const loaded = new Set(OFFICIAL_MODULES.map((m) => m.replace(/\.py$/, "")));
    for (const name of OFFICIAL_MODULES) {
      const text = readFileSync(repo(`services/cs2-demo-parser/${name}`), "utf8");
      for (const match of text.matchAll(/^\s*(?:from|import)\s+([A-Za-z_][A-Za-z0-9_]*)/gm)) {
        const module = match[1]!;
        if (local.has(module)) expect(loaded.has(module), `${name} imports ${module}`).toBe(true);
      }
    }
    // Server-only modules are never loaded in the browser.
    for (const serverOnly of [
      "app",
      "worker",
      "settings",
      "parser_child",
      "parser_isolated",
      "runtime_evidence",
    ])
      expect(loaded.has(serverOnly)).toBe(false);
  });

  it("pins the Pyodide runtime and the wheel set", () => {
    expect(PYODIDE_VERSION).toBe("314.0.8");
    expect(PYODIDE_RUNTIME_ASSETS.map((a) => a.file).sort()).toEqual(
      [
        "pyodide-lock.json",
        "pyodide.asm.mjs",
        "pyodide.asm.wasm",
        "pyodide.js",
        "pyodide.mjs",
        "python_stdlib.zip",
      ].sort(),
    );
    expect(PYODIDE_PACKAGE_WHEELS.map((w) => w.file.split("-")[0]).sort()).toEqual(
      ["numpy", "pandas", "python_dateutil", "pytz", "six"].sort(),
    );
    for (const asset of [...PYODIDE_RUNTIME_ASSETS, ...PYODIDE_PACKAGE_WHEELS]) {
      expect(asset.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(asset.bytes).toBeGreaterThan(0);
    }
  });

  it("binds the transport and the input mode into the runner digest (idempotency)", async () => {
    const { runnerDigest } = await import("../browserOfficial.core");
    const base = await runnerDigest("a".repeat(64), "b".repeat(64));
    expect(
      await runnerDigest("a".repeat(64), "b".repeat(64), { transport: "binary", input: "stream" }),
    ).toBe(base);
    expect(
      await runnerDigest("a".repeat(64), "b".repeat(64), { transport: "json", input: "stream" }),
    ).not.toBe(base);
    expect(
      await runnerDigest("a".repeat(64), "b".repeat(64), { transport: "binary", input: "preload" }),
    ).not.toBe(base);
  });
});
