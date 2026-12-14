// Usage: node extract.mjs <demo> <mode:gameplay|none> <pipeline:0|1> <out.json|-> <ticksfile|->
import { DemoReader, EntityMode } from 'cs2parser';
import { readFileSync, writeFileSync } from 'node:fs';
const [demo, modeArg='gameplay', pipe='0', outPath='-', ticksPath='-'] = process.argv.slice(2);
const mode = modeArg === 'none' ? EntityMode.NONE : EntityMode.GAMEPLAY;
const wantTicks = ticksPath !== '-' ? new Set(JSON.parse(readFileSync(ticksPath,'utf8'))) : new Set();
let peak = 0; const samp = setInterval(()=>{const m=process.memoryUsage(); peak=Math.max(peak,m.rss);},20);
const t0 = performance.now();
const r = new DemoReader({ entities: mode, ...(pipe==='1'?{pipeline:true}:{}) });
const out = { kills:[], hurt:[], fire:[], rounds:[], roundStarts:[], bomb:[], util:[], players:[], positions:[], economy:[] };
const sid = p => p?.steamId || p?.steamid || null;
const pos = p => { const v = p?.pawn?.position ?? p?.position; return v ? [v.x,v.y,v.z] : null; };
r.gameEvents.on('player_death', e => out.kills.push({tick:r.currentTick, attacker:sid(e.attackerPlayer), victim:sid(e.player), assister:sid(e.assisterPlayer), weapon:e.weapon, headshot:!!e.headshot, penetrated:e.penetrated, noscope:e.noscope, thrusmoke:e.thrusmoke, attackerblind:e.attackerblind, flash:e.assistedflash, apos:pos(e.attackerPlayer), vpos:pos(e.player)}));
r.gameEvents.on('player_hurt', e => out.hurt.push({tick:r.currentTick, attacker:sid(e.attackerPlayer), victim:sid(e.player), dmg:e.dmg_health, armor:e.dmg_armor, hitgroup:e.hitgroup, weapon:e.weapon}));
r.gameEvents.on('weapon_fire', e => out.fire.push({tick:r.currentTick, player:sid(e.player), weapon:e.weapon, silenced:e.silenced}));
r.gameEvents.on('round_end', e => out.rounds.push({tick:r.currentTick, winner:e.winner, reason:e.reason}));
r.gameEvents.on('round_start', e => out.roundStarts.push({tick:r.currentTick}));
for (const n of ['bomb_beginplant','bomb_planted','bomb_begindefuse','bomb_defused','bomb_exploded'])
  r.gameEvents.on(n, e => out.bomb.push({type:n, tick:r.currentTick, player:sid(e.player)}));
for (const n of ['smokegrenade_detonate','hegrenade_detonate','flashbang_detonate','player_blind','smokegrenade_expired','inferno_startburn','inferno_expire'])
  r.gameEvents.on(n, e => out.util.push({type:n, tick:r.currentTick, player:sid(e.player), x:e.x, y:e.y, z:e.z, blind:e.blind_duration}));
if (mode !== EntityMode.NONE && wantTicks.size) r.on('tickend', () => {
  const t = r.currentTick; if (!wantTicks.has(t)) return;
  for (const p of r.playerControllers) { if (!p.steamId || p.steamId==='0') continue;
    out.positions.push({tick:t, player:p.steamId, alive:p.isAlive, p:pos(p), place:p.pawn?.entity?.properties?.m_szLastPlaceName ?? null});
    out.economy.push({tick:t, player:p.steamId, money:p.money, spent:p.totalCashSpent, round_spent:p.cashSpentThisRound}); }
});
const outcome = await r.parseDemo(demo);
const ms = performance.now() - t0;
if (mode !== EntityMode.NONE) out.players = r.playerControllers.filter(p=>p.steamId&&p.steamId!=='0').map(p=>({name:p.name, steam_id:p.steamId, team:p.teamNumber, kills:p.kills, deaths:p.deaths, assists:p.assists, damage:p.damage, hs:p.headshotKills}));
clearInterval(samp); const m=process.memoryUsage(); peak=Math.max(peak,m.rss);
const res = { outcome:outcome.status, ms, peakRssMiB:+(peak/1048576).toFixed(1), heapMiB:+(m.heapUsed/1048576).toFixed(1), counts:Object.fromEntries(Object.entries(out).map(([k,v])=>[k,v.length])) };
console.log(JSON.stringify(res));
if (outPath !== '-') writeFileSync(outPath, JSON.stringify(out));
process.exit(0);
