import { DemoReader, EntityMode } from 'cs2parser'; import { readFileSync } from 'node:fs';
const A = JSON.parse(readFileSync('out/aim.json','utf8')); const want = new Map(); for (const [t,p,pi,y] of A) { if(!want.has(t)) want.set(t,new Map()); want.get(t).set(p,[pi,y]); }
const r = new DemoReader({ entities: EntityMode.GAMEPLAY }); let n=0, eq=0, maxd=0;
r.on('tickend', () => { const m = want.get(r.currentTick); if (!m) return; for (const p of r.playerControllers) { const w = m.get(p.steamId); if (!w) continue; const e = p.pawn?.eyeAngles; if (!e) continue; n++; const d = Math.max(Math.abs(e.pitch-w[0]), Math.abs(e.yaw-w[1])); if (d===0) eq++; if (d>maxd) maxd=d; } });
await r.parseDemo('/tmp/l3/test60.dem'); console.log(JSON.stringify({aim_rows:A.length, compared:n, identical:eq, maxAbsDiffDeg:maxd}));
