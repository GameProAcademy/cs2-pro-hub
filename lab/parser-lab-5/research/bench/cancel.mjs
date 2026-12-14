import { DemoReader, EntityMode } from 'cs2parser';
for (const after of [300, 1000]) {
  const r = new DemoReader({ entities: EntityMode.GAMEPLAY }); const t0 = performance.now(); let prog = 0;
  r.on('progress', b => prog = b);
  setTimeout(() => r.cancel(), after);
  const res = await r.parseDemo('/tmp/l3/test60.dem');
  const m = process.memoryUsage();
  console.log(JSON.stringify({ cancelAfterMs: after, status: res.status, stoppedAtMs: Math.round(performance.now() - t0), bytesParsed: prog, rssMiB: Math.round(m.rss / 2**20) }));
}
global.gc?.(); console.log('rss after gc', Math.round(process.memoryUsage().rss / 2**20));
// reuse check: a second parse with a new reader after cancel
const r2 = new DemoReader({ entities: EntityMode.GAMEPLAY }); let k = 0; r2.gameEvents.on('player_death', () => k++); const t = performance.now(); const s = await r2.parseDemo('/tmp/l3/test60.dem'); console.log(JSON.stringify({ afterCancel: s.status, kills: k, ms: Math.round(performance.now() - t) }));
