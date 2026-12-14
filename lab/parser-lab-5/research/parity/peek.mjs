import { DemoReader, EntityMode } from '/home/claude/research/bench/node_modules/cs2parser/dist/index.mjs';
import { readFileSync } from 'node:fs';
const dp = JSON.parse(readFileSync('dp2_ticks.json', 'utf8')); const c = dp.cols; const I = n => c.indexOf(n);
const want = ['pitch','yaw','damage_total','utility_damage_total','active_weapon_name','active_weapon_ammo','total_ammo_left','game_time','is_airborne','velocity_X','objective_total','enemies_flashed_total'];
const byTick = new Map(); for (const r of dp.data) { const t = r[I('tick')]; if (!byTick.has(t)) byTick.set(t, new Map()); byTick.get(t).set(String(r[I('steamid')]), r); }
const r = new DemoReader({ entities: EntityMode.GAMEPLAY }); let shown = 0;
r.on('tickend', () => { if (shown >= 3 || r.currentTick < 20000) return; const m = byTick.get(r.currentTick); if (!m) return;
  for (const p of r.playerControllers) { const row = m.get(p.steamId); if (!row || !p.isAlive) continue; shown++;
    const pp = p.pawn?.entity?.properties ?? {}; const cp = p.entity?.properties ?? {};
    console.log('tick', r.currentTick, Object.fromEntries(want.map(w => [w, row[I(w)]])));
    console.log('  cs2p eyeAngles', p.pawn?.eyeAngles, 'eyeprop', Object.entries(pp).filter(([k]) => /EyeAngle|angEye/i.test(k)));
    console.log('  dmg', p.damage, Object.entries(cp).filter(([k]) => /m_matchStats\.(m_iDamage|m_iUtilityDamage|m_iEnemiesFlashed|m_iObjective)/.test(k)));
    console.log('  active', p.inventory?.activeItem, 'tick/64', r.currentTick/64, 'flags', pp['CCSPlayerPawn.m_fFlags'], 'vel', Object.entries(pp).filter(([k]) => /Velocity|vecAbsVel/i.test(k)).slice(0,4));
    if (shown >= 3) break; } });
await r.parseDemo('/tmp/l3/test60.dem');
