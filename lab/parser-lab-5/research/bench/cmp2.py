import json,collections,sys
off=json.load(open(sys.argv[2] if len(sys.argv)>2 else '/tmp/l4/cpy_base_1.json'))['hot']
c=json.load(open(sys.argv[1]))
W=[(r['start_tick'],r['end_tick']) for r in off['rounds']]
inr=lambda t:any(a<=t<=b for a,b in W)
res={}
def cmp(nm,O,C,ko,kc):
    a=collections.Counter(map(ko,O)); b=collections.Counter(kc(e) for e in C if inr(e['tick']))
    r=dict(oficial=sum(a.values()),cs2p=sum(b.values()),casados=sum((a&b).values()),so_oficial=sum((a-b).values()),so_cs2p=sum((b-a).values()))
    res[nm]=r; print(f"{nm:12s}",r)
ce=off['combat_events']
cmp('kills',[e for e in ce if e['type']=='player_death'],c['kills'],lambda e:(e['tick'],e.get('attacker'),e['victim'],e['weapon'],e['headshot']),lambda e:(e['tick'],e['attacker'],e['victim'],e['weapon'],e['headshot']))
cmp('hurt',[e for e in ce if e['type']=='player_hurt'],c['hurt'],lambda e:(e['tick'],e.get('attacker'),e.get('victim')),lambda e:(e['tick'],e['attacker'],e['victim']))
cmp('weapon_fire',[e for e in ce if e['type']=='weapon_fire'],c['fire'],lambda e:(e['tick'],e.get('attacker'),e['weapon'],e['silenced']),lambda e:(e['tick'],e['player'],e['weapon'].removeprefix('weapon_'),e['silenced']))
cmp('bomb',[e for e in off['objective_events'] if e['type'].startswith('bomb')],c['bomb'],lambda e:(e['type'],e['tick']),lambda e:(e['type'],e['tick']))
cmp('utility',off['utility_events'],c['util'],lambda e:(e['type'],e['tick']),lambda e:(e['type'],e['tick']))
R=[e['tick'] for e in off['objective_events'] if e['type']=='round_end']
print('round_end    oficial',len(R),'cs2p',len(c['rounds']),'casados',len(set(R)&{e['tick'] for e in c['rounds']}))
K=[e for e in ce if e['type']=='player_death']; idx={(e['tick'],e['victim']):e for e in c['kills']}
dv=[max(abs(x-y) for x,y in zip(k['victim_position'].values(), idx[(k['tick'],k['victim'])]['vpos'])) for k in K if 'victim_position' in k and idx[(k['tick'],k['victim'])]['vpos']]
print('kill victim_position: n',len(dv),'max|Δ|',max(dv) if dv else None)
pos={(e['tick'],e['player']):(e['x'],e['y'],e['z']) for e in off['position_snapshots']}; cp={(e['tick'],e['player']):e['p'] for e in c.get('positions',[])}
eq=sum(1 for k,v in pos.items() if cp.get(k) and tuple(cp[k])==v); print('positions iguais',eq,'/',len(pos))
eco={(e['tick'],e['player']):(e['balance'],e['total_cash_spent'],e['cash_spent_this_round']) for e in off['economy_snapshots']}; ce2={(e['tick'],e['player']):(e['money'],e['spent'],e['round_spent']) for e in c.get('economy',[])}
print('economy iguais',sum(1 for k,v in eco.items() if ce2.get(k)==v),'/',len(eco))
pl={p['steam_id'] for p in off['players']}; print('players iguais', pl=={p['steam_id'] for p in c['players']})
