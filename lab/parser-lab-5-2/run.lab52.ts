/**
 * Laboratory: runs the browser official pipeline in Node on one demo and writes the
 * runner JSON (+ call log). Env: DEMO, OUT, PYODIDE_DIR, WHEELS_DIR, INCLUDE_PARSED=1.
 * The demo and the output stay on this machine; nothing is uploaded.
 */
import { writeFileSync } from "node:fs";
import { it } from "vitest";
import { runInNode } from "./host/node-host51";

it("lab 5.1: official pipeline (demoparser2 or cs2parser adapter)", async () => {
  const { DEMO, OUT, PYODIDE_DIR, WHEELS_DIR, INCLUDE_PARSED } = process.env;
  if (!DEMO || !OUT || !PYODIDE_DIR || !WHEELS_DIR)
    throw new Error("set DEMO, OUT, PYODIDE_DIR, WHEELS_DIR");
  const result = await runInNode(
    DEMO,
    PYODIDE_DIR,
    WHEELS_DIR,
    INCLUDE_PARSED === "1",
    process.env["DIGESTS_ONLY"] === "1",
    (process.env["TRANSPORT"] as "binary" | "json" | "audit" | undefined) ?? "binary",
    process.env["PROFILE"] === "1",
  );
  writeFileSync(OUT, result.json);
  writeFileSync(OUT + ".identity.json", JSON.stringify(result.identity));
  writeFileSync(
    OUT + ".calls.json",
    JSON.stringify(
      {
        calls: result.calls,
        probes: result.probes,
        durationMs: result.durationMs,
        loadMs: result.loadMs,
        peakRssBytes: result.peakRssBytes,
      },
      null,
      1,
    ),
  );
  console.log(
    JSON.stringify({
      durationMs: result.durationMs,
      loadMs: result.loadMs,
      calls: result.calls.length,
      errors: result.calls.filter((c) => c.error).length,
      peakRssMiB: Math.round(result.peakRssBytes / 1048576),
    }),
  );
});
