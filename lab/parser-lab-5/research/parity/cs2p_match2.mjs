import { DemoReader, EntityMode } from '/home/claude/research/bench/node_modules/cs2parser/dist/index.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
const dp = JSON.parse(readFileSync('dp2_ticks.json', 'utf8'));
const cols = dp.cols; const ti = cols.indexOf('tick'), si = cols.indexOf('steamid');
const byTick = new Map(); for (const r of dp.data) { const t = r[ti]; if (!byTick.has(t)) byTick.set(t, new Map()); byTick.get(t).set(String(r[si]), r); }
const targetCols = cols.filter(c => !['tick', 'steamid', 'name'].includes(c));
const cand = new Map(); // col -> Map(key -> {ok, n})
const norm = v => { if (v === null || v === undefined) return null; if (typeof v === 'bigint') return v.toString(); if (typeof v === 'object') { if ('x' in v && 'y' in v) return 'z' in v ? [v.x, v.y, v.z] : [v.x, v.y]; if (Array.isArray(v)) return v.map(norm); return JSON.stringify(v, (k, x) => typeof x === "bigint" ? x.toString() : x); } return v; };
const eq = (a, b) => { if (a === b) return true; if (a === null || b === null) return false; if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => eq(x, b[i])); if (typeof a === 'boolean' && typeof b === 'number') return (a ? 1 : 0) === b; if (typeof b === 'boolean' && typeof a === 'number') return (b ? 1 : 0) === a; if (typeof a === 'number' && typeof b === 'string') return String(a) === b; if (typeof a === 'string' && typeof b === 'number') return a === String(b); return false; };
let rows = 0, missingPlayer = 0; const t0 = performance.now();
const r = new DemoReader({ entities: EntityMode.GAMEPLAY });
r.on('tickend', () => {
  const m = byTick.get(r.currentTick); if (!m) return;
  const rules = r.gameRules?.entity?.properties ?? {};
  for (const p of r.playerControllers) {
    const row = m.get(p.steamId); if (!row) continue; rows++;
    const src = {};
    for (const [k, v] of Object.entries(p.entity?.properties ?? {})) src['C:' + k] = norm(v);
    for (const [k, v] of Object.entries(p.pawn?.entity?.properties ?? {})) src['P:' + k] = norm(v);
    for (const [k, v] of Object.entries(rules)) src['R:' + k] = norm(v);
    for (const [k, v] of Object.entries(p.team?.entity?.properties ?? {})) src['T:' + k] = norm(v);
    const pv=p.pawn?.position; src['H:x']=pv?.x??null; src['H:y']=pv?.y??null; src['H:z']=pv?.z??null; const ea=p.pawn?.eyeAngles; src['H:pitch']=ea?.pitch??null; src['H:yaw']=ea?.yaw??null;
    src['H:damage']=p.damage; src['H:utilityDamage']=p.utilityDamage; src['H:enemiesFlashed']=p.enemiesFlashed; src['H:objective']=p.objective; src['H:enemy4Ks']=p.enemy4Ks; src['H:enemy5Ks']=p.enemy5Ks; src['H:gameTime']=r.currentTick/64;
    const aw=p.inventory?.activeItem; src['H:activeName']=aw?.name??null; src['H:activeQty']=aw?.quantity??null;
    const we=aw? r.getEntity?.(aw.entityId) : null; if (we?.properties) for (const [k,v] of Object.entries(we.properties)) src['W:'+k]=norm(v); src['H:isAlive'] = p.isAlive; src['H:money'] = p.money; src['H:name'] = p.name; src['H:steamId'] = p.steamId;
    for (const c of targetCols) {
      const val = row[cols.indexOf(c)];
      let cm = cand.get(c);
      if (!cm) { cm = new Map(); for (const k of Object.keys(src)) cm.set(k, 0); cand.set(c, cm); }
      for (const [k, n] of cm) { if (n < 0) continue; if (eq(val, src[k] ?? null)) cm.set(k, n + 1); else cm.set(k, -1); }
      for (const [k, n] of cm) if (n < 0) cm.delete(k);
    }
  }
});
await r.parseDemo('/tmp/l3/test60.dem');
const res = {}; for (const c of targetCols) { const cm = cand.get(c); res[c] = cm ? [...cm.keys()].slice(0, 4) : null; }
const direct = targetCols.filter(c => res[c] && res[c].length);
console.log(JSON.stringify({ rows, dp2Rows: dp.rows, ms: Math.round(performance.now() - t0), directMatches: direct.length, of: targetCols.length }));
writeFileSync('match2.json', JSON.stringify(res, null, 1));
