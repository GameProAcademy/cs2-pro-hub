import json,collections,sys
off=json.load(open(sys.argv[2]))['hot']; c=json.load(open(sys.argv[1]))
def sub(nm,O,C,ko,kc):
    a=collections.Counter(map(ko,O)); b=collections.Counter(map(kc,C))
    print(f"{nm:12s} oficial={sum(a.values())} cs2p_total={sum(b.values())} oficial_contidos_no_cs2p={sum((a&b).values())} oficial_ausentes={sum((a-b).values())}")
ce=off['combat_events']
sub('kills',[e for e in ce if e['type']=='player_death'],c['kills'],lambda e:(e['tick'],e.get('attacker'),e['victim'],e['weapon'],e['headshot']),lambda e:(e['tick'],e['attacker'],e['victim'],e['weapon'],e['headshot']))
sub('hurt',[e for e in ce if e['type']=='player_hurt'],c['hurt'],lambda e:(e['tick'],e.get('attacker'),e.get('victim')),lambda e:(e['tick'],e['attacker'],e['victim']))
sub('weapon_fire',[e for e in ce if e['type']=='weapon_fire'],c['fire'],lambda e:(e['tick'],e.get('attacker'),e['weapon'],e['silenced']),lambda e:(e['tick'],e['player'],e['weapon'].removeprefix('weapon_'),e['silenced']))
sub('bomb',[e for e in off['objective_events'] if e['type'].startswith('bomb')],c['bomb'],lambda e:(e['type'],e['tick']),lambda e:(e['type'],e['tick']))
sub('utility',off['utility_events'],c['util'],lambda e:(e['type'],e['tick']),lambda e:(e['type'],e['tick']))
pos={(e['tick'],e['player']):(e['x'],e['y'],e['z']) for e in off['position_snapshots']}; cp={(e['tick'],e['player']):tuple(e['p']) if e['p'] else None for e in c['positions']}
print('positions iguais',sum(1 for k,v in pos.items() if cp.get(k)==v),'/',len(pos))
eco={(e['tick'],e['player']):(e['balance'],e['total_cash_spent'],e['cash_spent_this_round']) for e in off['economy_snapshots']}; ce2={(e['tick'],e['player']):(e['money'],e['spent'],e['round_spent']) for e in c['economy']}
print('economy iguais',sum(1 for k,v in eco.items() if ce2.get(k)==v),'/',len(eco))
print('players iguais',{p['steam_id'] for p in off['players']}=={p['steam_id'] for p in c['players']})
