/** Lab 5.2 — retained-heap breakdown of the adapter store after the pass (node --expose-gc). */
import { writeFileSync } from "node:fs";
import { collect } from "../adapter/cs2parserBridge";
const gc = (globalThis as { gc?: () => void }).gc!;
const mib = () => { gc(); gc(); const m = process.memoryUsage(); return (m.heapUsed + m.arrayBuffers) / 2 ** 20; };
const out: Record<string, number> = {};
const t0 = performance.now();
const res = await collect(process.env.DEMO!);
out.passMs = performance.now() - t0;
const store = res.store as Record<string, unknown>;
out.heapAfter = mib();
const fields = (process.env.FIELDS ?? "r,rawEntities,snapshots,scan,events,grenades,presentSingle,presentChunk,timelines,rulesTL,teamTL,colTick,colNetTick,colChunk,rulesLog,cache,newKeys").split(",");
let prev = out.heapAfter;
for (const f of fields) {
  if (!(f in store)) { out[`missing:${f}`] = 0; continue; }
  store[f] = Array.isArray(store[f]) ? [] : store[f] instanceof Map ? new Map() : null;
  const now = mib();
  out[`free:${f}`] = prev - now;
  prev = now;
}
out.heapEnd = prev;
writeFileSync(process.env.OUT!, JSON.stringify(out, null, 1));
