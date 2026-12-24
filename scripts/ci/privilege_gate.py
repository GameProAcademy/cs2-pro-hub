#!/usr/bin/env python3
"""Rights of the API roles (anon, authenticated, PUBLIC) that RLS does not filter.

  privilege_gate.py                       new migrations and supabase/config.toml, no database
  privilege_gate.py --database URL        also the catalog of a DISPOSABLE migrated database, and a new table in it
  privilege_gate.py --database URL --self-test   also proves that each dangerous change turns the gate red
  privilege_gate.py --print-sql           the read-only catalog check, to run by hand after an application

Contract and known exceptions: scripts/ci/privileges/contract.json.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERE = ROOT / "scripts/ci/privileges"
MIGRATIONS = ROOT / "supabase/migrations"
API = r"(?:anon|authenticated|public)"
LOCAL = re.compile(r"^postgres(?:ql)?://[^@/]*@?(?:127\.0\.0\.1|localhost)(?::\d+)?/")
STATEMENT = re.compile(r"\bGRANT\s+(?!OPTION\b)(?P<what>[^;]*?)\s+TO\s+(?P<who>[^;']*)", re.I | re.S)


def contract() -> dict:
    return json.loads((HERE / "contract.json").read_text())


def strip_comments(sql: str) -> str:
    return re.sub(r"/\*.*?\*/", " ", re.sub(r"--[^\n]*", " ", sql), flags=re.S)


def scan_sql(sql: str) -> list[str]:
    """Dangerous grants in one migration. Text inside dynamic SQL is read too."""
    found = []
    text = strip_comments(sql)
    for m in STATEMENT.finditer(text):
        what, who = " ".join(m["what"].split()), " ".join(m["who"].split())
        if not re.search(rf'(?<![\w.])"?{API}"?(?![\w.])', who, re.I):
            continue
        short = f"GRANT {what} TO {who}"[:160]
        before = text[: m.start()].rsplit(";", 1)[-1]
        if re.search(r"\bALTER\s+DEFAULT\s+PRIVILEGES\b", before, re.I):
            found.append(f"default privileges for an API role: {short}")
            continue
        on = re.split(r"\bON\b", what, maxsplit=1, flags=re.I)
        if len(on) == 1:
            found.append(f"role membership for an API role: {short}")
            continue
        rights, target = on
        if re.search(r"\bWITH\s+GRANT\s+OPTION\b", who, re.I):
            found.append(f"grant option for an API role: {short}")
        if re.match(r"\s*SCHEMA\b", target, re.I):
            found.append(f"schema opened to an API role: {short}")
        elif re.match(r"\s*(?:ALL\s+)?(?:FUNCTION|PROCEDURE|ROUTINE|SEQUENCE|TYPE|DOMAIN|LANGUAGE|DATABASE|FOREIGN|LARGE|PARAMETER|TABLESPACE)", target, re.I):
            continue
        elif re.search(r"\b(?:ALL|TRUNCATE|REFERENCES|TRIGGER|MAINTAIN)\b", rights, re.I):
            found.append(f"right that RLS does not filter: {short}")
    return found


def scan_config(toml: str, exposed: list[str]) -> list[str]:
    m = re.search(r"^\s*schemas\s*=\s*\[([^\]]*)\]", strip_hash(toml), re.M)
    extra = sorted(set(re.findall(r"[\"']([^\"']+)[\"']", m[1])) - set(exposed)) if m else []
    return [f"supabase/config.toml exposes schema {s} in the API" for s in extra]


def strip_hash(toml: str) -> str:
    return re.sub(r"^\s*#[^\n]*", "", toml, flags=re.M)


def static_check(migrations: Path = MIGRATIONS, config: Path = ROOT / "supabase/config.toml") -> list[str]:
    c = contract()
    out = []
    for f in sorted(migrations.glob("*.sql")):
        if f.name[:14] >= c["static_from"]:
            out += [f"{f.name}: {p}" for p in scan_sql(f.read_text())]
    if config.exists():
        out += scan_config(config.read_text(), c["exposed_schemas"])
    return out


def check_sql(before: str = "", exceptions: str = "exact") -> str:
    body = (HERE / "check.sql").read_text().rstrip().rstrip(";")
    for name, value in (("contract", json.dumps(contract())), ("exceptions", exceptions)):
        body = body.replace(f":'{name}'", "'" + value.replace("'", "''") + "'")
    return f"BEGIN;\n{before}\n{body};\nROLLBACK;"


def psql(url: str, sql: str) -> list[str]:
    if not LOCAL.match(url):
        raise SystemExit("refused: only a disposable database on this machine")
    r = subprocess.run(["psql", url, "-X", "-q", "-At", "-F", " | ", "-v", "ON_ERROR_STOP=1"], input=sql, text=True, capture_output=True)
    if r.returncode:
        raise RuntimeError(r.stderr.strip())
    return [x for x in r.stdout.splitlines() if x]


# a table created the way a migration does it, by postgres
NEW_TABLE = """BEGIN; CREATE TABLE public.zz_privilege_probe (id int);
SELECT r || ' ' || p FROM unnest(ARRAY['anon','authenticated']) r, unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
 WHERE has_table_privilege(r, 'public.zz_privilege_probe', p)
UNION ALL SELECT 'service_role lost ' || p FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) p
 WHERE NOT has_table_privilege('service_role', 'public.zz_privilege_probe', p); ROLLBACK;"""

FN = "CREATE FUNCTION public.zz_f() RETURNS void LANGUAGE plpgsql {sec} AS $f$ BEGIN {body} END $f$; GRANT EXECUTE ON FUNCTION public.zz_f() TO authenticated;"
SABOTAGE = {
    "TRUNCATE on an entitlement table to authenticated": ("GRANT TRUNCATE ON public.gamepro_entitlements TO authenticated;", "table right | public.gamepro_entitlements"),
    "TRUNCATE to anon": ("GRANT TRUNCATE ON public.player_goal_notes TO anon;", "table right | public.player_goal_notes"),
    "ALL to PUBLIC": ("GRANT ALL ON public.matches TO PUBLIC;", "table right | public.matches"),
    "TRIGGER to authenticated": ("GRANT TRIGGER ON public.death_feedback TO authenticated;", "table right | public.death_feedback"),
    "REFERENCES on one column": ("GRANT REFERENCES (user_id) ON public.death_feedback TO authenticated;", "table right | public.death_feedback"),
    "MAINTAIN on a table that did not have it": ("GRANT MAINTAIN ON public.death_feedback TO authenticated;", "MAINTAIN on another table"),
    "a new table with ALL": ("CREATE TABLE public.zz (id int); GRANT ALL ON public.zz TO authenticated;", "table right | public.zz"),
    "default rights reopened": ("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO authenticated;", "default rights on new tables"),
    "default rights reopened for PUBLIC in every schema": ("ALTER DEFAULT PRIVILEGES GRANT TRUNCATE ON TABLES TO PUBLIC;", "default rights on new tables"),
    "SECURITY DEFINER function that truncates": (FN.format(sec="SECURITY DEFINER", body="TRUNCATE public.gamepro_entitlements;"), "function contains TRUNCATE"),
    "function that runs SQL built at run time": (FN.format(sec="", body="EXECUTE current_setting('x.y');"), "function runs SQL built at run time"),
    "function that calls schema net": (FN.format(sec="SECURITY DEFINER", body="PERFORM net.http_get('http://127.0.0.1');"), "function reaches schema net"),
}


def database_check(url: str) -> list[str]:
    return psql(url, check_sql()) + [f"new table | {x}" for x in psql(url, NEW_TABLE)]


def self_test(url: str) -> list[str]:
    missed = []
    for name, (sql, expected) in SABOTAGE.items():
        hit = [x for x in psql(url, check_sql(sql)) if expected in x]
        print(f"{'PASS' if hit else 'FAIL'} refused: {name} — {hit[0] if hit else 'NOT DETECTED'}")
        if not hit:
            missed.append(f"self-test: not detected: {name}")
    return missed


def main() -> int:
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--database")
    a.add_argument("--self-test", action="store_true")
    a.add_argument("--print-sql", action="store_true")
    o = a.parse_args()
    if o.print_sql:
        print(check_sql(exceptions="any").replace("BEGIN;", "BEGIN READ ONLY;", 1))
        return 0
    problems = static_check()
    if o.database:
        problems += database_check(o.database)
        if o.self_test:
            problems += self_test(o.database)
    for p in problems:
        print(f"PROBLEM {p}")
    print(f"PRIVILEGE GATE: {'FAIL' if problems else 'PASS'} ({'new migrations, configuration and database' if o.database else 'new migrations and configuration'})")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
