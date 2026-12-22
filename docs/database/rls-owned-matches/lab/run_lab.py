#!/usr/bin/env python3
"""Isolated RLS lab: authorization matrix, output equality, evaluation counts, plans, latency.

usage: run_lab.py <socket dir> <port> <out dir>
Authorization runs on eq_old / eq_new (same 120 matches, 320 shots each, so that full scans under the
old policy finish); counts, buffers and latency run on lab_* (3198 shots each, production average).
Databases: lab_old (production policies), lab_new (01_apply.sql), lab_wrap (function only wrapped in
SELECT, still taking the row's match_id), all physical copies of the same seeded database.
"""
import json, re, statistics, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

HOST, PORT, OUT = sys.argv[1:4]
OLD, NEW, WRAP, EQ_OLD, EQ_NEW = "lab_old", "lab_new", "lab_wrap", "eq_old", "eq_new"


def psql(db, sql, user="supabase_admin", check=True):
    r = subprocess.run(["psql", "-X", "-q", "-At", "-h", HOST, "-p", PORT, "-U", user, "-d", db, "-v",
                        "ON_ERROR_STOP=1" if check else "ON_ERROR_STOP=0"], input=sql, capture_output=True, text=True)
    if check and r.returncode:
        raise SystemExit(f"{db}: {r.stderr}\n{sql[:600]}")
    return (r.stdout + ("" if check else r.stderr)).strip()


personas = json.loads(psql(OLD, "select json_object_agg(name, json_build_object('uid',uid,'sid',sid)) from lab.persona"))
M = json.loads(psql(OLD, "select json_object_agg(i, id) from lab.m"))
ALL = set(range(1, 121))


def claims(name, role="authenticated"):
    p = personas[name]
    c = {"sub": p["uid"], "role": role}
    if p["sid"]:
        c["session_id"] = p["sid"]
    return json.dumps(c)


def as_user(cl, body, role="authenticated"):
    """Same shape as a PostgREST request: login role authenticator, SET LOCAL ROLE, local claims."""
    return (f"begin; set local role {role}; "
            f"select set_config('request.jwt.claims', $c${cl}$c$, true) \\g /dev/null\n{body}\ncommit;")


def pairs(idx, keys=(1,)):
    return json.dumps([{"m": M[str(i)], "k": f"S{i}_{k}"} for i in idx for k in keys])


# Expected matches, written by hand from the rules (NOT derived from either policy).
# events/players need access 'full'; participants/matches accept 'full' or 'reactivation'.
own = {"owner_1": {78}, "owner_3": {75, 76, 77}, "owner_14": set(range(61, 75)), "owner_60": set(range(1, 61)),
       "shared_participant": {61, 92}, "shared_job": {62, 93}, "shared_all": {79}, "admin": set(), "admin_master": set(),
       "admin_owner": {80}, "no_access": set(), "no_player_profile": set(), "mfa_totp_ok": {84}, "mfa_totp_unverified": {85},
       "mfa_email_ok": {87}}
STAFF = {"admin", "admin_master", "admin_owner"}
BLOCKED = ["inactive_other", "admin_inactive", "mfa_totp_pending", "mfa_email_pending", "admin_mfa_pending", "session_expired",
           "session_missing", "session_of_other", "no_session_claim", "participant_mfa_pending"]
exp = {n: dict(ev=ALL if n in STAFF else s, rp=s, mp=s, mr=ALL if n in STAFF else s, mt=ALL if n in STAFF else s) for n, s in own.items()}
exp |= {n: dict(ev=set(), rp=set(), mp=set(), mr=set(), mt=set()) for n in BLOCKED}
exp["inactive_inactivity"] = dict(ev=set(), rp=set(), mp={81}, mr=set(), mt={81})
assert set(exp) == set(personas), set(personas) ^ set(exp)

DIG = ("select '{k}', coalesce(sum(n),0), md5(coalesce(string_agg(d, '' order by i),'')), coalesce(json_agg(i order by i)::text,'[]') from "
       "(select m.i, count(*) n, md5(string_agg(md5(t::text), '' order by t.id)) d from {t} t join lab.m m on m.id = t.{c} group by m.i) z;")
TABLES = dict(ev=("public.round_events", "match_id"), rp=("public.round_players", "match_id"),
              mp=("public.match_participants", "match_id"), mr=("public.match_rounds", "match_id"),
              mt=("public.matches", "id"))
FN = ("select '{l}', count(*), md5(coalesce(string_agg(t::text, '|' order by t::text collate \"C\"),'')) "
      "from {q} t;")
many, multi = pairs(sorted(ALL), (1, 2)), pairs(range(55, 97), (1, 2, 3, 7))  # both capped at 200 pairs by the function
CALLS = [("own60", pairs(range(1, 61))), ("own14", pairs(range(61, 75))), ("own3", pairs(range(75, 78))), ("shared", pairs([61, 62, 79, 92, 93], (1, 2, 3))),
         ("mix_users", multi), ("all_matches", many), ("inactive_etc", pairs(range(78, 97))), ("duplicated", pairs([75, 75, 61, 61])),
         ("empty", "[]"), ("not_array", '{"m":1}'), ("missing_keys", '[{"m":"%s"},{"k":"S1_1"}]' % M["1"]),
         ("wrong_key", json.dumps([{"m": M["75"], "k": "S1_1"}])), ("unknown_match", '[{"m":"00000000-0000-0000-0000-000000000000","k":"S1_1"}]')]


def call(f, p):
    if f != "match_result_inputs":
        return f"public.{f}($p${p}$p$::jsonb)"
    v = json.loads(p) if p.startswith("[") else []
    ids = ",".join(sorted({x["m"] for x in v if "m" in x}))
    pl = ",".join(ALL_PLAYERS)  # every player id: the function itself does not check them, RLS does
    return f"public.{f}('{{{ids}}}'::uuid[], '{{{pl}}}'::uuid[])"


ALL_PLAYERS = psql(EQ_OLD, "select id from public.player_profiles where user_id in (select uid from lab.persona)").splitlines()
FNS = ("arsenal_usage_rows", "arsenal_kill_rows", "match_result_inputs")


def probe(cl, role="authenticated"):
    body = "\n".join(DIG.format(k=k, t=t, c=c) for k, (t, c) in TABLES.items())
    body += "\n".join(FN.format(l=f"{f}:{l}", q=call(f, p)) for f in FNS for l, p in CALLS)
    return as_user(cl, body, role)


rep, bad, checks = [], 0, 0


def log(s=""):
    print(s, flush=True)
    rep.append(s)


log("## Authorization matrix (old policy | new policy | hand-written expectation)\n")
log("| Persona | events | players | participants | rounds | matches | expected | old = expected | new = expected | rows + functions identical |")
log("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
with ThreadPoolExecutor(2) as ex:
    outs = list(ex.map(lambda x: psql(x[1], probe(claims(x[0])), "authenticator"), [(n, d) for n in personas for d in (EQ_OLD, EQ_NEW)]))
for q, n in enumerate(personas):
    a, b = outs[2 * q], outs[2 * q + 1]
    def seen(o):
        return {l.split("|")[0]: (int(l.split("|")[1]), set(json.loads(l.split("|")[3]))) for l in o.splitlines()[:5]}
    sa, sb = seen(a), seen(b)
    oke, okn = (all(s[k][1] == exp[n][k] for k in TABLES) for s in (sa, sb))
    same = a == b
    assert len(a.splitlines()) == 5 + 3 * len(CALLS)
    checks += 3
    bad += (not oke) + (not okn) + (not same)
    log(f"| {n} | " + " | ".join(str(sb[k][0]) for k in TABLES) + f" | {'/'.join(str(len(exp[n][k])) for k in TABLES)} matches | "
        f"{'PASS' if oke else 'FAIL'} | {'PASS' if okn else 'FAIL'} | {'PASS' if same else 'FAIL'} |")

log("\n## Other callers and state changes\n")


def cmp(label, sql, user="authenticator", want=None):
    global bad, checks
    a, b = (psql(d, sql, user, check=False) for d in (EQ_OLD, EQ_NEW))
    ok = a == b and (want is None or want(b))
    checks += 1
    bad += not ok
    log(f"- {'PASS' if ok else 'FAIL'} — {label}: `{b.splitlines()[0][:110] if b else '(empty)'}`")


cnt = "select count(*) from public.round_events;"
cmp("anon cannot read round_events", as_user("{}", cnt, "anon"), want=lambda o: "permission denied" in o)
cmp("authenticated without claims", as_user("", cnt), want=lambda o: o == "0")
cmp("sub claim of an unknown user", as_user('{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', cnt), want=lambda o: o == "0")
cmp("service_role unchanged (bypasses RLS before and after)", as_user('{"role":"service_role"}', cnt, "service_role"), want=lambda o: o == psql(EQ_OLD, cnt))
ins = "insert into public.round_events(match_id,round_number,event_type) values ('%s',1,'x');" % M["75"]
cmp("owner still cannot write events", as_user(claims("owner_3"), ins), want=lambda o: "permission denied" in o)
p3 = pairs([75, 76, 77, 78])
one = "execute q($p$%s$p$);" % p3
sw = "set plan_cache_mode=%s; prepare q(jsonb) as select count(*) from public.arsenal_usage_rows($1);prepare e as select count(distinct match_id) from public.round_events where event_type='kill';begin; set local role authenticated;"
for mode in ("force_generic_plan", "force_custom_plan"):
    s = sw % mode
    for who in ("owner_3", "owner_1", "mfa_totp_pending", "admin", "no_access", "owner_3"):
        s += f"\nselect set_config('request.jwt.claims', $c${claims(who)}$c$, true) \\g /dev/null\n{one}\nexecute e;"
    cmp(f"same prepared statements, 6 identities in one transaction ({mode})", s + "commit;", want=lambda o: o.split("\n")[1::2] == ["3", "1", "0", "120", "0", "3"])
chg = (f"begin; select set_config('request.jwt.claims', $c${claims('no_access')}$c$, true) \\g /dev/null\n"
       f"set local role authenticated; select count(distinct match_id) from public.round_events; reset role;"
       f"insert into public.demo_jobs(user_id,match_id) values ('{personas['no_access']['uid']}','{M['100']}');"
       f"set local role authenticated; select count(distinct match_id) from public.round_events; reset role;"
       f"delete from public.demo_jobs where user_id='{personas['no_access']['uid']}';"
       f"set local role authenticated; select count(distinct match_id) from public.round_events; rollback;")
cmp("access follows ownership granted and removed inside the transaction (0,1,0)", chg, "supabase_admin", want=lambda o: o.split() == ["0", "1", "0"])
r = psql(EQ_NEW, as_user(claims("mfa_totp_pending"), "select * from private.caller_canonical_match_ids();"), "authenticator", check=False)
ok = "permission denied for schema private" in r
checks += 1; bad += not ok
log(f"- {'PASS' if ok else 'FAIL'} — new function cannot be called directly by authenticated: `{r.splitlines()[0]}`")

log("\n## Evaluations of authorization functions per call (pg_stat_user_functions, track_functions=all)\n")
log("| Caller / matches in the call | Function | Policy | owns_canonical_match | is_staff | caller_canonical_match_ids | caller_account_access | shared buffers | rows |")
log("| --- | --- | --- | --- | --- | --- | --- | --- | --- |")
SC = [("owner_3", range(75, 78)), ("owner_14", range(61, 75)), ("owner_60", range(1, 61)), ("no_access", range(1, 61)), ("admin", range(1, 61))]
NAMES = {OLD: "production", WRAP: "wrapped in SELECT", NEW: "proposal"}
for who, idx in SC:
    for f in FNS:
        for d in (OLD, WRAP, NEW):
            q = call(f, pairs(idx))
            psql(d, "select pg_stat_reset()")
            o = psql(d, "set track_functions='all';" + as_user(claims(who), f"explain (analyze, buffers, format json) select * from {q};"))
            pl = json.loads(o)[0]["Plan"]
            c = dict(l.split("|") for l in psql(d, "select pg_sleep(0.3) \\g /dev/null\nselect funcname, calls from pg_stat_user_functions").splitlines())
            log(f"| {who} / {len(list(idx))} | {f} | {NAMES[d]} | " + " | ".join(c.get(k, "0") for k in
                ("owns_canonical_match", "is_staff", "caller_canonical_match_ids", "caller_account_access"))
                + f" | {pl['Shared Hit Blocks'] + pl['Shared Read Blocks']} | {pl['Actual Rows']:.0f} |")

log("\n## Latency (ms), warm cache, one session, order alternated between databases\n")
log("| Caller / matches | Function | n | production p50 / p95 | proposal p50 / p95 | p50 ratio |")
log("| --- | --- | --- | --- | --- | --- |")


def lat(d, who, f, idx, n):
    q = f"explain (analyze, timing off, summary on, format json) select * from {call(f, pairs(idx))};"
    o = psql(d, as_user(claims(who), q * (n + 1)), "authenticator")
    return [float(x) for x in re.findall(r'"Execution Time": ([\d.]+)', o)][1:]


pct = lambda v, p: sorted(v)[min(len(v) - 1, int(round(p * (len(v) - 1))))]
for who, idx in SC:
    for f in FNS:
        t = {OLD: [], NEW: []}
        for rnd in range(4):
            for d in ((OLD, NEW) if rnd % 2 else (NEW, OLD)):
                t[d] += lat(d, who, f, idx, 5)
        a, b = t[OLD], t[NEW]
        log(f"| {who} / {len(list(idx))} | {f} | {len(a)} | {statistics.median(a):.1f} / {pct(a,.95):.1f} | {statistics.median(b):.1f} / {pct(b,.95):.1f} | {statistics.median(a)/statistics.median(b):.1f}x |")

log(f"\nChecks: {checks}, failures: {bad}")
open(f"{OUT}/RESULTS.md", "w").write("# Lab results (generated by run_lab.py)\n\n" + psql(OLD, "select version()") + "\n\n" + "\n".join(rep) + "\n")
sys.exit(bool(bad))
