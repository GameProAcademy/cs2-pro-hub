"""Server Parser Lab 1.1 — run the PARENT stages of one engine on an existing child result file.

Same stages as parent_probe.py after the child: read_text + json.loads of the child file (as
parser_isolated does), the durable payload + prepare_evidence (as app._parse_downloaded),
build_hot_payload, RawArtifactWriter.write with a stub bridge. The stub never uploads; it keeps
the SHA-256 of every chunk body (in order) and of the final manifest, so two parents can be
compared byte for byte: same chunks (section, index, rows, bytes, sha256), same manifest, same
root digest, same HOT. Outputs one JSON line of numbers and digests (no demo data).

Usage: python parent_compare.py ENGINE_DIR CHILD_RESULT_JSON DEMO_SHA256 DEMO_BYTES
"""
import asyncio, hashlib, json, os, resource, sys, time

engine, result_file, demo_sha, demo_bytes = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
os.chdir(engine)
sys.path.insert(0, engine)

from hot_payload import build_hot_payload  # noqa: E402
from raw_artifact import ArtifactContext, RawArtifactWriter  # noqa: E402
from raw_evidence import prepare_evidence  # noqa: E402
from settings import PARSER_NAME, PARSER_VERSION  # noqa: E402


def hwm_mib():
    with open("/proc/self/status") as f:
        for line in f:
            if line.startswith("VmHWM:"):
                return round(int(line.split()[1]) / 1024, 1)


stages = {}
t = time.monotonic()
doc = json.loads(open(result_file, encoding="utf-8").read())
stages["read_and_loads_s"] = round(time.monotonic() - t, 3)
parsed = doc["result"]
del doc
revision = "git:" + "0" * 40
identity = {"name": PARSER_NAME, "version": PARSER_VERSION, "revision": revision,
            "semantic_revision": revision, "build_revision": None}
payload = {"parser": identity, "contract_version": 1, "header": parsed.get("header") or {},
           "players": parsed.get("players") or [], "rounds": parsed.get("rounds") or [],
           "events": parsed.get("events") or [], "warnings": parsed.get("warnings") or [],
           "match_end_evidence": parsed.get("match_end_evidence"),
           "round_trajectories": parsed.get("round_trajectories")}
evidence = prepare_evidence(parsed.get("raw_evidence"), parser=identity, contract_version=1,
                            demo_sha256=demo_sha, file_size=demo_bytes)
del parsed
t = time.monotonic()
hot = build_hot_payload(payload, parser=identity, contract_version=1, demo_sha256=demo_sha,
                        upload_id="00000000-0000-0000-0000-000000000000", evidence=evidence)
stages["hot_s"] = round(time.monotonic() - t, 3)
hot_sha = hashlib.sha256(json.dumps(hot, ensure_ascii=False, sort_keys=True, allow_nan=True).encode()).hexdigest()

chunks = []
captured = {}


async def bridge(action, data):
    if action == "raw-artifact-init":
        return {"id": "lab-compare", "status": "initialized", "created_at": None}
    if action == "raw-chunk-prepare":
        chunks.append(f"{data['section']}:{data['chunkIndex']}:{data['firstRow']}:{data['lastRow']}:"
                      f"{data['byteSize']}:{data['sha256']}:{data['previousChunkSha256']}")
        return {"alreadyVerified": True, "path": f"lab/{data['section']}/{data['chunkIndex']}"}
    if action == "raw-artifact-finalize":
        captured["manifest_sha256"] = hashlib.sha256(
            json.dumps(data["manifest"], sort_keys=True, ensure_ascii=False, allow_nan=True).encode()).hexdigest()
        captured["root"] = data["rootDigest"]
        return {"id": "lab-compare", "manifest_storage_path": "lab/manifest", "root_digest": data["rootDigest"],
                "status": "ready", "raw_status": "ready", "audit_status": "approved",
                "total_chunks": len(chunks), "total_rows": 0, "total_bytes": 0}
    raise RuntimeError(action)


writer = RawArtifactWriter(context=ArtifactContext(job_id="lab", upload_id="lab", user_id="lab", attempt_number=1,
                                                   demo_sha256=demo_sha, parser=identity, contract_version=1),
                           bridge=bridge, client=None)
before = resource.getrusage(resource.RUSAGE_SELF)
t = time.monotonic()
asyncio.run(writer.write(evidence, performance={}))
after = resource.getrusage(resource.RUSAGE_SELF)
stages["raw_write_s"] = round(time.monotonic() - t, 3)
stages["raw_write_cpu_s"] = round((after.ru_utime - before.ru_utime) + (after.ru_stime - before.ru_stime), 3)
print(json.dumps({"engine": os.path.basename(engine), **stages, "parent_hwm_mib": hwm_mib(),
                  "hot_sha256": hot_sha, "raw_chunks": len(chunks),
                  "raw_chunks_sha256": hashlib.sha256("\n".join(chunks).encode()).hexdigest(),
                  "raw_manifest_sha256": captured.get("manifest_sha256"), "raw_root_digest": captured.get("root")}))
