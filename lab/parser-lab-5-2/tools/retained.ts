/** Lab 5.2 — what keeps memory after the adapter pass (node --expose-gc). Env: DEMO. */
import { collect } from "../adapter/cs2parserBridge";
const gc = (globalThis as { gc?: () => void }).gc!;
const m = () => {
  gc();
  gc();
  const u = process.memoryUsage();
  return { rss: Math.round(u.rss / 2 ** 20), heap: Math.round(u.heapUsed / 2 ** 20), ab: Math.round(u.arrayBuffers / 2 ** 20), ext: Math.round(u.external / 2 ** 20) };
};
const out: Record<string, unknown> = { start: m() };
const { store } = await collect(process.env.DEMO!);
const s = store as unknown as Record<string, unknown>;
out.afterPass = m();
for (const f of (process.env.FIELDS ?? "r,rawEntities,snapshots,scan,nameMap,rulesLog,playerState").split(",")) {
  s[f] = f === "rawEntities" ? [] : f === "snapshots" || f === "playerState" ? new Map() : null;
  out[`without:${f}`] = m();
}
console.log(JSON.stringify(out));
