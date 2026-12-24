#!/usr/bin/env python3
"""The match ownership rule lives in two functions; this gate keeps them one rule.

  public.owns_canonical_match(uuid)          "does the caller own this match?"
  private.caller_canonical_match_ids()       "which matches does the caller own?"

Reviewed text of each function: ownership/owns_canonical_match.sql and, for the second one,
docs/database/rls-owned-matches/01_apply.sql (applied to production on 2026-12-24; see APPLIED.md there).

Static part (always; also run by the unittest step of "Main required gates"):
  1. a migration that creates, alters, drops, grants or rewrites either function is red until it is listed
     in ownership/contract.json ("writers"); policies that only call them do not count;
  2. the pair is the last reviewed revision of the contract;
  3. every revision changes BOTH functions: a digest never repeats, so a one-sided change stays red
     even when somebody edits the contract;
  4. both read the same tables.
Database part (--database, disposable local PostgreSQL, superuser through PG* variables):
  5. both give the same answer for every caller and match of randomized worlds that contain every
     combination of owner / linked participant / own demo job.
Migrated part (--migrated DBURL, a disposable database built from every migration):
  6. the functions that the migrations really produce are the reviewed ones. This is what catches a
     rewrite at run time that the static part cannot read.

usage: ownership_gate.py [--database] [--self-test] [--migrated postgresql://...local...]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = ROOT / "supabase" / "migrations"
PROPOSAL = ROOT / "docs" / "database" / "rls-owned-matches"
HERE = Path(__file__).with_name("ownership")
CONTRACT = HERE / "contract.json"
OWNS, HELPER = "public.owns_canonical_match", "private.caller_canonical_match_ids"


class GateError(Exception):
    pass


def strip_comments(sql: str) -> str:
    return re.sub(r"/\*.*?\*/", " ", re.sub(r"--[^\n]*", " ", sql), flags=re.S)


def definitions(sql: str, name: str) -> list[str]:
    """Every CREATE FUNCTION statement of `name` in `sql`, dollar-quoted body included."""
    out = []
    head = re.compile(r"create\s+(?:or\s+replace\s+)?function\s+" + re.escape(name) + r"\s*\(", re.I)
    for m in head.finditer(sql):
        quote = re.search(r"\$[A-Za-z_]*\$", sql[m.start():])
        if not quote:
            raise GateError(f"{name}: CREATE FUNCTION without a dollar-quoted body")
        body = m.start() + quote.end()
        end = sql.find(quote.group(0), body)
        if end < 0:
            raise GateError(f"{name}: unterminated body")
        out.append(sql[m.start(): sql.index(";", end + len(quote.group(0))) + 1])
    return out


def digest(definition: str) -> str:
    """Comments, whitespace, letter case, OR REPLACE and the quote tag do not count. Everything else does."""
    text = re.sub(r"\$[A-Za-z_]*\$", "$$", strip_comments(definition)).lower()
    text = re.sub(r"create\s+or\s+replace", "create", text)
    text = re.sub(r"\s*([(),;=])\s*", r"\1", re.sub(r"\s+", " ", text)).replace(";$$", "$$")
    return hashlib.sha256(re.sub(r"\s*\$\$\s*", "$$", text).strip().encode()).hexdigest()


def writers(files: list[tuple[str, str]]) -> dict[str, set[str]]:
    """Migrations that touch one of the functions in any way other than calling it."""
    out: dict[str, set[str]] = {"owns": set(), "helper": set()}
    for where, sql in files:
        clean = strip_comments(sql)
        for key, name in (("owns", OWNS), ("helper", HELPER)):
            bare = re.escape(name.split(".")[1])
            clean1 = re.sub(r"\s+", " ", clean)
            defines = re.search(r"\bfunction (?:if exists )?(?:\w+\.)?" + bare + r"\b", clean1, re.I)
            # what is left after removing the calls, name(column) or name(); name(uuid) and quoted names are not calls
            rest = re.sub(r"(?<!')\b(?:\w+\.)?" + bare + r"\(\s*(?!uuid\b)[\w.]*\s*\)(?!')", " ", clean1, flags=re.I)
            if defines or re.search(r"\b" + bare + r"\b", rest, re.I):
                out[key].add(where)
    return out


def tables(definition: str) -> set[str]:
    return set(re.findall(r"\b(?:from|join)\s+([a-z_]+\.[a-z_]+)", strip_comments(definition), re.I))


def check(found: dict[str, str], contract: dict, touched: dict[str, set[str]] | None = None) -> list[str]:
    """Problems of the static part; empty when the pair is the reviewed one."""
    problems = []
    now = {"owns": digest(found[OWNS]), "helper": digest(found[HELPER])}
    revisions = contract.get("revisions") or []
    if not revisions:
        return ["contract.json has no revision"]
    last = revisions[-1]
    changed = [k for k in now if now[k] != last.get(k)]
    label = {"owns": OWNS, "helper": HELPER}
    if len(changed) == 1:
        other = "helper" if changed[0] == "owns" else "owns"
        problems.append(f"DIVERGENCE: {label[changed[0]]} changed and {label[other]} did not follow")
    elif changed:
        problems.append("both functions changed: prove them equal with --database, then append this revision to "
                        f"contract.json: {json.dumps(now)}")
    for key in now:
        seen = [r.get(key) for r in revisions]
        if len(set(seen)) != len(seen):
            problems.append(f"contract.json: a revision leaves {label[key]} unchanged; the rule must change in both functions")
    listed = contract.get("writers") or {}
    for key, files in (touched or {}).items():
        for where in sorted(files - set(listed.get(key, []))):
            problems.append(f"{where} touches {label[key]}: update the reviewed text of BOTH functions, then list the file in contract.json")
    a, b = tables(found[OWNS]), tables(found[HELPER])
    if a != b:
        problems.append(f"DIVERGENCE: the functions read different tables: {sorted(a ^ b)}")
    return problems


def only(path: Path, name: str) -> str:
    texts = definitions(path.read_text(encoding="utf-8"), name)
    if len(texts) != 1:
        raise GateError(f"{path.name}: expected exactly one definition of {name}, found {len(texts)}")
    return texts[0]


def load() -> dict[str, str]:
    return {OWNS: only(HERE / "owns_canonical_match.sql", OWNS), HELPER: only(PROPOSAL / "01_apply.sql", HELPER)}


def migrations() -> list[tuple[str, str]]:
    return [(p.name, p.read_text(encoding="utf-8")) for p in sorted(MIGRATIONS.glob("*.sql"))]


def source_md5(definition: str) -> str:
    """md5(prosrc), as PostgreSQL stores the body."""
    return hashlib.md5(re.search(r"\$(\w*)\$(.*)\$\1\$", definition, re.S).group(2).encode()).hexdigest()


# ---- database part ---------------------------------------------------------------------------------

DB = "ownership_gate"
WORLDS = r"""
CREATE SCHEMA gate;
CREATE TABLE gate.result(world int, callers int, matches int, compared bigint, owned bigint, different bigint, combos text[]);
DO $do$
DECLARE w int; u uuid; me uuid; owned uuid[]; listed uuid[]; allm uuid[]; r record;
        n bigint; o bigint; d bigint; combos text[]; k text;
BEGIN
  FOR w IN 1..40 LOOP
    TRUNCATE public.demo_jobs, public.round_events, public.round_players, public.match_rounds, public.match_participants, public.matches, public.player_profiles, public.profiles CASCADE;
    PERFORM setseed(w / 100.0);
    INSERT INTO public.profiles SELECT md5('u'||i)::uuid, 'active' FROM generate_series(1,12) i;
    INSERT INTO public.player_profiles SELECT md5('p'||i)::uuid, md5('u'||i)::uuid FROM generate_series(1,10) i;   -- users 11, 12 have no player
    INSERT INTO public.matches(id, player_id) SELECT md5('m'||i)::uuid, CASE WHEN random() < 0.85 THEN md5('p'||(1+floor(random()*10)))::uuid END FROM generate_series(1,40) i;
    INSERT INTO public.match_participants(match_id, participant_key, internal_player_id)
      SELECT md5('m'||i)::uuid, 'k'||j, CASE WHEN random() < 0.6 THEN md5('p'||(1+floor(random()*10)))::uuid END FROM generate_series(1,40) i, generate_series(1,5) j;
    INSERT INTO public.demo_jobs(user_id, match_id) SELECT md5('u'||(1+floor(random()*12)))::uuid, CASE WHEN random() < 0.8 THEN md5('m'||(1+floor(random()*40)))::uuid END FROM generate_series(1,160);
    SELECT array_agg(id) || md5('missing')::uuid || NULL::uuid INTO allm FROM public.matches;
    n := 0; o := 0; d := 0; combos := '{}';
    FOR u IN SELECT id FROM public.profiles UNION ALL SELECT md5('nobody')::uuid UNION ALL SELECT NULL LOOP
      PERFORM set_config('request.jwt.claims', CASE WHEN u IS NULL THEN '' ELSE json_build_object('sub',u,'role','authenticated')::text END, true);
      SELECT coalesce(array_agg(x),'{}') INTO listed FROM private.caller_canonical_match_ids() x;
      IF array_position(listed, NULL) IS NOT NULL THEN d := d + 1; END IF;
      FOR r IN SELECT m, public.owns_canonical_match(m) one, coalesce(m = ANY (listed), false) many FROM unnest(allm) m LOOP
        n := n + 1; IF r.one THEN o := o + 1; END IF;
        IF r.one IS DISTINCT FROM r.many THEN d := d + 1; END IF;
        k := (EXISTS (SELECT 1 FROM public.matches x JOIN public.player_profiles p ON p.id=x.player_id WHERE x.id=r.m AND p.user_id=u))::int::text
          || (EXISTS (SELECT 1 FROM public.match_participants x JOIN public.player_profiles p ON p.id=x.internal_player_id WHERE x.match_id=r.m AND p.user_id=u))::int::text
          || (EXISTS (SELECT 1 FROM public.demo_jobs j WHERE j.match_id=r.m AND j.user_id=u))::int::text;
        IF NOT k = ANY (combos) THEN combos := combos || k; END IF;
      END LOOP;
      -- ids listed that are not a match at all
      d := d + (SELECT count(*) FROM unnest(listed) x WHERE NOT x = ANY (array_remove(allm, NULL)));
    END LOOP;
    INSERT INTO gate.result VALUES (w, 14, cardinality(allm), n, o, d, combos);
  END LOOP;
END
$do$;
"""


def psql(db: str, sql: str) -> str:
    host = os.environ.get("PGHOST", "")
    if not (host.startswith("/") or host in ("localhost", "127.0.0.1")):
        raise GateError("the database part only runs on a local disposable server (PGHOST)")
    r = subprocess.run(["psql", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-d", db], input=sql, capture_output=True, text=True)
    if r.returncode:
        raise GateError("PostgreSQL refused: " + r.stderr.strip()[:400])
    return r.stdout.strip()


def compare_in_database(found: dict[str, str]) -> dict[str, int]:
    schema = (PROPOSAL / "lab" / "00_schema.sql").read_text(encoding="utf-8")
    if psql("postgres", "select count(*) from pg_roles where rolname='authenticated'") == "1":
        schema = re.sub(r"^CREATE ROLE.*$", "", schema, flags=re.M)
    psql("postgres", f"drop database if exists {DB};")
    psql("postgres", f"create database {DB};")
    try:
        psql(DB, schema)
        replace = lambda t: re.sub(r"^create\s+(?:or\s+replace\s+)?function", "CREATE OR REPLACE FUNCTION", t, flags=re.I)
        psql(DB, "SET ROLE postgres;\n" + replace(found[OWNS]) + "\n" + replace(found[HELPER]))
        psql(DB, WORLDS)
        row = psql(DB, "select sum(compared), sum(owned), sum(different), (select count(distinct c) from gate.result, unnest(combos) c), count(*) from gate.result").split("|")
    finally:
        psql("postgres", f"drop database if exists {DB};")
    out = dict(zip(("compared", "owned", "different", "combos", "worlds"), map(int, row)))
    if out["combos"] != 8 or not out["owned"]:
        raise GateError(f"the randomized worlds do not cover every ownership combination: {out}")
    return out


def compare_migrated(found: dict[str, str], url: str) -> list[str]:
    if not re.match(r"postgres(ql)?://[^@/]*@(127\.0\.0\.1|localhost)[:/]", url):
        raise GateError("--migrated only accepts a local disposable database")
    sql = ("select n.nspname||'.'||p.proname, md5(p.prosrc), p.prosecdef, p.provolatile::text, coalesce(p.proconfig::text,''), pg_get_userbyid(p.proowner) "
           "from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname in ('owns_canonical_match','caller_canonical_match_ids') order by 1")
    r = subprocess.run(["psql", url, "-X", "-q", "-At", "-c", sql], capture_output=True, text=True)
    if r.returncode:
        raise GateError("migrated database: " + r.stderr.strip()[:300])
    rows = {l.split("|")[0]: l.split("|")[1:] for l in r.stdout.splitlines()}
    problems = []
    for name in (OWNS, HELPER):
        got = rows.get(name)
        if got is None and name == HELPER:
            print(f"migrated database: {HELPER} absent (production has it since 2026-12-24; these migrations do not)"); continue
        want = [source_md5(found[name]), "t", "s", '{"search_path=\\"\\""}', "postgres"]
        print(f"migrated database: {name} {got}")
        if got != want:
            problems.append(f"DIVERGENCE: the migrations produce another {name} than the reviewed text: {got} instead of {want}")
    return problems


# ---- self-test: changes the gate must refuse ---------------------------------------------------------

def mutations(found: dict[str, str]):
    """(name, owns, helper, caught by the static part alone)"""
    o, h = found[OWNS], found[HELPER]

    i = o.index("OR EXISTS (\n    -- D19")
    jobs_o = o[:i].rstrip() + ";\n" + o[o.index("$function$;", i):]
    jobs_h = re.sub(r"UNION\s+SELECT j\.match_id.*?(?=\n\$function\$)", "", h, flags=re.S)
    part_h = re.sub(r"UNION\s+SELECT mp\.match_id.*?(?=UNION)", "", h, count=1, flags=re.S)
    yield "owns_canonical_match loses the demo job branch, helper does not follow", jobs_o, h
    yield "helper loses the demo job branch, owns_canonical_match does not follow", o, jobs_h
    yield "helper loses the participant branch", o, part_h
    yield "helper lists the matches of every player", o, h.replace("WHERE p.user_id = (SELECT auth.uid())", "", 1)
    yield "helper keeps only processed jobs of 30 days", o, h.replace("AND j.match_id IS NOT NULL", "AND j.match_id IS NOT NULL AND j.created_at < now() - interval '30 days'")
    yield "owns_canonical_match starts to accept any job of the match", o.replace("AND j.user_id = auth.uid()", ""), h
    yield "both change, in different ways", jobs_o, part_h


def self_test(found: dict[str, str], contract: dict, database: bool) -> int:
    bad = 0
    for name, o, h in mutations(found):
        changed = {OWNS: o, HELPER: h}
        if (o, h) == (found[OWNS], found[HELPER]):
            print(f"SELF-TEST BROKEN: the mutation changed nothing: {name}"); bad += 1; continue
        static = check(changed, contract)
        # somebody "fixes" the red check by editing the contract instead of the other function
        edited = {"revisions": contract["revisions"] + [{"owns": digest(o), "helper": digest(h)}]}
        forced = check(changed, edited)
        behaviour = compare_in_database(changed)["different"] if database else None
        ok = bool(static) and (bool(forced) or not database or behaviour > 0) and (behaviour is None or behaviour > 0)
        bad += not ok
        print(f"{'PASS' if ok else 'FAIL'} refused: {name} — static: {'red' if static else 'GREEN'}; contract edited: "
              f"{'red' if forced else 'green'}; answers that differ: {'not run' if behaviour is None else behaviour}")
    return bad


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--database", action="store_true"); ap.add_argument("--self-test", action="store_true")
    ap.add_argument("--migrated", metavar="DBURL")
    a = ap.parse_args()
    try:
        found, contract = load(), json.loads(CONTRACT.read_text(encoding="utf-8"))
        for name in (OWNS, HELPER):
            print(f"{name}: digest {digest(found[name])[:16]}, md5(prosrc) {source_md5(found[name])}")
        problems = check(found, contract, writers(migrations()))
        if a.migrated:
            problems += compare_migrated(found, a.migrated)
        if a.database:
            res = compare_in_database(found)
            print(f"database: {res['worlds']} random worlds, {res['compared']} answers compared, {res['owned']} owned, {res['different']} different")
            if res["different"]:
                problems.append(f"DIVERGENCE: {res['different']} different answers")
        if a.self_test and self_test(found, contract, a.database):
            problems.append("the gate missed a divergence it must refuse")
    except GateError as e:
        problems = [str(e)]
    for p in problems:
        print(f"::error title=Match ownership rule::{p}")
    print("OWNERSHIP GATE: " + ("BLOCKED" if problems else "PASS"))
    return bool(problems)


if __name__ == "__main__":
    sys.exit(main())
