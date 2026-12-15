/**
 * P1.1 G8 — disposable step Worker lifecycle (synthetic Workers; mechanics only).
 */
import { describe, expect, it, vi } from "vitest";
import {
  ClientStepParserError,
  ClientStepRunner,
  type StepWorkerLike,
} from "../clientParser.stepProtocol";
import { ClientParserError } from "../clientParser.errors";
import { readFileSync } from "node:fs";
import { sanitizeStepPhases } from "../clientParser.stepProtocol";

class FakeWorker implements StepWorkerLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onmessageerror: ((event: unknown) => void) | null = null;
  posted: unknown[] = [];
  terminated = 0;
  failPost = 0;
  postMessage(message: unknown) {
    if (this.failPost > 0) {
      this.failPost -= 1;
      throw new DOMException("could not clone", "DataCloneError");
    }
    this.posted.push(message);
  }
  terminate() {
    this.terminated += 1;
  }
  get stepId() {
    return (this.posted[0] as { stepId: string }).stepId;
  }
  reply(data: unknown) {
    this.onmessage?.({ data } as MessageEvent<unknown>);
  }
}

function setup(timeoutMs = 1_000) {
  const workers: FakeWorker[] = [];
  const timers: Array<() => void> = [];
  const runner = new ClientStepRunner({
    createWorker: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
    timeoutMs,
    setTimer: (callback) => {
      timers.push(callback);
      return timers.length - 1;
    },
    clearTimer: (handle) => {
      timers[handle as number] = () => {};
    },
  });
  const call = {
    glueSource: "glue",
    module: null,
    wasmBytes: new ArrayBuffer(8),
    file: new File(["x"], "f.dem"),
    api: "parseHeader",
    args: [],
  };
  return { runner, workers, timers, call };
}

describe("P1.1 step Worker lifecycle", () => {
  it("terminates the step Worker after success and ignores late or duplicated messages", async () => {
    const { runner, workers, call } = setup();
    const pending = runner.run(call);
    const worker = workers[0]!;
    worker.reply({
      type: "STEP_RESULT",
      stepId: "other",
      value: 1,
      durationMs: 1,
      wasmMemoryBytes: 1,
    });
    worker.reply({
      type: "STEP_RESULT",
      stepId: worker.stepId,
      value: 42,
      durationMs: 3,
      wasmMemoryBytes: 64,
    });
    await expect(pending).resolves.toEqual({
      value: 42,
      durationMs: 3,
      wasmMemoryBytes: 64,
      phases: null,
    });
    // Handlers detached: a late duplicate cannot reach anything.
    expect(worker.onmessage).toBeNull();
    expect(worker.terminated).toBe(1);
    expect(runner.stats).toEqual({ created: 1, terminated: 1, maxConcurrent: 1 });
    expect(runner.activeSteps).toBe(0);
  });

  it("terminates after a parser error and keeps only the identifier-shaped kind", async () => {
    const { runner, workers, call } = setup();
    const pending = runner.run(call);
    const worker = workers[0]!;
    worker.reply({
      type: "STEP_ERROR",
      stepId: worker.stepId,
      kind: "PARSER",
      parserErrorKind: "EntityNotFound",
    });
    const error = await pending.catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ClientStepParserError);
    expect((error as ClientStepParserError).message).toBe("EntityNotFound");
    expect(worker.terminated).toBe(1);
  });

  it.each([
    ["TRAP", "CLIENT_WASM_RUNTIME_TRAP"],
    ["MEMORY", "CLIENT_WASM_MEMORY_FAILURE"],
    ["PROTOCOL", "CLIENT_WORKER_FAILED"],
  ])("maps a %s step error to %s and terminates", async (kind, code) => {
    const { runner, workers, call } = setup();
    const pending = runner.run(call);
    workers[0]!.reply({
      type: "STEP_ERROR",
      stepId: workers[0]!.stepId,
      kind,
      parserErrorKind: null,
    });
    await expect(pending).rejects.toMatchObject({ code });
    expect(workers[0]!.terminated).toBe(1);
  });

  it("terminates on Worker error and on message error", async () => {
    for (const handler of ["onerror", "onmessageerror"] as const) {
      const { runner, workers, call } = setup();
      const pending = runner.run(call);
      workers[0]![handler]?.({});
      await expect(pending).rejects.toMatchObject({ code: "CLIENT_WORKER_FAILED" });
      expect(workers[0]!.terminated).toBe(1);
    }
  });

  it("terminates on timeout", async () => {
    const { runner, workers, timers, call } = setup(5);
    const pending = runner.run(call);
    timers[0]!();
    await expect(pending).rejects.toMatchObject({ code: "CLIENT_PARSE_TIMEOUT" });
    expect(workers[0]!.terminated).toBe(1);
    expect(runner.stats).toMatchObject({ created: 1, terminated: 1 });
  });

  it("terminates a running step on abort (cancellation during read, parse or normalization)", async () => {
    const { runner, workers, call } = setup();
    const pending = runner.run(call);
    runner.abort();
    await expect(pending).rejects.toBeInstanceOf(ClientParserError);
    await expect(pending).rejects.toMatchObject({ code: "CLIENT_CANCELLED" });
    expect(workers[0]!.terminated).toBe(1);
    // A result arriving after the abort is ignored.
    workers[0]!.reply({
      type: "STEP_RESULT",
      stepId: workers[0]!.stepId,
      value: 1,
      durationMs: 1,
      wasmMemoryBytes: 1,
    });
    expect(runner.stats).toEqual({ created: 1, terminated: 1, maxConcurrent: 1 });
    runner.abort(); // idempotent with nothing running
  });

  it("never runs two step Workers at once", async () => {
    const { runner, workers, call } = setup();
    const first = runner.run(call);
    await expect(runner.run(call)).rejects.toMatchObject({ code: "CLIENT_WORKER_FAILED" });
    expect(workers).toHaveLength(1);
    workers[0]!.reply({
      type: "STEP_RESULT",
      stepId: workers[0]!.stepId,
      value: 1,
      durationMs: 1,
      wasmMemoryBytes: 1,
    });
    await first;
    const second = runner.run(call);
    workers[1]!.reply({
      type: "STEP_RESULT",
      stepId: workers[1]!.stepId,
      value: 2,
      durationMs: 1,
      wasmMemoryBytes: 1,
    });
    await expect(second).resolves.toMatchObject({ value: 2 });
    expect(runner.stats).toEqual({ created: 2, terminated: 2, maxConcurrent: 1 });
  });

  it("falls back to the verified bytes once when the Module cannot be cloned", async () => {
    const { runner, workers, call } = setup();
    const module = new WebAssembly.Module(
      new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]),
    );
    const original = runner["options"].createWorker;
    runner["options"].createWorker = () => {
      const worker = original() as FakeWorker;
      worker.failPost = 1;
      return worker;
    };
    const pending = runner.run({ ...call, module });
    expect(workers[0]!.posted).toHaveLength(1);
    expect((workers[0]!.posted[0] as { module: unknown }).module).toBeNull();
    workers[0]!.reply({
      type: "STEP_RESULT",
      stepId: workers[0]!.stepId,
      value: 1,
      durationMs: 1,
      wasmMemoryBytes: 1,
    });
    await expect(pending).resolves.toMatchObject({ value: 1 });
  });

  it("settles and counts a step whose Worker cannot be created", async () => {
    const runner = new ClientStepRunner({
      createWorker: () => {
        throw new Error("no workers");
      },
      timeoutMs: 1,
    });
    await expect(
      runner.run({
        glueSource: "",
        module: null,
        wasmBytes: null,
        file: new File([], "f.dem"),
        api: "x",
        args: [],
      }),
    ).rejects.toMatchObject({ code: "CLIENT_WORKER_FAILED" });
    expect(runner.stats).toEqual({ created: 0, terminated: 0, maxConcurrent: 0 });
    // Not left "busy": the next step can start.
    expect(runner.activeSteps).toBe(0);
  });

  it("is wired into the coordinator: abort on cancel and in finally", () => {
    const worker = readFileSync(new URL("../clientParser.worker.ts", import.meta.url), "utf8");
    expect(worker).toContain("activeRunner?.abort();");
    expect(worker).toMatch(/\} finally \{\s*runner\.abort\(\);/);
    expect(worker).toContain("timeoutMs: CLIENT_PARSE_TIMEOUT_MS");
    const step = readFileSync(new URL("../clientParser.step.worker.ts", import.meta.url), "utf8");
    expect(step).toContain("if (used) {");
  });

  it("passes per-phase diagnostics through only when every field is finite (P2)", async () => {
    const phases = {
      startedAt: 1,
      instantiatedAt: 2,
      wasmBytesAfterInstantiate: 65_536,
      preloadedAt: 3,
      wasmBytesAfterPreload: 131_072,
      callEndedAt: 4,
      wasmBytesAfterCall: 196_608,
      summarizedAt: 5,
      parserPages: [5, 10, 3, 2, 3, 0, 3],
    };
    expect(sanitizeStepPhases(phases)).toEqual(phases);
    expect(sanitizeStepPhases({ ...phases, parserPages: "x" })).toEqual({
      ...phases,
      parserPages: null,
    });
    expect(sanitizeStepPhases({ ...phases, callEndedAt: Number.NaN })).toBeNull();
    expect(sanitizeStepPhases({ ...phases, preloadedAt: -1 })).toBeNull();
    expect(sanitizeStepPhases(null)).toBeNull();
    const { runner, workers, call } = setup();
    const pending = runner.run(call);
    const worker = workers[0]!;
    worker.reply({
      type: "STEP_RESULT",
      stepId: worker.stepId,
      value: 1,
      durationMs: 1,
      wasmMemoryBytes: 1,
      phases,
    });
    await expect(pending).resolves.toMatchObject({ phases });
    expect(worker.terminated).toBe(1);
  });
});
