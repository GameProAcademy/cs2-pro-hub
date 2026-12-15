#!/usr/bin/env python3
"""Universal Demo Normalizer 1.1.2 -> Server Parser 2.0, end to end, on a DISPOSABLE stack.

Reuses the existing R11.2 machinery (scripts/f553/r11) unchanged:
  pinned public fixture (LaihoE/demoparser test_demo.dem, MIT, SHA-256 84a1a419...)
  -> wrapped here in the platform containers (.dem / .dem.zst with and without checksum /
     .dem.bz2 / .dem.gz)
  -> Normalizer 1.1.2 (the committed Node bundle built from src/lib/importer)
  -> normalized .dem, SHA-256 checked against the pinned fixture
  -> reserve_demo_upload + private Storage PUT (verified) + enqueue_demo_job (real RPCs)
  -> one real worker claim (job_bound.py): Storage GET, input SHA check, demoparser2 0.42.2
     parser process, RAW persistence + read-back, HOT, FINISHED, PGMQ ACK
  -> database read-back: job status, RAW artifact rows, queue archive.

Only the local Supabase CLI stack (ports 54321/54322) is accepted; there is no production
endpoint, secret or private demo anywhere in this script. Output: one JSON evidence file.
"""
from __future__ import annotations

import bz2
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "scripts"))

from f553.r11.fixture import acquire as acquire_fixture  # noqa: E402
from f553.r11.lifecycle import create_disposable_job, database_env, local_url, sql  # noqa: E402

CLI = ROOT / "scripts/hybrid-parser/normalizer-realdemo/normalizer-realdemo.mjs"
OUT = Path(os.environ.get("NORMALIZER_E2E_OUT", str(ROOT / "normalizer-e2e-evidence.json")))


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(1 << 20):
            h.update(chunk)
    return h.hexdigest()


def containers(original: Path, work: Path) -> dict[str, tuple[Path, str]]:
    """label -> (container file, expected containerIntegrity)."""
    raw = original.read_bytes()
    out: dict[str, tuple[Path, str]] = {"dem": (original, "NONE")}
    zst_check = work / "fixture.dem.zst"
    zst_nocheck = work / "fixture.nocheck.dem.zst"
    subprocess.run(["zstd", "-q", "-3", "--check", "-f", str(original), "-o", str(zst_check)], check=True)
    subprocess.run(["zstd", "-q", "-3", "--no-check", "-f", str(original), "-o", str(zst_nocheck)], check=True)
    out["zstd_checksum"] = (zst_check, "CHECKSUM_VERIFIED")
    out["zstd_no_checksum"] = (zst_nocheck, "UNVERIFIED")
    b = work / "fixture.dem.bz2"
    b.write_bytes(bz2.compress(raw, 9))
    out["bzip2"] = (b, "CRC_VERIFIED")
    g = work / "fixture.dem.gz"
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode="wb", mtime=0, compresslevel=6) as f:
        f.write(raw)
    g.write_bytes(buf.getvalue())
    out["gzip"] = (g, "TRAILER_VERIFIED")
    # Negative control: one flipped bit inside the checksummed zstd frame must never be uploaded.
    corrupt = bytearray(zst_check.read_bytes())
    corrupt[len(corrupt) // 2] ^= 0x01
    c = work / "fixture.corrupt.dem.zst"
    c.write_bytes(bytes(corrupt))
    out["zstd_corrupt"] = (c, "REJECT:CHECKSUM_MISMATCH")
    # bzip2 block CRC flipped (first block header is byte aligned: BZh9 + 314159265359 + CRC).
    bad_bz = bytearray(b.read_bytes())
    if bytes(bad_bz[4:10]) != bytes.fromhex("314159265359"):
        raise RuntimeError("E2E_BZIP2_LAYOUT_UNEXPECTED")
    bad_bz[10] ^= 0x01
    bb = work / "fixture.badcrc.dem.bz2"
    bb.write_bytes(bytes(bad_bz))
    out["bzip2_bad_crc"] = (bb, "REJECT:CRC_MISMATCH")
    # gzip trailer CRC32 flipped (payload intact).
    bad_gz = bytearray(g.read_bytes())
    bad_gz[-8] ^= 0x01
    gb = work / "fixture.badcrc.dem.gz"
    gb.write_bytes(bytes(bad_gz))
    out["gzip_bad_crc"] = (gb, "REJECT:DECOMPRESSION_FAILED")
    # zstd cut in half.
    zt = work / "fixture.truncated.dem.zst"
    raw_zst = zst_check.read_bytes()
    zt.write_bytes(raw_zst[: len(raw_zst) // 2])
    out["zstd_truncated"] = (zt, "REJECT:")
    return out


def normalize(items: dict[str, tuple[Path, str]], out_dir: Path) -> dict[str, dict]:
    args = [f"{label}={path}" for label, (path, _) in items.items()]
    env = dict(os.environ, NORMALIZER_OUT_DIR=str(out_dir))
    proc = subprocess.run(["node", str(CLI), *args], env=env, capture_output=True, text=True,
                          timeout=1800, check=True)
    results = {}
    for line in proc.stdout.splitlines():
        if line.startswith("{"):
            row = json.loads(line)
            results[row["label"]] = row
    return results


def run_job(db: dict, db_url: str, api_url: str, key: str, label: str, normalized: Path,
            fixture: dict) -> dict:
    meta = dict(fixture, filename=f"normalizer_e2e_{label}.dem",
                bytes=normalized.stat().st_size, sha256=sha256(normalized))
    identity = create_disposable_job(db, api_url, key, normalized, meta)
    with tempfile.TemporaryDirectory(prefix="normalizer-e2e-") as tmp:
        expected = Path(tmp) / "expected.json"
        expected.write_text(json.dumps(identity))
        env = {k: os.environ[k] for k in ("PATH", "HOME", "LANG") if k in os.environ}
        env |= {"PYTHONPATH": str(ROOT / "scripts"), "F553_LOCAL_DB_URL": db_url,
                "F553_LOCAL_API_URL": api_url, "F553_LOCAL_SERVICE_KEY": key}
        worker = subprocess.run([sys.executable, str(ROOT / "scripts/f553/r11/job_bound.py"),
                                 "--expected-json", str(expected)], cwd=ROOT, env=env,
                                capture_output=True, text=True, timeout=900)
    if worker.returncode:
        raise RuntimeError(f"E2E_WORKER_FAILED:{label}:{worker.stderr[-3000:]}")
    obs = json.loads(worker.stdout.strip().splitlines()[-1])
    job_id, upload_id, msg = identity["job_id"], identity["upload_id"], int(identity["message_id"])
    final = {
        "job_status": sql(db, f"SELECT status FROM public.demo_jobs WHERE id='{job_id}';"),
        "job_demo_sha256": sql(db, f"SELECT demo_sha256 FROM public.demo_jobs WHERE id='{job_id}';"),
        "job_match_id": sql(db, f"SELECT match_id FROM public.demo_jobs WHERE id='{job_id}';"),
        "raw_artifacts": int(sql(db, f"SELECT count(*) FROM public.raw_evidence_artifacts WHERE job_id='{job_id}';")),
        "raw_demo_sha256": sql(db, f"SELECT demo_sha256 FROM public.raw_evidence_artifacts WHERE job_id='{job_id}';"),
        "jobs_for_upload": int(sql(db, f"SELECT count(*) FROM public.demo_jobs WHERE upload_id='{upload_id}';")),
        "queue_archived": int(sql(db, f"SELECT count(*) FROM pgmq.a_demo_parse WHERE msg_id={msg};")),
        "queue_pending": int(sql(db, f"SELECT count(*) FROM pgmq.q_demo_parse WHERE msg_id={msg};")),
    }
    return {
        "upload_sha256": meta["sha256"], "upload_bytes": meta["bytes"],
        "worker_read_sha256": obs["input"]["worker_read_sha256"],
        "parser_input_sha256": obs["input"]["parser_input_sha256"],
        "checkpoint": obs.get("checkpoint"),
        "parser": {k: obs["parser"][k] for k in ("parser_version", "parser_result", "parser_exit_code",
                                                 "parser_output_digest", "players", "rounds", "events",
                                                 "raw_evidence_present")},
        "parser_execution_count": obs.get("parser_execution_count"),
        "hot_digest": obs.get("hot_digest"),
        "terminal": obs.get("terminal"),
        "ack": obs.get("ack"),
        "final": final,
    }


def main() -> int:
    status = subprocess.run(["supabase", "status", "-o", "json"], cwd=ROOT, capture_output=True,
                            text=True, timeout=60, check=True)
    stack = json.loads(status.stdout)
    db_url, api_url, key = stack["DB_URL"], stack["API_URL"], stack["SERVICE_ROLE_KEY"]
    if not (local_url(db_url, "postgresql", 54322) and local_url(api_url, "http", 54321)):
        raise RuntimeError("E2E_REFUSED_NONLOCAL_STACK")
    db = database_env(db_url)
    fixture_path, fixture = acquire_fixture()
    evidence: dict = {"scope": "disposable local Supabase stack; pinned public fixture; no production",
                      "fixture": {k: fixture[k] for k in ("source", "source_revision", "filename", "bytes", "sha256", "license")},
                      "commit": os.environ.get("GITHUB_SHA"), "started_at": time.time(), "cases": {}}
    ok = True
    with tempfile.TemporaryDirectory(prefix="normalizer-e2e-work-") as tmp:
        work = Path(tmp)
        out_dir = work / "normalized"
        out_dir.mkdir()
        items = containers(fixture_path, work)
        normalized = normalize(items, out_dir)
        parser_digests: set[str] = set()
        hot_semantics: set[str] = set()
        for label, (path, expected_integrity) in items.items():
            row = normalized.get(label, {})
            case = {"container_bytes": path.stat().st_size, "container_sha256": sha256(path),
                    "normalizer": row}
            if expected_integrity.startswith("REJECT:"):
                prefix = expected_integrity.split(":", 1)[1]
                case["pass"] = bool(row.get("error")) and row["error"].startswith(prefix) and not row.get("sha256")
                case["uploaded"] = False
                case["normalized_file_written"] = (out_dir / f"{label}.dem").exists()
                case["pass"] = case["pass"] and not case["normalized_file_written"]
            else:
                out = out_dir / f"{label}.dem"
                good = ("error" not in row and row.get("sha256") == fixture["sha256"]
                        and row.get("normalizedBytes") == fixture["bytes"]
                        and row.get("integrity") == expected_integrity
                        and row.get("version") == "1.1.2" and sha256(out) == fixture["sha256"])
                case["normalized_sha256_matches_fixture"] = good
                if good:
                    job = run_job(db, db_url, api_url, key, label, out, fixture)
                    case["pipeline"] = job
                    parser_digests.add(job["parser"]["parser_output_digest"])
                    hot_semantics.add(json.dumps({k: job["parser"][k] for k in ("players", "rounds", "events")}))
                    good = (job["upload_sha256"] == job["worker_read_sha256"] == job["parser_input_sha256"]
                            == job["final"]["job_demo_sha256"] == job["final"]["raw_demo_sha256"]
                            == fixture["sha256"]
                            and job["parser"]["parser_result"] == "PASS"
                            and job["parser"]["parser_version"] == "0.42.2"
                            and job["parser"]["raw_evidence_present"] is True
                            and job["parser_execution_count"] == 1
                            and job["checkpoint"] == "ACKNOWLEDGED"
                            and job["final"]["job_status"] == "processed"
                            and job["final"]["job_match_id"] not in ("", None)
                            and job["final"]["jobs_for_upload"] == 1
                            and job["final"]["raw_artifacts"] >= 1
                            and job["final"]["queue_archived"] == 1
                            and job["final"]["queue_pending"] == 0)
                case["pass"] = good
            ok = ok and case["pass"]
            evidence["cases"][label] = case
        evidence["parser_output_digests_distinct"] = len(parser_digests)
        evidence["parser_counts_distinct"] = len(hot_semantics)
        ok = ok and len(parser_digests) == 1 and len(hot_semantics) == 1
    evidence["pass"] = ok
    evidence["finished_at"] = time.time()
    OUT.write_text(json.dumps(evidence, indent=2, sort_keys=True) + "\n")
    summary = {}
    for label, case in evidence["cases"].items():
        n = case["normalizer"]
        row = {"pass": case["pass"], "container_bytes": case["container_bytes"],
               "format": n.get("format"), "integrity": n.get("integrity"), "error": n.get("error"),
               "normalized_sha256": n.get("sha256")}
        job = case.get("pipeline")
        if job:
            row |= {"upload_sha256": job["upload_sha256"], "worker_read_sha256": job["worker_read_sha256"],
                    "parser_input_sha256": job["parser_input_sha256"], "checkpoint": job["checkpoint"],
                    "parser": job["parser"], "hot_digest": job["hot_digest"],
                    "parser_execution_count": job["parser_execution_count"], "final": job["final"]}
        summary[label] = row
    print(json.dumps({"pass": ok, "commit": evidence["commit"], "fixture": evidence["fixture"],
                      "parser_output_digests_distinct": len(parser_digests),
                      "parser_counts_distinct": evidence.get("parser_counts_distinct"),
                      "cases": summary}, indent=2, sort_keys=True))
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
