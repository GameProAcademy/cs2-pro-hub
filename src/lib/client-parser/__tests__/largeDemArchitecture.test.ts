import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isClientParserWorkerEvent } from "../clientParser.protocol";
import { isLargeDemHashWorkerEvent } from "../largeDemHash";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("large DEM architecture guards", () => {
  it("keeps whole-file materialization out of React and the main-thread service", () => {
    const component = read("../../../components/pipeline/ClientParserPoc.tsx");
    const service = read("../clientParser.service.ts");
    expect(component).not.toContain(".arrayBuffer()");
    expect(service).not.toContain(".arrayBuffer()");
    expect(service).toContain("hashLargeDemInWorker");
    expect(service).toContain("file,");
  });

  it("never materializes the whole demo as a JS buffer in the parser Worker (P1.1)", () => {
    const adapter = read("../clientParser.input.ts");
    const parserWorker = read("../clientParser.worker.ts");
    const glue = read("../clientParser.wasmGlue.ts");
    const execution = read("../clientParser.execution.ts");
    // The legacy contiguous adapter keeps its single conversion, but the Worker no longer uses it.
    expect(adapter.match(/file\.arrayBuffer\(\)/g)).toHaveLength(1);
    expect(parserWorker).not.toContain("file.arrayBuffer()");
    expect(parserWorker).not.toContain("readContiguousDemoInput");
    const stepWorker = read("../clientParser.step.worker.ts");
    // P1.1 G8: parser calls run in disposable step Workers that preload the demo themselves.
    expect(parserWorker).toContain(
      'new Worker(new URL("./clientParser.step.worker.ts", import.meta.url)',
    );
    expect(parserWorker).not.toContain("preloadBlobIntoWasm");
    expect(stepWorker).toContain("preloadBlobIntoWasm(bindgen, request.file)");
    expect(stepWorker).not.toMatch(/\.arrayBuffer\(\)/);
    // P2: the grenade table crosses in its compact transport, only for that call.
    expect(stepWorker).toContain('request.api === "parseGrenadesColumns"');
    expect(stepWorker).toContain("summarizeCompactColumnTable(raw, CLIENT_GRENADE_SAMPLE_LIMIT)");
    // P2: one reusable 8 MiB buffer through a BYOB reader; Blob.slice only as a fallback.
    expect(glue).toContain('getReader({ mode: "byob" })');
    // The only file read is 8 MiB slices written straight into WASM memory.
    expect(glue).toContain("blob.slice(offset, end).arrayBuffer()");
    expect(glue).not.toMatch(/blob\.arrayBuffer\(\)/);
    expect(glue).toContain("CLIENT_DIRECT_READ_CHUNK_BYTES = 8 * 1024 * 1024");
    expect(execution).not.toMatch(/\.arrayBuffer\(/);
  });

  it("hashes slices in a Worker without returning raw bytes", () => {
    const hashWorker = read("../largeDemHash.worker.ts");
    expect(hashWorker).toContain("request.file.slice(offset, end).arrayBuffer()");
    expect(hashWorker).not.toContain("request.file.arrayBuffer()");
    expect(hashWorker).not.toMatch(/postMessage\([^)]*bytes\s*:/s);
    expect(hashWorker).not.toMatch(/console\.(log|error|warn)/);
  });

  it("rejects malformed parser and hash worker messages", () => {
    expect(isClientParserWorkerEvent({ type: "PROGRESS", requestId: "x" })).toBe(false);
    expect(isClientParserWorkerEvent({ type: "UNKNOWN", requestId: "x" })).toBe(false);
    expect(isLargeDemHashWorkerEvent({ type: "COMPLETE", requestId: "x", sha256: "bad" })).toBe(
      false,
    );
    expect(isLargeDemHashWorkerEvent({ type: "RAW", requestId: "x", bytes: [1] })).toBe(false);
  });
});
