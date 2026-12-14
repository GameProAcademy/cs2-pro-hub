/**
 * Lab 4.0 E-PAR-1 (Node model of the browser prefetch Worker): a worker_thread with its own
 * demoparser2 instance and its own reads of the demo runs the prefetch plan and posts every
 * successful result back (ArrayBuffers transferred). Bundled at run time (rolldown) by
 * node-host.ts; never part of any app bundle.
 */
import { closeSync, openSync, readSync } from "node:fs";
import vm from "node:vm";
import { parentPort, workerData } from "node:worker_threads";
import {
  createOfficialBridge,
  type BridgeCallRecord,
} from "@/lib/browser-official/browserOfficial.bridge";
import {
  runPrefetchPlan,
  type PrefetchItem,
} from "@/lib/browser-official/browserOfficial.prefetch";
import {
  CLIENT_GLUE_FACTORY_GLOBAL,
  type IsolatedBindgen,
} from "@/lib/client-parser/clientParser.wasmGlue";

const data = workerData as {
  demoPath: string;
  demoSize: number;
  glueSource: string;
  module: WebAssembly.Module;
  plan: PrefetchItem[];
};
const context = vm.createContext({
  crypto: globalThis.crypto,
  TextDecoder,
  TextEncoder,
  WebAssembly,
  console,
  Object,
  Array,
  Uint8Array,
  Int32Array,
  Error,
  Map,
});
context["globalThis"] = context;
context["self"] = context;
vm.runInContext(data.glueSource, context);
const factory = context[CLIENT_GLUE_FACTORY_GLOBAL] as () => IsolatedBindgen;
const fd = openSync(data.demoPath, "r");
const records: BridgeCallRecord[] = [];
const started = performance.now();
const bridge = createOfficialBridge(
  {
    instantiate() {
      const bindgen = factory();
      (bindgen as unknown as { initSync(i: { module: WebAssembly.Module }): void }).initSync({
        module: data.module,
      });
      return bindgen;
    },
    readDemoChunk(offset, length) {
      const chunk = new Uint8Array(length);
      let done = 0;
      while (done < length) {
        const n = readSync(fd, chunk, done, length - done, offset + done);
        if (n <= 0) break;
        done += n;
      }
      return done === length ? chunk : chunk.subarray(0, done);
    },
    demoSize: data.demoSize,
    now: () => performance.now(),
    assertActive() {},
  },
  records,
);
runPrefetchPlan(
  bridge,
  data.plan,
  () => performance.now(),
  (result) => {
    const transfer =
      typeof result.value === "string" ? [] : [(result.value as Uint8Array).buffer as ArrayBuffer];
    parentPort!.postMessage({ type: "result", result }, transfer);
  },
  records,
);
closeSync(fd);
parentPort!.postMessage({
  type: "done",
  ms: performance.now() - started,
  peakRssBytes: process.memoryUsage().rss,
  calls: records.map((r) => ({ method: r.method, durationMs: r.durationMs, error: r.errorKind })),
});
