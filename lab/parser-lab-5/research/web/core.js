import { DemoReader, EntityMode } from 'cs2parser/browser';
export async function run(file, { pipeline=false, workerUrl, ticks=[] , onProgress } = {}) {
  const want = new Set(ticks); const t0 = performance.now();
  const r = new DemoReader({ entities: EntityMode.GAMEPLAY, ...(pipeline ? { pipeline: { workerUrl } } : {}) });
  const out = { kills:0, hurt:0, fire:0, bomb:0, util:0, positions:0, rounds:0 };
  r.gameEvents.on('player_death', () => out.kills++);
  r.gameEvents.on('player_hurt', () => out.hurt++);
  r.gameEvents.on('weapon_fire', () => out.fire++);
  r.gameEvents.on('round_end', () => out.rounds++);
  for (const n of ['bomb_planted','bomb_defused','bomb_exploded']) r.gameEvents.on(n, () => out.bomb++);
  for (const n of ['smokegrenade_detonate','hegrenade_detonate','flashbang_detonate']) r.gameEvents.on(n, () => out.util++);
  const sampled = [];
  if (want.size) r.on('tickend', () => { if (!want.has(r.currentTick)) return;
    for (const p of r.playerControllers) { const v = p.pawn?.position; if (v) { sampled.push(v.x, v.y, v.z); out.positions++; } } });
  if (onProgress) r.on('progress', b => onProgress(b));
  const res = await r.parseDemo(file.stream());
  return { status: res.status, ms: performance.now() - t0, out };
}
