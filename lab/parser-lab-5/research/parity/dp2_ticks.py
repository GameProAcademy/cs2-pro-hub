import json,sys,time
from demoparser2 import DemoParser
props=json.load(open('props90.json')); ticks=json.load(open('ticks4949.json'))
t=time.time(); p=DemoParser(sys.argv[1]); df=p.parse_ticks(props, ticks=ticks); el=time.time()-t
df=df.sort_values(['tick','steamid'])
out={'cols':list(df.columns),'rows':len(df),'sec':el}
recs=[]
for r in df.itertuples(index=False):
    recs.append([ (None if (isinstance(v,float) and v!=v) else (v.tolist() if hasattr(v,'tolist') else v)) for v in r])
out['data']=recs
json.dump(out,open('dp2_ticks.json','w'),default=str)
print(len(df), el, df.dtypes.value_counts().to_dict())
