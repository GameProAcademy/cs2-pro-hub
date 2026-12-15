/** Lab 5.2 — does V8 give the pass's memory back when the thread idles (no forced GC)? Env: DEMO. */
import { collect } from "../adapter/cs2parserBridge";
const m = () => { const u = process.memoryUsage(); return { rss: Math.round(u.rss / 2 ** 20), heapTotal: Math.round(u.heapTotal / 2 ** 20), heap: Math.round(u.heapUsed / 2 ** 20), ab: Math.round(u.arrayBuffers / 2 ** 20) }; };
const out: Record<string, unknown> = {};
const { store } = await collect(process.env.DEMO!);
out.afterPass = m();
for (const s of [1, 3, 10]) {
  await new Promise((r) => setTimeout(r, s * 1000));
  out[`idle${s}s`] = m();
}
console.log(JSON.stringify(out), store.colTick.length);
