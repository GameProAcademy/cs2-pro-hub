import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("A9.1 isolated harness mechanics — never real execution evidence", () => {
  it("runs Node safety and manifest tests without parsing any DEM", () => {
    const result = spawnSync("node", ["scripts/a91/contracts-node-checks.mjs"], {
      encoding: "utf8",
      timeout: 30000,
    });
    expect(result.status, result.stdout + result.stderr).toBe(0);
  }, 30000); // The envelope regression serializes 256 MiB; this is a test-only budget, not a parser limit.
  it("runs standalone tick/header/inventory and WASM map normalization regressions without treating them as Vitest suites", () => {
    const normalization = spawnSync("node", ["scripts/a91/wasm_value_normalization.check.mjs"], {
      encoding: "utf8",
      timeout: 30000,
    });
    expect(normalization.status, normalization.stdout + normalization.stderr).toBe(0);
    expect(normalization.stdout).toContain("A91_WASM_MAP_NORMALIZATION_PASS");
    for (const script of [
      "scripts/a91/tick_probe.check.mjs",
      "scripts/a91/header_probe.check.mjs",
      "scripts/a91/inventory_determinism.check.mjs",
    ]) {
      const result = spawnSync("node", [script], {
        encoding: "utf8",
        timeout: 30000,
      });
      expect(result.status, `${script}: ${result.stdout}${result.stderr}`).toBe(0);
      expect(result.stdout).toMatch(/regression checks PASS/);
    }
  });
  it("runs the canonical contract vectors and the cross-runtime comparator checks", () => {
    for (const [script, marker] of [
      ["scripts/a91/canonical_schema.check.mjs", "JavaScript vector checks PASS"],
      ["scripts/a91/cross_runtime.check.mjs", "cross-runtime contract checks PASS"],
    ] as const) {
      const result = spawnSync("node", [script], { encoding: "utf8", timeout: 60000 });
      expect(result.status, `${script}: ${result.stdout}${result.stderr}`).toBe(0);
      expect(result.stdout).toContain(marker);
    }
    // The same vectors must be consumed by the Python implementation.
    const python = readFileSync(resolve("scripts/a91/test_canonical_schema.py"), "utf8");
    expect(python).toContain('"canonical" / "vectors.json"');
    // Both producers must build semantic evidence through the shared builders.
    expect(readFileSync(resolve("scripts/a91/run_wasm_reference.mjs"), "utf8")).toContain(
      "...buildSemanticEvidence({",
    );
    expect(readFileSync(resolve("services/cs2-demo-parser/python_reference.py"), "utf8")).toContain(
      "**build_semantic_evidence(",
    );
  }, 60000);
  it("keeps the A9.1 runner aligned with the renamed probe regression scripts", () => {
    const runner = readFileSync(resolve("scripts/a91/rebuild_wasm_large_demo.py"), "utf8");
    expect(runner).toContain("scripts/a91/header_probe.check.mjs");
    expect(runner).toContain("scripts/a91/tick_probe.check.mjs");
    expect(runner).toContain("scripts/a91/canonical_schema.check.mjs");
    expect(runner).toContain("scripts/a91/cross_runtime.check.mjs");
    expect(runner).not.toContain("scripts/a91/header_probe.test.mjs");
    expect(runner).not.toContain("scripts/a91/tick_probe.test.mjs");
  });
  it("runs synthetic Python validation, cleanup and no-execution tests", () => {
    const result = spawnSync(
      "python3",
      ["-m", "unittest", "discover", "-s", "scripts/a91", "-p", "test_*.py"],
      { encoding: "utf8", timeout: 60000 },
    );
    expect(result.status, result.stdout + result.stderr).toBe(0);
  }, 30000);
  it("keeps workflow manual, main-only, read-only and artifact allowlisted", () => {
    const source = readFileSync(resolve(".github/workflows/a91-real-dem-gate.yml"), "utf8");
    expect(source).toContain("workflow_dispatch:");
    expect(source).not.toMatch(/^\s+(push|pull_request):/m);
    expect(source).toContain("github.ref == 'refs/heads/main'");
    expect(source).toContain("contents: read");
    expect(source).not.toContain("contents: write");
    expect(source).toContain("steps.upload-guard.outputs.safe == 'true'");
    expect(source).not.toContain("set -x");
    // The DEM source is the official reference fixture, resolved by the application after
    // it re-proves the fixture identity; no secret URL of unknown destination is used.
    expect(source).not.toContain("secrets.A91_DEMO_URL");
    expect(source).toContain("A91_FIXTURE_SOURCE: official-r5-forensic-staging");
    expect(source).toContain(
      "PARSER_ATTESTATION_TRANSPORT_SECRET: ${{ secrets.PARSER_ATTESTATION_TRANSPORT_SECRET }}",
    );
    expect(source).toContain("DEM_SHA256: ${{ inputs.expected_sha256 }}");
    // The real-DEM workflow must build its isolated WASM artifact before execute.py;
    // calling execute.py directly cannot satisfy the required artifact/manifest inputs.
    expect(source).toContain("run: python scripts/a91/rebuild_wasm_large_demo.py");
    expect(source).not.toContain("run: python scripts/a91/execute.py");
    for (const pinned of [
      "UPSTREAM_COMMIT: d3767705dc5846d73ed29db50eaeda58778dc934",
      "UPSTREAM_TAG: v0.42.0",
      "RUST_VERSION: 1.91.1",
      "WASM_PACK_VERSION: 0.13.1",
      "WASM_BINDGEN_VERSION: 0.2.100",
    ]) {
      expect(source).toContain(pinned);
    }
    const remediationWorkflow = readFileSync(
      resolve(".github/workflows/a91-wasm-large-demo-remediation.yml"),
      "utf8",
    );
    for (const pinned of [
      "UPSTREAM_COMMIT: d3767705dc5846d73ed29db50eaeda58778dc934",
      "UPSTREAM_TAG: v0.42.0",
      "RUST_VERSION: 1.91.1",
      "WASM_PACK_VERSION: 0.13.1",
      "WASM_BINDGEN_VERSION: 0.2.100",
    ]) {
      expect(remediationWorkflow).toContain(pinned);
    }
    expect(source).not.toContain("demo_url:");
    expect(source).not.toMatch(/inputs\.demo_url|contents: write|railway|supabase|deploy/i);
    expect(source).toContain("if: always()");
    const uploadPaths = source.split("          path: |")[1]?.split("          retention-days:")[0];
    expect(uploadPaths).toBeDefined();
    expect(uploadPaths).not.toMatch(/\*|\.dem\s*$/m);
    expect(uploadPaths?.trim().split("\n")).toHaveLength(3);
    const names = uploadPaths
      ?.trim()
      .split("\n")
      .map((line) => line.trim().split("/").at(-1))
      .sort();
    expect(names).toEqual(
      ["a91_real_dem_report.json", "parity_report.json", "determinism_report.json"].sort(),
    );
  });
  it("executes the worker's exact tick-call expression with five mock arguments", () => {
    // P1.1: the browser tick call lives in clientParser.execution.ts (arguments 2..5) and the
    // Worker host prepends the preloaded demo (argument 1).
    const execution = readFileSync("src/lib/client-parser/clientParser.execution.ts", "utf8");
    // P1.1 G8: the call itself runs in the disposable step Worker.
    const worker = readFileSync("src/lib/client-parser/clientParser.step.worker.ts", "utf8");
    const argsExpression = execution.match(
      /\[\s*\[\.\.\.CLIENT_RUNTIME_TICK_PROPERTIES\],\s*new Int32Array\(probeTicks\),\s*\[\],\s*false,?\s*\]/,
    )?.[0];
    const callExpression = worker.match(
      /\(fn as \(\.\.\.input: unknown\[\]\) => unknown\)\(preloaded, \.\.\.request\.args\)/,
    )?.[0];
    expect(argsExpression).toBeDefined();
    expect(callExpression).toBeDefined();
    if (!argsExpression || !callExpression) throw new Error("WORKER_TICK_SIGNATURE_REGRESSION");
    const preloaded = { __gameproPreloaded: true, ptr: 8, length: 1 };
    let observed: unknown[] = [];
    const fn = (...input: unknown[]) => {
      observed = input;
      return [];
    };
    const args = new Function(
      "CLIENT_RUNTIME_TICK_PROPERTIES",
      "probeTicks",
      `return ${argsExpression}`,
    )(["health"], [0, 10]) as unknown[];
    new Function(
      "fn",
      "preloaded",
      "args",
      `return ${callExpression.replace(" as (...input: unknown[]) => unknown", "").replace("request.args", "args")}`,
    )(fn, preloaded, args);
    expect(observed).toEqual([preloaded, ["health"], new Int32Array([0, 10]), [], false]);
  });
  it("keeps the real DEM gate read-only and requires a reviewed PR for promotion", () => {
    const workflow = readFileSync(
      resolve(".github/workflows/a91-wasm-large-demo-remediation.yml"),
      "utf8",
    );
    expect(workflow).toMatch(/permissions:\s*\n\s+contents:\s*read/);
    expect(workflow).toContain("persist-credentials: false");
    expect(workflow).not.toContain("promote_on_pass");
    expect(workflow).not.toContain("contents: write");
    const script = readFileSync("scripts/a91/rebuild_wasm_large_demo.py", "utf8");
    expect(script).not.toContain("INPUT_PROMOTE_ON_PASS");
    expect(script).not.toContain("git push");
    expect(script).not.toContain("git commit");

    expect(script).toContain("def child_environment(");
    expect(script).toContain("env=child_environment()");
    expect(script).toContain("env=gate_env");
    const gateScript = readFileSync("scripts/a91/execute.py", "utf8");
    expect(gateScript).toContain("if k not in sensitive_inputs");
    expect(gateScript).toContain(
      '"scripts/a91/finalize_report.mjs", str(temporary), str(output), wasm_manifest',
    );
    expect(script).toContain(
      'run("node", "scripts/a91/inventory_determinism.check.mjs", cwd=ROOT)',
    );
    const finalizer = readFileSync("scripts/a91/finalize_report.mjs", "utf8");
    expect(finalizer).toContain("process.argv[4]");
    expect(finalizer).toContain("resolve(manifestPath)");
    const wasmRunner = readFileSync("scripts/a91/run_wasm_reference.mjs", "utf8");
    // Inventories are still normalized; event tables are validated row by row
    // (event_name discriminator) while streaming into the canonical summary.
    expect(wasmRunner).toContain("canonicalizeInventory(api, normalizeWasmValue(rawResult))");
    expect(wasmRunner).toContain("summarizeEventRows(tableName, rawResult, request.eventName)");
    expect(wasmRunner).toContain(
      'if (value !== expectedEventName) throw new Error("A91_WASM_EVENT_NAME_MISMATCH")',
    );
  });
  it("filters post-completion attestation at the workflow trigger instead of creating skipped jobs", () => {
    const workflow = readFileSync(
      resolve(".github/workflows/f553-r11-post-completion.yml"),
      "utf8",
    );
    expect(workflow).toMatch(
      /workflow_run:\s*\n\s+workflows:\s*\[Quality Gates\]\s*\n\s+types:\s*\[completed\]\s*\n\s+branches:\s*\[main\]/,
    );
    expect(workflow).not.toContain("if: github.event.workflow_run.head_branch == 'main'");
    expect(workflow).toContain("persist-credentials: false");
    expect(workflow).toMatch(/permissions:\s*\n\s+actions:\s*read\s*\n\s+contents:\s*read/);
  });
  it("keeps WASM memory access bound to initSync exports, not the wrapper closure", () => {
    const source = readFileSync("scripts/a91/run_wasm_reference.mjs", "utf8");
    expect(source).toMatch(/const wasmExports = context\.a91Init\(artifact\.module\);/);
    expect(source).toMatch(/return \{ parser, wasmExports \};/);
    expect(source).toMatch(/wasmExports\.memory instanceof WebAssembly\.Memory/);
    expect(source).not.toMatch(/parser\.memory/);
  });

  it("keeps the WASM memory remediation honest: fresh instance, columns, no pre-grow", () => {
    const source = readFileSync("scripts/a91/run_wasm_reference.mjs", "utf8");
    // The unfounded memory pre-grow workaround is gone and must not come back.
    expect(source).not.toContain("wasm_memory_prepare");
    expect(source).not.toContain("memory.grow(");
    expect(source).toContain("let instance = instantiateParser(artifactHandle);");
    expect(source).toContain('api === "parseGrenades" ? "parseGrenadesColumns" : api');
    expect(source).toContain('throw new Error("WASM_MEMORY_BUDGET_EXCEEDED")');
    // Projectile extraction stays enabled and is applied by the shared patch module.
    const patches = readFileSync("scripts/a91/wasm_patches.py", "utf8");
    expect(patches).toContain('"parseGrenadesProjectiles": True');
    expect(patches).toContain("parse_projectiles: true,\\n        only_header: false,");
    const rebuild = readFileSync("scripts/a91/rebuild_wasm_large_demo.py", "utf8");
    expect(rebuild).toContain("wasm_patches.apply_all(UPSTREAM)");
    expect(rebuild).toContain("*wasm_patches.ADDED_EXPORTS");
    const result = spawnSync("node", ["scripts/a91/wasm_memory.check.mjs"], {
      encoding: "utf8",
      timeout: 60000,
    });
    expect(result.status, result.stdout + result.stderr).toBe(0);
  }, 60000);

  it("keeps the public-fixture gate automatic, secret-free and unable to authorize A9.1", () => {
    const workflow = readFileSync(".github/workflows/a91-public-fixture-gate.yml", "utf8");
    expect(workflow).not.toContain("secrets.");
    expect(workflow).not.toContain("A91_DEMO_URL");
    expect(workflow).toMatch(/permissions:\s*\n\s+contents:\s*read/);
    expect(workflow).toContain("persist-credentials: false");
    expect(workflow).toContain("run: python scripts/a91/public_fixture_gate.py");
    const gate = readFileSync("scripts/a91/public_fixture_gate.py", "utf8");
    expect(gate).toContain("A91_PUBLIC_FIXTURE_GATE_REFUSES_REAL_DEM_INPUTS");
    expect(gate).not.toContain("execute.py");
    expect(gate).not.toContain("furia-vs-gamerlegion");
    const report = readFileSync("scripts/a91/public_fixture_report.mjs", "utf8");
    expect(report).toContain("test_fixture_only: true");
    expect(report).toContain("proves_real_demo: false");
    expect(report).toContain('realDecision.reason === "REAL_EXECUTION_NOT_PROVEN"');
    // The manual real-DEM workflow keeps its trigger and its own entry point.
    const real = readFileSync(".github/workflows/a91-real-dem-gate.yml", "utf8");
    expect(real).not.toMatch(/^\s+(push|pull_request):/m);
    expect(real).not.toContain("public_fixture");
  });

  it("publishes decisions as annotations only from sealed reports and through the sanitizer", () => {
    const real = readFileSync(".github/workflows/a91-real-dem-gate.yml", "utf8");
    expect(real).toContain(
      "if: always() && steps.upload-guard.outputs.safe == 'true'\n        run: python scripts/a91/publish_annotations.py real",
    );
    expect(real).toContain("workflow_dispatch:");
    expect(real).not.toMatch(/^\s+(push|pull_request|schedule|workflow_run):/m);
    const publisher = readFileSync("scripts/a91/publish_annotations.py", "utf8");
    expect(publisher).toContain('SAFE_TEXT = re.compile(r"^[A-Za-z0-9_.:+\\-]{0,96}$")');
    expect(publisher).not.toMatch(/os\.environ|A91_DEMO_URL|requests|urllib/);
  });

  it("never tracks a DEM file", () => {
    const result = spawnSync("git", ["ls-files", "*.dem"], { encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe("");
  });
});
