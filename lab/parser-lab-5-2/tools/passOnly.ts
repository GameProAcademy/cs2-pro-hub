/** Lab 5.2 — the adapter pass alone (for node --cpu-prof). Env: DEMO. */
import { collect } from "../adapter/cs2parserBridge";
const t0 = performance.now();
const r = await collect(process.env.DEMO!);
console.log(JSON.stringify({ passMs: Math.round(performance.now() - t0), perf: Object.fromEntries(Object.entries(r.store.perf).map(([k, v]) => [k, Math.round(v)])) }));
