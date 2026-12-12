#!/usr/bin/env python3
"""CS2 PRO Data Layer Recovery 1.0: inventory, archive manifest, verified restore, comparison,
queue/job reconciliation report and storage object integrity check.

Standard library only; PostgreSQL client tools (psql, pg_restore) are called as subprocesses.

Safety rules enforced here (tests in tests/test_dlr.py):
  * Every command that connects to a database refuses non-local hosts. Production is never reached
    by this tool: the production inventory is taken by running the composed READ-ONLY SQL
    (`compose`) in a read-only session, then saved with `ingest`.
  * Nothing is overwritten: outputs are created atomically and refused if they exist.
  * Archives are verified (size + SHA-256 + readable table of contents) before any restore.
  * A restore target must be empty, local, and is never given pg_cron job data or pg_net request
    data, so a restored copy cannot call production endpoints.
  * No table data is printed. Reports carry counts, hashes and (in a lab only) job ids.
  * Values that look like credentials are refused in any JSON this tool writes.

Commands
  compose          print the read-only inventory SQL, wrapped in a READ ONLY transaction
                   (summary | objects | rowcounts | objects-rows | rowcounts-rows for CSV export)
  detect-format    identify an export file (custom | tar | directory | gzip | plain-sql)
  post-restore-check  safety state of a restored copy (pg_cron, pg_net, authenticator, secrets present)
  scan-reports     refuse to call a report shareable if it holds credentials or personal data patterns
  ingest           validate a JSON result of the composed SQL and save it as an inventory file
  inventory        run the inventory against a LOCAL database and save it
  compare          compare two inventories (structure, optionally row counts) -> report
  archive-manifest describe a pg_dump custom-format archive: size, SHA-256, TOC summary
  verify-archive   re-check an archive against its manifest
  restore          verified restore of an archive into an EMPTY LOCAL database
  pgmq-repair      restore the PGMQ queue identity, sequence position and registration (LOCAL target)
  reconcile        read-only demo_jobs / PGMQ / storage-reference consistency report (LOCAL)
  storage-check    compare a directory of objects with the database references (LOCAL)
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.parse
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
SCHEMA_INVENTORY = "cs2pro.dlr.inventory.v1"
SCHEMA_MANIFEST = "cs2pro.dlr.archive-manifest.v1"
SCHEMA_REPORT = "cs2pro.dlr.report.v1"
FINGERPRINT_SCHEMAS = ("public", "pgmq", "private", "storage")
# Row counts also cover auth (accounts must survive a restore) and storage (object metadata). Counts only.
ROWCOUNT_SCHEMAS = ("public", "pgmq", "private", "auth", "storage")
# Objects in these schemas are created by the platform (Supabase storage-api, pg extensions);
# a difference there is reported but is not a recovery failure by itself.
PLATFORM_KEY_PREFIXES = ("storage.",)
STRICT_PLATFORM_CATEGORIES = ("policy",)  # storage policies come from the project's migrations
LOCAL_HOSTS = {"", "localhost", "127.0.0.1", "::1"}
# TOC entries never restored into a recovery target (see DATABASE_RESTORE_RUNBOOK.md §3):
# pg_cron jobs would start calling production URLs; queued pg_net requests would be sent.
EXCLUDED_DATA = (("cron", "job"), ("cron", "job_run_details"), ("net", "http_request_queue"),
                 ("net", "_http_response"))
SECRET_PATTERNS = (
    re.compile(r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}"),  # JWT
    re.compile(r"\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{16,}"),
    re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}"),
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    re.compile(r"postgres(?:ql)?://[^\s:@/]+:[^\s@/]+@"),  # DSN with a password
)


class DlrError(Exception):
    """A refused or failed operation. Message never contains data values."""


# ----------------------------------------------------------------- utilities
def now_utc() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def refuse_secrets(text: str, where: str) -> None:
    for pattern in SECRET_PATTERNS:
        if pattern.search(text):
            raise DlrError(f"{where}: refusing content that looks like a credential")


def write_new(path: Path, data: bytes) -> None:
    """Create `path` atomically; refuse if it exists (no overwrite, ever)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".partial", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        try:
            os.link(tmp, path)
        except FileExistsError:
            raise DlrError(f"refusing to overwrite existing file: {path}") from None
    finally:
        try:
            os.unlink(tmp)
        except FileNotFoundError:
            pass


def write_json_new(path: Path, obj: Any) -> None:
    text = json.dumps(obj, indent=2, sort_keys=True) + "\n"
    refuse_secrets(text, str(path))
    write_new(path, text.encode())


def load_json(path: Path) -> Any:
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError) as exc:
        raise DlrError(f"cannot read JSON {path}: {exc.__class__.__name__}") from None


def require_local_dsn(dsn: str) -> str:
    """Accept only a DSN that points at this machine (TCP loopback or a Unix socket)."""
    refuse_secrets(dsn, "dsn")
    host = None
    if dsn.startswith(("postgres://", "postgresql://")):
        parsed = urllib.parse.urlparse(dsn)
        host = parsed.hostname or ""
        query = urllib.parse.parse_qs(parsed.query)
        if "host" in query:
            host = query["host"][0]
    else:
        m = re.search(r"(?:^|\s)host=(\S+)", dsn)
        host = m.group(1) if m else os.environ.get("PGHOST", "")
    host = host or ""
    if host in LOCAL_HOSTS or host.startswith("/"):
        return dsn
    raise DlrError("refusing a non-local database host: this tool never connects to production")


# Object definitions printed by the catalog (pg_get_constraintdef, pg_get_viewdef, ...) omit schema
# names that are on the search_path, so a fingerprint depends on the session's search_path.
# Inventories always run with production's session search_path for role postgres (read 2026-12-12).
CANONICAL_SEARCH_PATH = '"$user", public, extensions'


def psql_json(dsn: str, sql: str, timeout: int = 600, search_path: str | None = None) -> Any:
    env = dict(os.environ)
    if search_path is not None:
        env["PGOPTIONS"] = (env.get("PGOPTIONS", "") + " -c search_path=" + search_path.replace(" ", "\\ ")).strip()
    out = subprocess.run(["psql", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-d", dsn, "-c", sql],
                         capture_output=True, text=True, timeout=timeout, env=env)
    if out.returncode != 0:
        raise DlrError("psql failed: " + out.stderr.strip().splitlines()[-1][:300] if out.stderr.strip()
                       else "psql failed")
    text = out.stdout.strip()
    try:
        return json.loads(text)
    except ValueError:
        raise DlrError("psql did not return JSON") from None


def require_tool(name: str) -> None:
    from shutil import which
    if which(name) is None:
        raise DlrError(f"missing dependency: {name}")


# ----------------------------------------------------------------- SQL composition
def _schemas_literal(schemas: tuple[str, ...]) -> str:
    for s in schemas:
        if not re.fullmatch(r"[a-z_][a-z0-9_]*", s):
            raise DlrError(f"invalid schema name: {s}")
    return "ARRAY[" + ",".join(f"'{s}'" for s in schemas) + "]::name[]"


def objects_cte(schemas: tuple[str, ...] = FINGERPRINT_SCHEMAS) -> str:
    body = (HERE / "sql" / "objects.sql").read_text()
    body = "\n".join(line for line in body.splitlines() if not line.lstrip().startswith("--"))
    return body.replace(":schemas", _schemas_literal(schemas))


def _guarded(relation: str, inner_sql: str) -> str:
    """Run `inner_sql` (quotes doubled) only if `relation` exists; returns json or NULL. Read-only."""
    return (f"(CASE WHEN to_regclass('{relation}') IS NULL THEN NULL ELSE "
            f"(xpath('/row/j/text()', query_to_xml('{inner_sql}', false, true, '')))[1]::text::json END)")


READ_ONLY_BEGIN = "BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;"


def guard(sql: str) -> str:
    """Wrap a composed query in a READ ONLY transaction: PostgreSQL itself then rejects any write,
    whatever role the session has (the audit tool's session could write; verified 2026-12-12 that a
    READ ONLY transaction reports transaction_read_only = on in that tool)."""
    return f"{READ_ONLY_BEGIN} {' '.join(sql.split())}; COMMIT;"


def compose(kind: str, schemas: tuple[str, ...] = FINGERPRINT_SCHEMAS, category: str | None = None) -> str:
    """Return one read-only SELECT that yields a single JSON value.

    `full` is `summary` plus the object map, taken in ONE statement (one snapshot), so the category
    digests always describe exactly the objects returned with them.
    """
    if kind == "objects":
        where = ""
        if category is not None:
            if not re.fullmatch(r"[a-z_]+", category):
                raise DlrError("invalid category")
            where = f" WHERE category = '{category}'"
        return ("WITH " + objects_cte(schemas)
                + " SELECT coalesce(json_object_agg(category || ' ' || key, hash ORDER BY category, key), '{}')"
                + f" AS objects FROM objects{where}")
    if kind == "objects-rows":
        return ("WITH " + objects_cte(schemas)
                + " SELECT category, key, hash FROM objects ORDER BY category, key COLLATE \"C\"")
    if kind == "rowcounts-rows":
        return ("SELECT n.nspname || '.' || c.relname AS relation, (xpath('/row/c/text()', query_to_xml(format("
                "'SELECT count(*) AS c FROM %I.%I', n.nspname, c.relname), false, true, '')))[1]::text::bigint AS row_count "
                "FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('r','p') "
                f"AND n.nspname = ANY ({_schemas_literal(ROWCOUNT_SCHEMAS)}) ORDER BY 1")
    if kind == "rowcounts":
        return (
            "SELECT coalesce(json_object_agg(n.nspname || '.' || c.relname, "
            "(xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', n.nspname, c.relname),"
            " false, true, '')))[1]::text::bigint ORDER BY n.nspname, c.relname), '{}') AS rowcounts "
            "FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
            f"WHERE c.relkind IN ('r','p') AND n.nspname = ANY ({_schemas_literal(ROWCOUNT_SCHEMAS)})"
        )
    if kind in ("summary", "full"):
        schema_counts = (
            "(SELECT json_object_agg(s.nspname, json_build_object("
            " 'tables', (SELECT count(*) FROM pg_class c WHERE c.relnamespace = s.oid AND c.relkind IN ('r','p')),"
            " 'functions', (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = s.oid),"
            " 'triggers', (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid"
            "   WHERE c.relnamespace = s.oid AND NOT t.tgisinternal),"
            " 'policies', (SELECT count(*) FROM pg_policy po JOIN pg_class c ON c.oid = po.polrelid"
            "   WHERE c.relnamespace = s.oid),"
            " 'rlsEnabled', (SELECT count(*) FROM pg_class c WHERE c.relnamespace = s.oid"
            "   AND c.relkind IN ('r','p') AND c.relrowsecurity)) ORDER BY s.nspname)"
            " FROM pg_namespace s WHERE s.nspname NOT LIKE 'pg\\_%' AND s.nspname <> 'information_schema')")
        migrations = _guarded(
            "supabase_migrations.schema_migrations",
            "SELECT json_build_object(''count'', count(*), ''last'', max(version), ''versionsMd5'', "
            "md5(string_agg(version, '','' ORDER BY version COLLATE \"C\")))::text AS j "
            "FROM supabase_migrations.schema_migrations")
        cron = _guarded(
            "cron.job",
            "SELECT coalesce(json_object_agg(jobname, json_build_object(''schedule'', schedule, "
            "''active'', active, ''commandMd5'', md5(command)) ORDER BY jobname), ''{}'')::text AS j FROM cron.job")
        queues = _guarded(
            "pgmq.meta", "SELECT coalesce(json_agg(queue_name ORDER BY queue_name), ''[]'')::text AS j FROM pgmq.meta")
        pgmq_sequences = ("(SELECT coalesce(json_object_agg(sequencename, last_value ORDER BY sequencename), '{}')"
                          " FROM pg_sequences WHERE schemaname = 'pgmq')")
        return (
            "WITH " + objects_cte(schemas) + ", "
            "cat AS (SELECT category, count(*) AS n, md5(string_agg(key || '=' || hash, ',' ORDER BY key COLLATE \"C\"))"
            " AS digest FROM objects GROUP BY category) "
            "SELECT json_build_object("
            "'serverVersion', current_setting('server_version'),"
            "'searchPath', current_setting('search_path'),"
            "'readAt', now(),"
            "'serverVersionNum', current_setting('server_version_num')::int,"
            "'databaseBytes', pg_database_size(current_database()),"
            "'extensions', (SELECT json_object_agg(extname, extversion ORDER BY extname) FROM pg_extension),"
            "'schemaCounts', " + schema_counts + ","
            "'categories', (SELECT json_object_agg(category, json_build_object('count', n, 'digest', digest)"
            " ORDER BY category) FROM cat),"
            "'migrations', " + migrations + ","
            "'cronJobs', " + cron + ","
            "'queues', " + queues + ","
            "'pgmqSequences', " + pgmq_sequences +
            (",'objects', (SELECT json_object_agg(category || ' ' || key, hash) FROM objects)" if kind == "full" else "") +
            ") AS summary")
    raise DlrError(f"unknown kind: {kind}")


# ----------------------------------------------------------------- inventory
def validate_inventory(inv: dict[str, Any]) -> None:
    if inv.get("schema") != SCHEMA_INVENTORY:
        raise DlrError("inventory: wrong or missing schema")
    for key in ("label", "takenAt", "summary", "objects"):
        if key not in inv:
            raise DlrError(f"inventory: missing {key}")
    summary = inv["summary"]
    for key in ("serverVersion", "extensions", "categories"):
        if key not in summary:
            raise DlrError(f"inventory: summary missing {key}")
    if not isinstance(inv["objects"], dict) or not inv["objects"]:
        raise DlrError("inventory: objects must be a non-empty map")
    # The object map and the category digests must agree (catches truncated pastes).
    counts: dict[str, int] = {}
    for k in inv["objects"]:
        counts[k.split(" ", 1)[0]] = counts.get(k.split(" ", 1)[0], 0) + 1
    for cat, meta in summary["categories"].items():
        if counts.get(cat, 0) != meta["count"]:
            raise DlrError(f"inventory: category {cat} has {counts.get(cat, 0)} objects, summary says {meta['count']}")
        digest = hashlib.md5(",".join(f"{k.split(' ', 1)[1]}={v}" for k, v in sorted(
            ((k, v) for k, v in inv["objects"].items() if k.split(" ", 1)[0] == cat),
            key=lambda kv: kv[0].split(" ", 1)[1])).encode()).hexdigest()
        if digest != meta["digest"]:
            raise DlrError(f"inventory: category {cat} digest does not match its objects")


def build_inventory(label: str, summary: Any, objects: Any, rowcounts: Any | None, origin: str) -> dict[str, Any]:
    inv = {"schema": SCHEMA_INVENTORY, "label": label, "origin": origin, "takenAt": now_utc(),
           "summary": summary, "objects": objects, "rowcounts": rowcounts}
    validate_inventory(inv)
    return inv


def inventory_local(dsn: str, label: str, out: Path, rowcounts: bool) -> dict[str, Any]:
    require_tool("psql")
    require_local_dsn(dsn)
    # One statement = one snapshot: the category digests describe exactly the objects returned.
    summary = psql_json(dsn, compose("full"), search_path=CANONICAL_SEARCH_PATH)
    objects = summary.pop("objects")
    counts = psql_json(dsn, compose("rowcounts"), search_path=CANONICAL_SEARCH_PATH) if rowcounts else None
    inv = build_inventory(label, summary, objects, counts, origin="local")
    write_json_new(out, inv)
    return inv


# ----------------------------------------------------------------- compare
def compare(source: dict[str, Any], target: dict[str, Any], rowcounts: bool,
            ignore_row_tables: tuple[str, ...] = ()) -> dict[str, Any]:
    validate_inventory(source)
    validate_inventory(target)
    s_obj, t_obj = source["objects"], target["objects"]
    missing = sorted(set(s_obj) - set(t_obj))
    extra = sorted(set(t_obj) - set(s_obj))
    changed_all = sorted(k for k in set(s_obj) & set(t_obj) if s_obj[k] != t_obj[k])

    def equivalent(key: str) -> bool:
        # "<exact>~<normalised>": same normalised definition = same constraint, printed differently.
        a, b = s_obj[key], t_obj[key]
        return "~" in a and "~" in b and a.split("~", 1)[1] == b.split("~", 1)[1]

    equivalent_keys = [k for k in changed_all if equivalent(k)]
    changed = [k for k in changed_all if k not in equivalent_keys]

    def is_platform(key: str) -> bool:
        cat, name = key.split(" ", 1)
        return name.startswith(PLATFORM_KEY_PREFIXES) and cat not in STRICT_PLATFORM_CATEGORIES

    strict = {"missing": [k for k in missing if not is_platform(k)],
              "extra": [k for k in extra if not is_platform(k)],
              "changed": [k for k in changed if not is_platform(k)]}
    platform = {"missing": [k for k in missing if is_platform(k)],
                "extra": [k for k in extra if is_platform(k)],
                "changed": [k for k in changed if is_platform(k)]}
    per_category: dict[str, dict[str, int]] = {}
    for cat in sorted(set(source["summary"]["categories"]) | set(target["summary"]["categories"])):
        sc = source["summary"]["categories"].get(cat, {"count": 0, "digest": None})
        tc = target["summary"]["categories"].get(cat, {"count": 0, "digest": None})
        per_category[cat] = {"source": sc["count"], "target": tc["count"], "equal": sc["digest"] == tc["digest"]}
    sp_s, sp_t = source["summary"].get("searchPath"), target["summary"].get("searchPath")
    ext_s, ext_t = source["summary"]["extensions"], target["summary"]["extensions"]
    extensions = {name: {"source": ext_s.get(name), "target": ext_t.get(name)}
                  for name in sorted(set(ext_s) | set(ext_t)) if ext_s.get(name) != ext_t.get(name)}
    report: dict[str, Any] = {
        "schema": SCHEMA_REPORT, "kind": "compare", "createdAt": now_utc(),
        "source": {"label": source["label"], "takenAt": source["takenAt"],
                   "serverVersion": source["summary"]["serverVersion"]},
        "target": {"label": target["label"], "takenAt": target["takenAt"],
                   "serverVersion": target["summary"]["serverVersion"]},
        "objects": {"source": len(s_obj), "target": len(t_obj), "equal": len(set(s_obj) & set(t_obj)) - len(changed)},
        "categories": per_category,
        "strictDifferences": strict, "platformDifferences": platform,
        "equivalentAfterNormalisation": equivalent_keys,
        "extensionDifferences": extensions,
        "searchPath": {"source": sp_s, "target": sp_t, "equal": sp_s == sp_t},
    }
    structure_ok = not any(strict.values())
    rows_ok = True
    if rowcounts:
        sr, tr = source.get("rowcounts"), target.get("rowcounts")
        if not isinstance(sr, dict) or not isinstance(tr, dict):
            raise DlrError("row counts requested but missing in an inventory")
        diff = {t: {"source": sr.get(t), "target": tr.get(t)} for t in sorted(set(sr) | set(tr))
                if sr.get(t) != tr.get(t) and t not in ignore_row_tables}
        report["rowcounts"] = {"tables": len(sr), "differences": diff,
                               "sourceTotal": sum(v for v in sr.values() if isinstance(v, int)),
                               "targetTotal": sum(v for v in tr.values() if isinstance(v, int)),
                               "ignored": list(ignore_row_tables)}
        rows_ok = not diff
    paths_ok = sp_s is None or sp_t is None or sp_s == sp_t
    report["result"] = "PASS" if structure_ok and rows_ok and paths_ok else "FAIL"
    return report


# ----------------------------------------------------------------- archives
TOC_TYPES = ("MATERIALIZED VIEW DATA", "SEQUENCE OWNED BY", "MATERIALIZED VIEW", "TABLE DATA", "SEQUENCE SET",
             "FK CONSTRAINT", "DEFAULT ACL", "ROW SECURITY", "EVENT TRIGGER", "FOREIGN TABLE", "LARGE OBJECT",
             "BLOB DATA", "TEXT SEARCH CONFIGURATION", "TEXT SEARCH DICTIONARY", "OPERATOR CLASS", "OPERATOR FAMILY",
             "PUBLICATION TABLE", "PUBLICATION TABLES IN SCHEMA", "USER MAPPING", "FOREIGN SERVER",
             "FOREIGN DATA WRAPPER", "PROCEDURAL LANGUAGE", "INDEX ATTACH", "TABLE ATTACH", r"[A-Z]+")
TOC_LINE = re.compile(r"^\d+;\s*\d+\s+\d+\s+(?P<type>" + "|".join(TOC_TYPES) + r")\s+(?P<schema>\S+)\s+(?P<name>\S+)(?:\s+(?P<rest>.*))?$")


def toc(archive: Path) -> tuple[dict[str, str], list[dict[str, str]], list[str]]:
    require_tool("pg_restore")
    out = subprocess.run(["pg_restore", "-l", str(archive)], capture_output=True, text=True, timeout=600)
    if out.returncode != 0:
        raise DlrError("archive is not a readable pg_dump custom/tar/directory archive")
    header: dict[str, str] = {}
    entries: list[dict[str, str]] = []
    raw: list[str] = []
    for line in out.stdout.splitlines():
        if line.startswith(";"):
            m = re.match(r";\s+([A-Za-z][A-Za-z ]+?):\s+(.*)$", line)
            if m and m.group(1) in ("Archive created at", "dbname", "TOC Entries", "Compression", "Dump Version",
                                    "Format", "Integer", "Offset", "Dumped from database version",
                                    "Dumped by pg_dump version"):
                header[m.group(1)] = m.group(2).strip()
            continue
        if not line.strip():
            continue
        raw.append(line)
        m = TOC_LINE.match(line)
        if m:
            entries.append({"type": m.group("type"), "schema": m.group("schema"), "name": m.group("name")})
    return header, entries, raw


def toc_summary(entries: list[dict[str, str]]) -> dict[str, Any]:
    by_type: dict[str, int] = {}
    data_by_schema: dict[str, int] = {}
    for e in entries:
        by_type[e["type"]] = by_type.get(e["type"], 0) + 1
        if e["type"] == "TABLE DATA":
            data_by_schema[e["schema"]] = data_by_schema.get(e["schema"], 0) + 1
    return {"entries": len(entries), "byType": dict(sorted(by_type.items())),
            "tableDataBySchema": dict(sorted(data_by_schema.items())),
            "extensions": sorted(e["name"] for e in entries if e["type"] == "EXTENSION"),
            "excludedOnRestore": sorted(f"{s}.{n}" for s, n in EXCLUDED_DATA
                                        if any(e["type"] == "TABLE DATA" and e["schema"] == s and e["name"] == n
                                               for e in entries))}


def archive_manifest(archive: Path, out: Path, label: str, source_inventory: Path | None) -> dict[str, Any]:
    if not archive.is_file():
        raise DlrError("archive not found")
    fmt = detect_format(archive)
    if fmt == "unknown":
        raise DlrError("archive is not a readable pg_dump custom/tar/directory archive, gzip or SQL script")
    manifest: dict[str, Any] = {
        "schema": SCHEMA_MANIFEST, "label": label, "createdAt": now_utc(), "format": fmt,
        "restorable": fmt in RESTORABLE_FORMATS,
        "archive": {"fileName": archive.name, "bytes": archive.stat().st_size, "sha256": sha256_file(archive)},
        "header": None, "toc": None,
    }
    if fmt in RESTORABLE_FORMATS:
        header, entries, _ = toc(archive)
        manifest["header"], manifest["toc"] = header, toc_summary(entries)
    if source_inventory is not None:
        inv = load_json(source_inventory)
        validate_inventory(inv)
        manifest["sourceInventory"] = {"fileName": source_inventory.name, "sha256": sha256_file(source_inventory),
                                       "label": inv["label"], "takenAt": inv["takenAt"]}
    write_json_new(out, manifest)
    return manifest


def verify_archive(archive: Path, manifest_path: Path) -> dict[str, Any]:
    manifest = load_json(manifest_path)
    if manifest.get("schema") != SCHEMA_MANIFEST:
        raise DlrError("manifest: wrong or missing schema")
    expected = manifest.get("archive") or {}
    if not archive.is_file():
        raise DlrError("archive not found")
    if archive.stat().st_size != expected.get("bytes"):
        raise DlrError("archive size differs from the manifest")
    if sha256_file(archive) != expected.get("sha256"):
        raise DlrError("archive SHA-256 differs from the manifest")
    fmt = detect_format(archive)
    if fmt != manifest.get("format", "custom"):
        raise DlrError("archive format differs from the manifest")
    if fmt not in RESTORABLE_FORMATS:
        return {"ok": True, "sha256": expected["sha256"], "bytes": expected["bytes"], "format": fmt,
                "restorable": False, "entries": None}
    _, entries, _ = toc(archive)
    if toc_summary(entries) != manifest.get("toc"):
        raise DlrError("archive table of contents differs from the manifest")
    return {"ok": True, "sha256": expected["sha256"], "bytes": expected["bytes"], "format": fmt,
            "restorable": True, "entries": len(entries)}


# ----------------------------------------------------------------- archive format
def detect_format(path: Path) -> str:
    """Identify an export without reading its data: custom | tar | directory | gzip | plain-sql | unknown.

    Only custom, tar and directory archives are restorable with pg_restore. A gzip file must be
    inspected by the owner (it may wrap a custom archive or plain SQL); plain SQL is not supported by
    `restore` on purpose: a script cannot be filtered entry by entry (pg_cron jobs would run).
    """
    if path.is_dir():
        return "directory" if (path / "toc.dat").is_file() else "unknown"
    with path.open("rb") as f:
        head = f.read(512)
    if head[:5] == b"PGDMP":
        return "custom"
    if len(head) >= 262 and head[257:262] == b"ustar":
        return "tar"
    if head[:2] == b"\x1f\x8b":
        return "gzip"
    text = head.decode("utf-8", errors="replace")
    if text.lstrip().startswith(("--", "SET ", "CREATE ", "\\connect", "SELECT pg_catalog")):
        return "plain-sql"
    return "unknown"


RESTORABLE_FORMATS = ("custom", "tar", "directory")

# ----------------------------------------------------------------- restore error classification
# Every pg_restore error must fall in a class; an error in no class, or in a "critical" class, fails
# the restore. Order matters: the first matching class wins. Patterns see the error line plus the
# two following lines (pg_restore prints the failing command there), after redaction.
ERROR_CLASSES: tuple[tuple[str, str, bool], ...] = (
    # (class, regex, acceptable)
    ("extension: pg_cron only exists in the database named by cron.database_name (expected)",
     r'extension "pg_cron"|schema "cron"|cron\.|pg_cron', True),
    ("platform: Lovable platform role absent outside Lovable (expected)",
     r'role "sandbox_exec" does not exist', True),
    ("harmless: object pre-created by the Supabase image (expected)",
     r'(schema|extension) "[a-z_]+" already exists', True),
    ("data: a row could not be loaded", r"COPY failed|violates|invalid input syntax|out of range", False),
    ("structural: a relation, type or function is missing", r"does not exist", False),
    ("version: unsupported by this server", r"unsupported|unrecognized|not supported", False),
)
_REDACTIONS = (
    (re.compile(r"(Key \([^)]*\))=\([^)]*\)"), r"\1=(<redacted>)"),
    (re.compile(r"(DETAIL|CONTEXT|LINE \d+):.*"), r"\1: <redacted>"),
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+"), "<redacted-email>"),
    (re.compile(r"'[^']{24,}'"), "'<redacted-literal>'"),
)


def redact(text: str) -> str:
    for pattern, repl in _REDACTIONS:
        text = pattern.sub(repl, text)
    return re.sub(r"\s+", " ", text)[:300]


def classify_restore_errors(lines: list[str], extra_allowed: tuple[str, ...] = ()) -> dict[str, Any]:
    classes: dict[str, int] = {}
    blocking: list[str] = []
    errors = 0
    for i, ln in enumerate(lines):
        if "error:" not in ln.lower() or ln.lower().startswith("pg_restore: warning"):
            continue
        errors += 1
        context = redact(" ".join(lines[i:i + 3]))
        for name, pattern, ok in ERROR_CLASSES:
            if re.search(pattern, context):
                classes[name] = classes.get(name, 0) + 1
                if not ok:
                    blocking.append(f"[{name}] {context}")
                break
        else:
            if any(re.search(x, context) for x in extra_allowed):
                classes["operator-allowed (see report)"] = classes.get("operator-allowed (see report)", 0) + 1
            else:
                classes["unclassified"] = classes.get("unclassified", 0) + 1
                blocking.append(f"[unclassified] {context}")
    return {"errorCount": errors, "byClass": classes, "blocking": blocking[:40], "blockingCount": len(blocking)}


# ----------------------------------------------------------------- post-restore safety checks
POST_RESTORE_SQL = """
SELECT json_build_object(
 'database', current_database(),
 'serverVersion', current_setting('server_version'),
 'pgCronInstalled', EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron'),
 'cronJobRows', CASE WHEN to_regclass('cron.job') IS NULL THEN NULL ELSE
     (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM cron.job', false, true, '')))[1]::text::int END,
 'cronDatabaseName', current_setting('cron.database_name', true),
 'pgNetInstalled', EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net'),
 'pgNetQueuedRequests', CASE WHEN to_regclass('net.http_request_queue') IS NULL THEN NULL ELSE
     (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM net.http_request_queue', false, true, '')))[1]::text::int END,
 'pgNetDatabaseName', current_setting('pg_net.database_name', true),
 'authenticatorPreRequest', (SELECT bool_or(x LIKE 'pgrst.db_pre_request=%') FROM pg_db_role_setting s, unnest(s.setconfig) x
     WHERE s.setrole = (SELECT oid FROM pg_roles WHERE rolname = 'authenticator')),
 'preRequestFunctionPresent', to_regprocedure('public.pgrst_check_request()') IS NOT NULL,
 'databaseSettingKeys', (SELECT coalesce(json_agg(split_part(x, '=', 1) ORDER BY 1), '[]') FROM pg_db_role_setting s, unnest(s.setconfig) x
     WHERE s.setrole = 0 AND s.setdatabase = (SELECT oid FROM pg_database WHERE datname = current_database())),
 'schedulerSecretRows', CASE WHEN to_regclass('private.pipeline_scheduler_secret') IS NULL THEN NULL ELSE
     (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM private.pipeline_scheduler_secret', false, true, '')))[1]::text::int END,
 'vaultSecretRows', CASE WHEN to_regclass('vault.secrets') IS NULL THEN NULL ELSE
     (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM vault.secrets', false, true, '')))[1]::text::int END,
 'checkedAt', now())
"""


def post_restore_check(dsn: str, require_pre_request: bool = False) -> dict[str, Any]:
    """Safety state of a restored copy. Never prints values, only presence and counts."""
    require_local_dsn(dsn)
    s = psql_json(dsn, " ".join(POST_RESTORE_SQL.split()))
    problems = []
    if s["pgCronInstalled"] and (s["cronJobRows"] or 0) > 0:
        problems.append("pg_cron jobs present in the restored database: they could call production")
    if s["database"] == (s.get("cronDatabaseName") or "postgres"):
        problems.append("restored into the database pg_cron serves; restore into a separate database")
    if (s["pgNetQueuedRequests"] or 0) > 0:
        problems.append("pg_net has queued outbound requests")
    if require_pre_request and s["preRequestFunctionPresent"] and not s["authenticatorPreRequest"]:
        problems.append("authenticator has no pgrst.db_pre_request: the session check would be off")
    notes = []
    if s["schedulerSecretRows"]:
        notes.append("the copy contains the production pipeline scheduler secret: keep it local, drop the database after the drill")
    if s["vaultSecretRows"]:
        notes.append("vault rows restored; they are encrypted with the source project's key and unusable here")
    return {"schema": SCHEMA_REPORT, "kind": "post-restore-check", "createdAt": now_utc(), "state": s,
            "problems": problems, "notes": notes, "result": "PASS" if not problems else "FAIL"}


# ----------------------------------------------------------------- report scanning
PERSONAL_PATTERNS = (
    ("email", re.compile(r"[\w.+-]+@[\w-]+\.(?!invalid\b)[a-z]{2,}", re.I)),
    ("bcrypt hash", re.compile(r"\$2[aby]\$\d\d\$[./A-Za-z0-9]{20,}")),
    ("argon/scrypt hash", re.compile(r"\$(argon2(id|i|d)?|scrypt)\$")),
    # An address, not a version string such as an image tag "postgres:17.6.1.063".
    ("ipv4 address", re.compile(r"(?<![:\w.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}"
                                r"(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![\w.])")),
)


def scan_reports(paths: list[Path]) -> dict[str, Any]:
    """Refuse to call a report shareable if it contains credentials or personal data patterns."""
    hits = []
    for path in paths:
        text = path.read_text(errors="replace")
        for pattern in SECRET_PATTERNS:
            if pattern.search(text):
                hits.append({"file": path.name, "kind": "credential-like"})
        for kind, pattern in PERSONAL_PATTERNS:
            if pattern.search(text):
                hits.append({"file": path.name, "kind": kind})
    return {"schema": SCHEMA_REPORT, "kind": "scan", "files": [p.name for p in paths], "hits": hits,
            "result": "PASS" if not hits else "FAIL"}


def sanitize_reconcile(report: dict[str, Any]) -> dict[str, Any]:
    """Counts only: job ids and message ids stay in the local, protected report."""
    obs = report["observed"]
    return {"schema": SCHEMA_REPORT, "kind": "reconcile-sanitized", "createdAt": report["createdAt"],
            "counts": {k: (len(v) if isinstance(v, list) else v) for k, v in obs.items() if k != "readAt"},
            "findings": report["findings"], "proposedActionCounts":
                {a: sum(1 for x in report["proposedActions"] if x["action"] == a)
                 for a in sorted({x["action"] for x in report["proposedActions"]})},
            "result": report["result"]}


# ----------------------------------------------------------------- restore
def restore(archive: Path, manifest_path: Path, target_dsn: str, workdir: Path,
            jobs: int = 2, allowed_errors: tuple[str, ...] = ()) -> dict[str, Any]:
    """Verified restore into an EMPTY LOCAL database. pg_cron jobs and pg_net queues are excluded."""
    require_local_dsn(target_dsn)
    require_tool("pg_restore")
    require_tool("psql")
    started = time.monotonic()
    verification = verify_archive(archive, manifest_path)
    if not verification["restorable"]:
        raise DlrError(f"archive format '{verification['format']}' is not restorable by this tool: stop, do not "
                       "improvise; see DATABASE_RESTORE_RUNBOOK.md 'Unsupported format'")
    workdir.mkdir(parents=True, exist_ok=True)
    if any(workdir.iterdir()):
        raise DlrError("restore workdir must be empty (no overwrite)")
    occupied = psql_json(target_dsn, "SELECT json_build_object('tables', (SELECT count(*) FROM pg_class c JOIN "
                         "pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('r','p') AND n.nspname "
                         "IN ('public','pgmq','private')))")
    if occupied["tables"]:
        raise DlrError("restore target is not empty (public/pgmq/private already have tables)")
    _, _, raw = toc(archive)
    keep, dropped = [], []
    for line in raw:
        m = TOC_LINE.match(line)
        if m and m.group("type") == "TABLE DATA" and (m.group("schema"), m.group("name")) in EXCLUDED_DATA:
            dropped.append(f"{m.group('schema')}.{m.group('name')}")
            continue
        keep.append(line)
    listfile = workdir / "restore.list"
    write_new(listfile, ("\n".join(keep) + "\n").encode())
    log = workdir / "pg_restore.log"
    t0 = time.monotonic()
    with log.open("xb") as fh:
        proc = subprocess.run(["pg_restore", "--no-password", "-L", str(listfile), "-j", str(jobs),
                               "-d", target_dsn, str(archive)], stdout=fh, stderr=subprocess.STDOUT, timeout=7200)
    restore_seconds = round(time.monotonic() - t0, 2)
    lines = log.read_text(errors="replace").splitlines()
    classified = classify_restore_errors(lines, allowed_errors)
    report = {"schema": SCHEMA_REPORT, "kind": "restore", "createdAt": now_utc(),
              "archive": verification, "excludedData": sorted(dropped),
              "pgRestoreExitCode": proc.returncode, "errorCount": classified["errorCount"],
              "errorsByClass": classified["byClass"], "blockingErrorCount": classified["blockingCount"],
              "blockingErrors": classified["blocking"], "extraAllowedPatterns": list(allowed_errors),
              "unexpectedErrorCount": classified["blockingCount"],
              "timings": {"restoreSeconds": restore_seconds, "totalSeconds": round(time.monotonic() - started, 2)}}
    report["result"] = "PASS" if not classified["blockingCount"] else "FAIL"
    write_json_new(workdir / "restore-report.json", report)
    return report


# ----------------------------------------------------------------- pgmq post-restore repair
def pgmq_repair(dsn: str, queue: str, min_next_id: int = 0, apply: bool = False,
                owner: str = "postgres") -> dict[str, Any]:
    """Make a restored PGMQ queue usable again, in a LOCAL restore target only.

    A logical dump does not carry extension-member objects. In production (read 2026-12-12) the
    registry `pgmq.meta` and the identity sequence of `pgmq.q_<queue>` are extension members, so a
    restore has the queue tables and their rows but no identity on `msg_id`, no sequence position and
    no registration. This repairs exactly that, idempotently:
      1. `msg_id` becomes GENERATED ALWAYS AS IDENTITY again (if it is not);
      2. the sequence restarts above every id ever used (live queue, archive, `min_next_id` from the
         manifest), so no message id is ever reused;
      3. the queue is registered in `pgmq.meta` (if it is not);
      4. `pgmq.meta` belongs to `owner` again (production: postgres). CREATE EXTENSION during the
         restore makes the restoring role its owner, and pgmq.create() as postgres would then fail.
    Without apply=True it only reports what it would do.
    """
    require_local_dsn(dsn)
    if not re.fullmatch(r"[a-z_][a-z0-9_]*", queue):
        raise DlrError("invalid queue name")
    q, a = f"q_{queue}", f"a_{queue}"
    registered = _guarded("pgmq.meta", f"SELECT (count(*) > 0)::text::json::text AS j FROM pgmq.meta "
                                       f"WHERE queue_name = ''{queue}''")
    state = psql_json(dsn, (
        "SELECT json_build_object("
        f"'queueTable', to_regclass('pgmq.{q}') IS NOT NULL, 'archiveTable', to_regclass('pgmq.{a}') IS NOT NULL, "
        f"'identity', (SELECT attidentity::text FROM pg_attribute WHERE attrelid = to_regclass('pgmq.{q}') "
        "AND attname = 'msg_id'), "
        f"'registered', coalesce({registered}, 'false'::json), "
        f"'sequenceLastValue', (SELECT last_value FROM pg_sequences WHERE schemaname = 'pgmq' "
        f"AND sequencename = pg_get_serial_sequence('pgmq.{q}', 'msg_id')::regclass::text), "
        f"'sequence', pg_get_serial_sequence('pgmq.{q}', 'msg_id'), "
        "'metaOwner', (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = to_regclass('pgmq.meta')), "
        "'extension', (SELECT extversion FROM pg_extension WHERE extname = 'pgmq'))"))
    if not state["queueTable"] or not state["archiveTable"]:
        raise DlrError("queue or archive table missing after restore: restore is incomplete, repair refused")
    used = psql_json(dsn, f"SELECT json_build_object('q', (SELECT coalesce(max(msg_id), 0) FROM pgmq.{q}), "
                          f"'a', (SELECT coalesce(max(msg_id), 0) FROM pgmq.{a}))")
    highest = max(int(used["q"]), int(used["a"]), int(min_next_id))
    steps = []
    if state["identity"] not in ("a", "d"):
        steps.append(f"ALTER TABLE pgmq.{q} ALTER COLUMN msg_id ADD GENERATED ALWAYS AS IDENTITY")
    steps.append(f"SELECT setval(pg_get_serial_sequence('pgmq.{q}', 'msg_id'), {highest + 1}, false)")
    if not re.fullmatch(r"[a-z_][a-z0-9_]*", owner):
        raise DlrError("invalid owner name")
    if state.get("metaOwner") and state["metaOwner"] != owner:
        steps.append(f"ALTER TABLE pgmq.meta OWNER TO {owner}")
    if state["registered"] is not True:
        steps.append("INSERT INTO pgmq.meta (queue_name, is_partitioned, is_unlogged) "
                     f"VALUES ('{queue}', false, false) ON CONFLICT DO NOTHING")
    report: dict[str, Any] = {"schema": SCHEMA_REPORT, "kind": "pgmq-repair", "createdAt": now_utc(),
                              "queue": queue, "before": state, "highestUsedId": highest,
                              "nextId": highest + 1, "steps": steps, "applied": False}
    if apply:
        out = subprocess.run(["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "--single-transaction", "-d", dsn,
                              "-c", "; ".join(steps)], capture_output=True, text=True)
        if out.returncode != 0:
            raise DlrError("pgmq repair failed: " + (out.stderr.strip().splitlines() or [""])[-1][:300])
        report["applied"] = True
        report["after"] = psql_json(dsn, (
            "SELECT json_build_object('identity', (SELECT attidentity::text FROM pg_attribute WHERE attrelid = "
            f"'pgmq.{q}'::regclass AND attname = 'msg_id'), 'registered', (SELECT count(*) > 0 FROM pgmq.meta "
            f"WHERE queue_name = '{queue}'), 'metaOwner', (SELECT pg_get_userbyid(relowner) FROM pg_class "
            "WHERE oid = 'pgmq.meta'::regclass))"))
    return report


# ----------------------------------------------------------------- reconcile
RECONCILE_SQL = """
WITH j AS (SELECT * FROM public.demo_jobs),
q AS (SELECT msg_id, read_ct, vt, (message->>'job_id')::uuid AS job_id,
             nullif(message->>'dispatch_attempt','')::int AS dispatch_attempt FROM pgmq.q_demo_parse)
SELECT json_build_object(
 'jobsByStatus', (SELECT coalesce(json_object_agg(status::text, n), '{}') FROM (SELECT status, count(*) n FROM j GROUP BY 1) s),
 'queue', json_build_object('messages', (SELECT count(*) FROM q), 'archived', (SELECT count(*) FROM pgmq.a_demo_parse)),
 'pendingWithoutMessage', (SELECT coalesce(json_agg(id ORDER BY id), '[]') FROM j WHERE status::text = 'pending'
      AND NOT EXISTS (SELECT 1 FROM q WHERE q.msg_id = j.queue_message_id)),
 'processingWithoutMessage', (SELECT coalesce(json_agg(id ORDER BY id), '[]') FROM j WHERE status::text = 'processing'
      AND NOT EXISTS (SELECT 1 FROM q WHERE q.msg_id = j.queue_message_id)),
 'processingLeaseExpired', (SELECT coalesce(json_agg(id ORDER BY id), '[]') FROM j WHERE status::text = 'processing'
      AND lease_expires_at IS NOT NULL AND lease_expires_at < now()),
 'messagesWithoutJob', (SELECT coalesce(json_agg(msg_id ORDER BY msg_id), '[]') FROM q
      WHERE q.job_id IS NULL OR NOT EXISTS (SELECT 1 FROM j WHERE j.id = q.job_id)),
 'messagesForTerminalJobs', (SELECT coalesce(json_agg(q.msg_id ORDER BY q.msg_id), '[]') FROM q JOIN j ON j.id = q.job_id
      WHERE j.status::text IN ('processed','failed','cancelled','blocked_raw_audit')),
 'staleDispatchMessages', (SELECT coalesce(json_agg(q.msg_id ORDER BY q.msg_id), '[]') FROM q JOIN j ON j.id = q.job_id
      WHERE j.queue_message_id IS DISTINCT FROM q.msg_id),
 'processedWithoutMatch', (SELECT coalesce(json_agg(id ORDER BY id), '[]') FROM j WHERE status::text = 'processed' AND match_id IS NULL),
 'processedMatchMissing', (SELECT coalesce(json_agg(j.id ORDER BY j.id), '[]') FROM j WHERE status::text = 'processed'
      AND match_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.matches m WHERE m.id = j.match_id)),
 'duplicateActiveJobsPerUpload', (SELECT coalesce(json_agg(upload_id ORDER BY upload_id), '[]') FROM (SELECT upload_id FROM j
      WHERE status::text IN ('pending','processing') GROUP BY 1 HAVING count(*) > 1) d),
 'jobsWithoutUpload', (SELECT count(*) FROM j WHERE NOT EXISTS (SELECT 1 FROM public.uploads u WHERE u.id = j.upload_id)),
 'liveJobPathWithoutObject', (SELECT coalesce(json_agg(j.id ORDER BY j.id), '[]') FROM j WHERE storage_path IS NOT NULL
      AND storage_deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'demos'
      AND o.name = j.storage_path)),
 'demoObjectsWithoutReference', (SELECT count(*) FROM storage.objects o WHERE o.bucket_id = 'demos'
      AND NOT EXISTS (SELECT 1 FROM public.demo_jobs x WHERE x.storage_path = o.name)
      AND NOT EXISTS (SELECT 1 FROM public.uploads u WHERE u.storage_path = o.name)),
 'readAt', now()
) AS reconcile
"""


def reconcile(dsn: str) -> dict[str, Any]:
    require_local_dsn(dsn)
    data = psql_json(dsn, " ".join(RECONCILE_SQL.split()))
    findings = {k: v for k, v in data.items() if isinstance(v, list) and v}
    findings.update({k: v for k, v in data.items() if k in ("jobsWithoutUpload", "demoObjectsWithoutReference") and v})
    # Actions are PROPOSALS for a lab. The production mechanism is not changed by this tool.
    actions = []
    for jid in data["pendingWithoutMessage"]:
        actions.append({"job": jid, "action": "redispatch", "via": "public.dispatch_demo_parse_message (service role)",
                        "why": "pending job has no live queue message"})
    for jid in data["processingWithoutMessage"]:
        actions.append({"job": jid, "action": "run_stale_sweep", "via": "public.recover_stale_demo_jobs",
                        "why": "processing job lost its message; the sweep bounds it by max_retries"})
    for mid in data["messagesWithoutJob"] + data["messagesForTerminalJobs"] + data["staleDispatchMessages"]:
        actions.append({"message": mid, "action": "leave", "why": "the claim function archives it as "
                        "stale_or_invalid_message on next read; never executed"})
    for jid in data["processedWithoutMatch"] + data["processedMatchMissing"]:
        actions.append({"job": jid, "action": "investigate", "why": "processed without a canonical match; "
                        "do not re-run automatically"})
    return {"schema": SCHEMA_REPORT, "kind": "reconcile", "createdAt": now_utc(), "observed": data,
            "findings": sorted(findings), "proposedActions": actions,
            "result": "CONSISTENT" if not findings else "ACTION_REQUIRED"}


# ----------------------------------------------------------------- storage objects
def storage_check(dsn: str, objects_dir: Path, bucket: str = "demos") -> dict[str, Any]:
    """Compare files under objects_dir/<object name> with demo_jobs (size, SHA-256) for live paths."""
    require_local_dsn(dsn)
    if not objects_dir.is_dir():
        raise DlrError("objects directory not found")
    refs = psql_json(dsn, "SELECT coalesce(json_agg(json_build_object('job', id, 'path', storage_path, 'size', file_size,"
                     " 'sha256', demo_sha256) ORDER BY storage_path), '[]') FROM public.demo_jobs"
                     " WHERE storage_path IS NOT NULL AND storage_deleted_at IS NULL")
    root = objects_dir.resolve()
    seen, missing, size_mismatch, hash_mismatch, ok = set(), [], [], [], 0
    for ref in refs:
        path = (root / ref["path"]).resolve()
        if root not in path.parents:
            raise DlrError("object path escapes the objects directory")
        seen.add(path)
        if not path.is_file():
            missing.append(ref["job"])
            continue
        if ref["size"] is not None and path.stat().st_size != ref["size"]:
            size_mismatch.append(ref["job"])
            continue
        if ref["sha256"] and sha256_file(path) != ref["sha256"]:
            hash_mismatch.append(ref["job"])
            continue
        ok += 1
    files = {p.resolve() for p in root.rglob("*") if p.is_file()}
    unreferenced = len(files - seen)
    result = "PASS" if not (missing or size_mismatch or hash_mismatch) else "FAIL"
    return {"schema": SCHEMA_REPORT, "kind": "storage-check", "createdAt": now_utc(), "bucket": bucket,
            "references": len(refs), "verified": ok, "missing": missing, "sizeMismatch": size_mismatch,
            "hashMismatch": hash_mismatch, "unreferencedFiles": unreferenced, "result": result}


# ----------------------------------------------------------------- CLI
def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("compose")
    c.add_argument("kind", choices=["summary", "objects", "rowcounts", "objects-rows", "rowcounts-rows"])
    c.add_argument("--category")
    c.add_argument("--no-guard", action="store_true", help="omit the READ ONLY transaction wrapper")
    df = sub.add_parser("detect-format"); df.add_argument("--archive", type=Path, required=True)
    pc = sub.add_parser("post-restore-check"); pc.add_argument("--dsn", required=True)
    pc.add_argument("--require-pre-request", action="store_true"); pc.add_argument("--out", type=Path)
    sc = sub.add_parser("scan-reports"); sc.add_argument("files", type=Path, nargs="+")
    g = sub.add_parser("ingest"); g.add_argument("--summary", type=Path, required=True)
    g.add_argument("--objects", type=Path, required=True); g.add_argument("--rowcounts", type=Path)
    g.add_argument("--label", required=True); g.add_argument("--out", type=Path, required=True)
    i = sub.add_parser("inventory"); i.add_argument("--dsn", required=True); i.add_argument("--label", required=True)
    i.add_argument("--out", type=Path, required=True); i.add_argument("--rowcounts", action="store_true")
    m = sub.add_parser("compare"); m.add_argument("--source", type=Path, required=True)
    m.add_argument("--target", type=Path, required=True); m.add_argument("--out", type=Path, required=True)
    m.add_argument("--rowcounts", action="store_true"); m.add_argument("--ignore-rows", action="append", default=[])
    a = sub.add_parser("archive-manifest"); a.add_argument("--archive", type=Path, required=True)
    a.add_argument("--out", type=Path, required=True); a.add_argument("--label", required=True)
    a.add_argument("--source-inventory", type=Path)
    v = sub.add_parser("verify-archive"); v.add_argument("--archive", type=Path, required=True)
    v.add_argument("--manifest", type=Path, required=True)
    r = sub.add_parser("restore"); r.add_argument("--archive", type=Path, required=True)
    r.add_argument("--manifest", type=Path, required=True); r.add_argument("--target-dsn", required=True)
    r.add_argument("--workdir", type=Path, required=True); r.add_argument("--jobs", type=int, default=2)
    r.add_argument("--allow-error", action="append", default=[], help="regex of an expected pg_restore error")
    q = sub.add_parser("reconcile"); q.add_argument("--dsn", required=True); q.add_argument("--out", type=Path)
    q.add_argument("--sanitized-out", type=Path, help="counts only, safe to share")
    pr = sub.add_parser("pgmq-repair"); pr.add_argument("--dsn", required=True)
    pr.add_argument("--queue", default="demo_parse"); pr.add_argument("--min-next-id", type=int, default=0)
    pr.add_argument("--apply", action="store_true"); pr.add_argument("--out", type=Path)
    pr.add_argument("--owner", default="postgres", help="owner of pgmq.meta in the source (production: postgres)")
    s = sub.add_parser("storage-check"); s.add_argument("--dsn", required=True)
    s.add_argument("--objects-dir", type=Path, required=True); s.add_argument("--out", type=Path)
    args = p.parse_args(argv)
    try:
        if args.cmd == "compose":
            sql = compose(args.kind, category=args.category)
            print(" ".join(sql.split()) if args.no_guard else guard(sql))
            return 0
        if args.cmd == "detect-format":
            print(json.dumps({"format": detect_format(args.archive),
                              "restorable": detect_format(args.archive) in RESTORABLE_FORMATS}))
            return 0
        if args.cmd == "ingest":
            def first(path: Path) -> Any:
                if path.suffix.lower() == ".csv":
                    import csv
                    with path.open(newline="") as fh:
                        rows = list(csv.DictReader(fh))
                    if rows and {"category", "key", "hash"} <= set(rows[0]):
                        return {f"{r['category']} {r['key']}": r["hash"] for r in rows}
                    if rows and {"relation", "row_count"} <= set(rows[0]):
                        return {r["relation"]: int(r["row_count"]) for r in rows}
                    raise DlrError(f"{path.name}: unrecognised CSV columns")
                data = load_json(path)
                # Accept either the bare value or a query-tool result {"rows":[{"<col>": value}]}.
                if isinstance(data, dict) and "rows" in data:
                    data = list(data["rows"][0].values())[0]
                return data
            inv = build_inventory(args.label, first(args.summary), first(args.objects),
                                  first(args.rowcounts) if args.rowcounts else None, origin="read-only-query")
            write_json_new(args.out, inv)
            result: Any = {"ok": True, "objects": len(inv["objects"])}
        elif args.cmd == "inventory":
            inv = inventory_local(args.dsn, args.label, args.out, args.rowcounts)
            result = {"ok": True, "objects": len(inv["objects"]), "serverVersion": inv["summary"]["serverVersion"]}
        elif args.cmd == "compare":
            result = compare(load_json(args.source), load_json(args.target), args.rowcounts, tuple(args.ignore_rows))
            write_json_new(args.out, result)
        elif args.cmd == "archive-manifest":
            result = archive_manifest(args.archive, args.out, args.label, args.source_inventory)
        elif args.cmd == "verify-archive":
            result = verify_archive(args.archive, args.manifest)
        elif args.cmd == "restore":
            result = restore(args.archive, args.manifest, args.target_dsn, args.workdir, args.jobs,
                             tuple(args.allow_error))
        elif args.cmd == "reconcile":
            result = reconcile(args.dsn)
            if args.out:
                write_json_new(args.out, result)
            if args.sanitized_out:
                write_json_new(args.sanitized_out, sanitize_reconcile(result))
            if args.out or args.sanitized_out:
                result = sanitize_reconcile(result)  # never print job ids to the terminal or a log
        elif args.cmd == "pgmq-repair":
            result = pgmq_repair(args.dsn, args.queue, args.min_next_id, args.apply, args.owner)
            if args.out:
                write_json_new(args.out, result)
        elif args.cmd == "post-restore-check":
            result = post_restore_check(args.dsn, args.require_pre_request)
            if args.out:
                write_json_new(args.out, result)
        elif args.cmd == "scan-reports":
            result = scan_reports(args.files)
        elif args.cmd == "storage-check":
            result = storage_check(args.dsn, args.objects_dir)
            if args.out:
                write_json_new(args.out, result)
        else:  # pragma: no cover
            raise DlrError("unknown command")
    except (DlrError, OSError, subprocess.TimeoutExpired) as exc:
        print(json.dumps({"ok": False, "command": args.cmd, "error": str(exc)}))
        return 1
    print(json.dumps(result, sort_keys=True)[:20000])
    failed = isinstance(result, dict) and result.get("result") in ("FAIL",)
    return 2 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
