#!/usr/bin/env python3
"""Generate R5.8.35 — re-pin the attestation recorder and the provenance assertion to the GamePro Ops parser.

The CS2 PRO cutover moved the demo parser off the Lovable-era Railway project (aa2176ec…) to the GamePro
Ops project (7307eceb…), service daa98665… behind parser.gamepro.network. The worker tree is unchanged
(git tree df89b1f5 at cccdacc, d474bcd and 158c9d6), but the Railway project, service, environment,
deployment, build commit and two critical blobs (worker.py, settings.py) differ from R5.8.34.

Every pin is replaced in its exact SQL context, and each context must occur exactly once. The start bodies are
the R5.8.34 targets as read back from the managed database (docs/reference/r5_8_35/start_*.prosrc;
md5 dc84c457… and 15c15e43…).

Usage:
  r5_8_35.py generate OUT_MIGRATION.sql OUT_ROLLBACK.sql
"""
from __future__ import annotations

import hashlib
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REF = ROOT / "docs/reference/r5_8_35"
LABEL = "R5_8_35"

SEMANTIC_OLD, SEMANTIC_NEW = "d8d768802cebb1773fec82451e33229ba9ed2f0c", "cccdacc76888f1bbae076f86da1a353ebcf04ff5"
BUILD_OLD, BUILD_NEW = "d8d768802cebb1773fec82451e33229ba9ed2f0c", "158c9d64c2fd6813094c9805e71b416416ade76d"
DEPLOYMENT_OLD, DEPLOYMENT_NEW = "5808f41e-e9e2-447a-967e-6973aebcc3a1", "557fe0a4-50cc-4d34-874a-0cde994a0116"
PROJECT_OLD, PROJECT_NEW = "aa2176ec-0e35-45f0-8cfa-9f8c0707dca4", "7307eceb-00dc-4b8f-b000-f2779215320e"
SERVICE_OLD, SERVICE_NEW = "706fa246-a263-484f-a986-c74516be862b", "daa98665-d600-4c1d-b455-7ab71ee3981c"
ENVIRONMENT_OLD, ENVIRONMENT_NEW = "2385d707-795d-4e32-a00b-0afaba0a9b7e", "d6810adb-47df-42b9-938e-818cb7f82c3c"
WORKER_OLD, WORKER_NEW = "23a5f8624955181ad9033221cfae00138c7228dc", "a360d895a33f8c8d65e048f27685c98fcc20ec37"
SETTINGS_OLD, SETTINGS_NEW = "8bcadce307bb39895965fa7583fc272e2763b39d", "12d861a46c71c37329f898daadc78bbcb4f724b2"
WORKFLOW_SOURCE_SHA = "f5e8ffb19d03dca410591f8d2fd38dc47a3ca485"
WORKER_TREE = "df89b1f57bb4503bbe8a6cbc1f976a9852a15908"

RECORDER = "public.record_parser_runtime_attestation(text,jsonb,text,text,jsonb,timestamptz,text)"
ASSERTION = "public.assert_verified_parser_provenance(uuid)"
START_MD5 = {RECORDER: "dc84c4578c4d3ba163cbee98ef573285", ASSERTION: "15c15e439125ef320684d859e6cdf353"}
START_FILE = {
    RECORDER: REF / "start_record_parser_runtime_attestation.prosrc",
    ASSERTION: REF / "start_assert_verified_parser_provenance.prosrc",
}
WORKER_DIR = "services/cs2-demo-parser"


def _pairs() -> dict[str, list[tuple[str, str, str]]]:
    recorder = [
        ("_payload->>'git_commit'<>'{}'", SEMANTIC_OLD, SEMANTIC_NEW),
        ("_payload->>'deployment_id'<>'{}'", DEPLOYMENT_OLD, DEPLOYMENT_NEW),
        ("_payload->>'railway_project_id'<>'{}'", PROJECT_OLD, PROJECT_NEW),
        ("_payload->>'railway_service_id'<>'{}'", SERVICE_OLD, SERVICE_NEW),
        ("_payload->>'railway_environment_id'<>'{}'", ENVIRONMENT_OLD, ENVIRONMENT_NEW),
        ("_payload->>'semantic_revision'<>'git:{}'", SEMANTIC_OLD, SEMANTIC_NEW),
        ("_payload->>'build_revision'<>'git:{}'", BUILD_OLD, BUILD_NEW),
        ("'deployment_evidence'->>'source_commit'<>'{}'", BUILD_OLD, BUILD_NEW),
        (f"_critical_hashes->'{WORKER_DIR}/worker.py'->>'observed'<>'{{}}'", WORKER_OLD, WORKER_NEW),
        (f"_critical_hashes->'{WORKER_DIR}/settings.py'->>'observed'<>'{{}}'", SETTINGS_OLD, SETTINGS_NEW),
    ]
    assertion = [
        ("_p.deployment_id<>'{}'", DEPLOYMENT_OLD, DEPLOYMENT_NEW),
        # deployment_commit holds the payload's git_commit (the semantic commit), as the recorder writes it.
        ("_p.deployment_commit<>'{}'", SEMANTIC_OLD, SEMANTIC_NEW),
        ("_p.semantic_revision<>'git:{}'", SEMANTIC_OLD, SEMANTIC_NEW),
        ("_p.build_revision<>'git:{}'", BUILD_OLD, BUILD_NEW),
    ]
    return {RECORDER: recorder, ASSERTION: assertion}


def substitutions(function: str) -> list[tuple[str, str]]:
    return [(template.format(old), template.format(new)) for template, old, new in _pairs()[function]]


def _md5(text: str) -> str:
    return hashlib.md5(text.encode()).hexdigest()


def start_body(function: str) -> str:
    body = START_FILE[function].read_text(encoding="utf-8")
    if _md5(body) != START_MD5[function]:
        raise SystemExit(f"{LABEL}_START_BODY_MD5:{function}")
    return body


def target_body(function: str) -> str:
    body = start_body(function)
    for old, new in substitutions(function):
        if body.count(old) != 1 or new in body:
            raise SystemExit(f"{LABEL}_FRAGMENT_COUNT:{old[:70]}")
        body = body.replace(old, new)
    for stale in (DEPLOYMENT_OLD, PROJECT_OLD, SERVICE_OLD, ENVIRONMENT_OLD, WORKER_OLD, SETTINGS_OLD, SEMANTIC_OLD):
        if stale in body:
            raise SystemExit(f"{LABEL}_OLD_PIN_REMAINS:{stale}")
    return body


def target_md5(function: str) -> str:
    return _md5(target_body(function))


def _lit(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def _array(values: list[str]) -> str:
    return "ARRAY[" + ", ".join(_lit(v) for v in values) + "]::text[]"


COMMENTS = {
    RECORDER: (
        f"R5.8.35 re-pinned recorder: GamePro Ops parser (Railway project {PROJECT_NEW}, service {SERVICE_NEW}, "
        f"environment {ENVIRONMENT_NEW}), deployment {DEPLOYMENT_NEW}, demoparser2 0.42.2, semantic git:{SEMANTIC_NEW}, "
        f"build git:{BUILD_NEW} (worker tree {WORKER_TREE}), worker.py blob {WORKER_NEW}, settings.py blob "
        f"{SETTINGS_NEW}, approved workflow blob {WORKFLOW_SOURCE_SHA}."),
    ASSERTION: (
        f"R5.8.35 re-pinned provenance assertion: GamePro Ops deployment {DEPLOYMENT_NEW}, demoparser2 0.42.2, "
        f"semantic git:{SEMANTIC_NEW}, build git:{BUILD_NEW}, approved workflow blob {WORKFLOW_SOURCE_SHA}."),
}
ROLLBACK_COMMENTS = {
    RECORDER: (
        "R5.8.34 re-pinned recorder: Railway deployment 5808f41e-e9e2-447a-967e-6973aebcc3a1 (same build as the "
        "R5.8.33 release of d8d76880, Server Parser 2.0, after the rollback drill), demoparser2 0.42.2, semantic "
        "git:d8d768802cebb1773fec82451e33229ba9ed2f0c, build git:d8d768802cebb1773fec82451e33229ba9ed2f0c, parser.py "
        "blob 56eabe888484f20ab76d3b2c840bf74954357ea9, adapter.py blob b95b430f3783e7f637c8321eff0f86618a1525a6, "
        "raw_evidence.py blob cdf8df739470498075eb1175e71902862ef856d4, settings.py blob "
        "8bcadce307bb39895965fa7583fc272e2763b39d, approved workflow blob f5e8ffb19d03dca410591f8d2fd38dc47a3ca485."),
    ASSERTION: (
        "R5.8.34 re-pinned provenance assertion: Railway deployment 5808f41e-e9e2-447a-967e-6973aebcc3a1, "
        "demoparser2 0.42.2, semantic git:d8d768802cebb1773fec82451e33229ba9ed2f0c, build "
        "git:d8d768802cebb1773fec82451e33229ba9ed2f0c, approved workflow blob f5e8ffb19d03dca410591f8d2fd38dc47a3ca485."),
}


def _block(function: str, *, forward: bool, label: str) -> str:
    pairs = substitutions(function)
    olds = [o if forward else n for o, n in pairs]
    news = [n if forward else o for o, n in pairs]
    start = START_MD5[function] if forward else target_md5(function)
    target = target_md5(function) if forward else START_MD5[function]
    tag = "$" + label.lower().replace("_", "") + "$"
    return f"""
DO {tag}
DECLARE
  _target constant regprocedure := {_lit(function)}::regprocedure;
  _old constant text[] := {_array(olds)};
  _new constant text[] := {_array(news)};
  _definition text;
  _md5 text;
  _before jsonb;
  _after jsonb;
  _j integer;
BEGIN
  SELECT pg_catalog.jsonb_build_object(
    'owner', pg_catalog.pg_get_userbyid(p.proowner), 'security_definer', p.prosecdef,
    'volatility', p.provolatile, 'strict', p.proisstrict, 'config', p.proconfig::text,
    'acl', p.proacl::text, 'kind', p.prokind, 'language', l.lanname,
    'return_type', pg_catalog.pg_get_function_result(p.oid), 'arg_types', p.proargtypes::text,
    'arg_names', p.proargnames::text, 'parallel', p.proparallel, 'leakproof', p.proleakproof,
    'cost', p.procost, 'rows', p.prorows), pg_catalog.md5(p.prosrc)
    INTO STRICT _before, _md5
    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_language l ON l.oid = p.prolang
    WHERE p.oid = _target;
  IF _md5 = {_lit(target)} THEN
    RAISE NOTICE '{label}_ALREADY_AT_TARGET_STATE: %', _target;
    RETURN;
  END IF;
  IF _md5 IS DISTINCT FROM {_lit(start)} THEN
    RAISE EXCEPTION '{label}_UNEXPECTED_PIN_STATE: % md5=%', _target, _md5 USING ERRCODE = '55000';
  END IF;
  _definition := pg_catalog.pg_get_functiondef(_target);
  FOR _j IN 1 .. pg_catalog.array_length(_old, 1) LOOP
    IF (pg_catalog.length(_definition) - pg_catalog.length(pg_catalog.replace(_definition, _old[_j], '')))
         / pg_catalog.length(_old[_j]) <> 1
       OR pg_catalog.strpos(_definition, _new[_j]) <> 0 THEN
      RAISE EXCEPTION '{label}_UNEXPECTED_PIN_STATE: % fragment=%', _target, _j USING ERRCODE = '55000';
    END IF;
    _definition := pg_catalog.replace(_definition, _old[_j], _new[_j]);
  END LOOP;
  EXECUTE _definition;
  SELECT pg_catalog.jsonb_build_object(
    'owner', pg_catalog.pg_get_userbyid(p.proowner), 'security_definer', p.prosecdef,
    'volatility', p.provolatile, 'strict', p.proisstrict, 'config', p.proconfig::text,
    'acl', p.proacl::text, 'kind', p.prokind, 'language', l.lanname,
    'return_type', pg_catalog.pg_get_function_result(p.oid), 'arg_types', p.proargtypes::text,
    'arg_names', p.proargnames::text, 'parallel', p.proparallel, 'leakproof', p.proleakproof,
    'cost', p.procost, 'rows', p.prorows), pg_catalog.md5(p.prosrc)
    INTO STRICT _after, _md5
    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_language l ON l.oid = p.prolang
    WHERE p.oid = _target;
  IF _md5 IS DISTINCT FROM {_lit(target)} THEN
    RAISE EXCEPTION '{label}_POSTCONDITION_INVALID: % md5=%', _target, _md5 USING ERRCODE = '55000';
  END IF;
  IF _before IS DISTINCT FROM _after THEN
    RAISE EXCEPTION '{label}_FUNCTION_PROPERTIES_CHANGED: % before=% after=%', _target, _before, _after
      USING ERRCODE = '55000';
  END IF;
  RAISE NOTICE '{label}_REPINNED: %', _target;
END;
{tag};
"""


def migration_sql() -> str:
    header = (
        "-- R5.8.35: re-pin the parser attestation recorder and the provenance assertion to the GamePro Ops parser\n"
        "-- (parser.gamepro.network after the CS2 PRO cutover), forward-only. Generated by scripts/repin/r5_8_35.py.\n"
        f"-- Railway project {PROJECT_NEW}, service {SERVICE_NEW}, environment {ENVIRONMENT_NEW},\n"
        f"-- deployment {DEPLOYMENT_NEW}; semantic git:{SEMANTIC_NEW}, build git:{BUILD_NEW}\n"
        f"-- (same worker tree {WORKER_TREE}); worker.py {WORKER_NEW}, settings.py {SETTINGS_NEW}.\n"
        "-- Each pin is replaced in its exact SQL context (exactly one occurrence), md5(prosrc) is checked before\n"
        "-- and after, function properties are preserved, and no row, grant, trigger or index is touched.\n"
        "-- It starts only from the R5.8.34 targets (or is a no-op at the R5.8.35 targets); any other state fails closed.\n"
    )
    blocks = "".join(_block(f, forward=True, label=LABEL) for f in (RECORDER, ASSERTION))
    comments = "".join(f"\nCOMMENT ON FUNCTION {f}\n  IS {_lit(COMMENTS[f])};" for f in (RECORDER, ASSERTION))
    return header + "BEGIN;\n" + blocks + comments + "\n\nCOMMIT;\n"


def rollback_sql() -> str:
    header = ("-- R5.8.35 rollback: restore the R5.8.34 recorder and assertion bodies and comments. Never applied by\n"
              "-- the migration chain; run only by an owner-authorized rollback. Fails closed on any other state.\n"
              "-- No transaction control: like the R5.8.34 rollback it is also EXECUTEd inside disposable probe\n"
              "-- transactions; an operator wraps it in BEGIN/COMMIT.\n")
    label = f"{LABEL}_ROLLBACK"
    blocks = "".join(_block(f, forward=False, label=label) for f in (RECORDER, ASSERTION))
    comments = "".join(f"\nCOMMENT ON FUNCTION {f}\n  IS {_lit(ROLLBACK_COMMENTS[f])};" for f in (RECORDER, ASSERTION))
    return header + blocks + comments + "\n"


def main(argv: list[str]) -> int:
    if len(argv) != 4 or argv[1] != "generate":
        print(__doc__, file=sys.stderr)
        return 2
    Path(argv[2]).write_text(migration_sql(), encoding="utf-8")
    Path(argv[3]).write_text(rollback_sql(), encoding="utf-8")
    print(f"recorder {START_MD5[RECORDER]} -> {target_md5(RECORDER)}")
    print(f"assertion {START_MD5[ASSERTION]} -> {target_md5(ASSERTION)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
