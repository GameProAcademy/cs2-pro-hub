"""Server Parser Lab 1.1 — measure the PARENT (worker) process around one parse.

Runs, in this process, the production parent path of the durable worker:
  parser_isolated.parse_demo_file_isolated (child process: parse + write result file)
  -> read_text + json.loads of the result (inside parser_isolated)
  -> build_hot_payload
  -> RawArtifactWriter.write (sections serialized, gzip-compressed, hashed)
with a stub bridge: chunks are reported as already verified, so nothing is uploaded and no
network, database or storage is touched. Measures, per stage, wall time and the parent's RSS /
peak RSS, the result string's size and bytes per character, and samples parent + child RSS every
50 ms (the child is found through /proc/<pid>/task/*/children).

Usage (from anywhere): python parent_probe.py ENGINE_DIR DEMO SHA256 OUT_JSON
Nothing of the demo or the result is written to OUT_JSON: only numbers.
"""
import asyncio, hashlib, json, os, resource, sys, threading, time

engine, demo, sha, out = sys.argv[1:5]
os.chdir(engine)
sys.path.insert(0, engine)

h = hashlib.sha256()
with open(demo, "rb") as f:
    for block in iter(lambda: f.read(1 << 20), b""):
        h.update(block)
if h.hexdigest() != sha:
    print(json.dumps({"error": "DEMO_SHA_MISMATCH"})); sys.exit(2)


def status(pid, key):
    try:
        with open(f"/proc/{pid}/status") as f:
            for line in f:
                if line.startswith(key):
                    return int(line.split()[1])
    except OSError:
        return 0
    return 0


def children(pid):
    found = []
    try:
        for task in os.listdir(f"/proc/{pid}/task"):
            with open(f"/proc/{pid}/task/{task}/children") as f:
                found += [int(x) for x in f.read().split()]
    except OSError:
        pass
    return found


def cgroup(name):
    """cgroup v2 value of this container, or None outside one (e.g. memory.peak)."""
    try:
        with open(f"/sys/fs/cgroup/{name}") as f:
            value = f.read().split()[0]
        return None if value == "max" else int(value)
    except (OSError, ValueError, IndexError):
        return None


me = os.getpid()
samples = []  # (t, parent_rss_kib, child_rss_kib)
cgroup_peak = {"current": 0}
stop = threading.Event()
t0 = time.monotonic()


def sampler():
    while not stop.is_set():
        kids = children(me)
        samples.append((round(time.monotonic() - t0, 2), status(me, "VmRSS:"), sum(status(k, "VmRSS:") for k in kids)))
        current = cgroup("memory.current")
        if current:
            cgroup_peak["current"] = max(cgroup_peak["current"], current)
        stop.wait(0.05)


threading.Thread(target=sampler, daemon=True).start()
stages = []


def mark(name, started):
    stages.append({"stage": name, "s": round(time.monotonic() - started, 3),
                   "parent_rss_mib": round(status(me, "VmRSS:") / 1024, 1),
                   "parent_hwm_mib": round(status(me, "VmHWM:") / 1024, 1)})


import parser_isolated as I
import pathlib
text_info = {}
real_read_text = pathlib.Path.read_text
real_loads = I.json.loads


def read_text(self, *a, **k):
    digest = hashlib.sha256()
    with open(self, "rb") as handle:  # the child's output file, hashed before the parent reads it
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    text_info["child_output_sha256"] = digest.hexdigest()
    started = time.monotonic()
    text = real_read_text(self, *a, **k)
    text_info.update(chars=len(text), str_bytes=sys.getsizeof(text), file_bytes=os.path.getsize(self))
    text_info["bytes_per_char"] = round((text_info["str_bytes"] - 80) / max(1, len(text)), 3)
    mark("read_text", started)
    return text


class JsonProxy:
    def __getattr__(self, name):
        return getattr(json, name)

    def loads(self, text, *a, **k):
        started = time.monotonic()
        value = real_loads(text, *a, **k)
        mark("json.loads", started)
        return value


pathlib.Path.read_text = read_text
I.json = JsonProxy()

started = time.monotonic()
parsed = I.parse_demo_file_isolated(demo, 3600)
mark("parse_demo_file_isolated (total: child + read + loads)", started)
pathlib.Path.read_text = real_read_text

from hot_payload import build_hot_payload
from raw_artifact import ArtifactContext, RawArtifactWriter
from raw_evidence import prepare_evidence
from settings import PARSER_NAME, PARSER_VERSION

# Exactly what app._parse_downloaded builds on the durable path (finalize_raw=False).
started = time.monotonic()
revision = "git:" + "0" * 40
identity = {"name": PARSER_NAME, "version": PARSER_VERSION, "revision": revision,
            "semantic_revision": revision, "build_revision": None}
payload = {"parser": identity, "contract_version": 1, "header": parsed.get("header") or {},
           "players": parsed.get("players") or [], "rounds": parsed.get("rounds") or [],
           "events": parsed.get("events") or [], "warnings": parsed.get("warnings") or [],
           "match_end_evidence": parsed.get("match_end_evidence"),
           "round_trajectories": parsed.get("round_trajectories")}
evidence = prepare_evidence(parsed.get("raw_evidence"), parser=identity, contract_version=1,
                            demo_sha256=sha, file_size=os.path.getsize(demo))
del parsed
mark("payload + prepare_evidence", started)
started = time.monotonic()
hot = build_hot_payload(payload, parser=identity, contract_version=1, demo_sha256=sha,
                        upload_id="00000000-0000-0000-0000-000000000000", evidence=evidence)
hot_text = json.dumps(hot, ensure_ascii=False, sort_keys=True, allow_nan=True)
hot_bytes = len(hot_text)
hot_sha256 = hashlib.sha256(hot_text.encode()).hexdigest()
del hot_text
mark("build_hot_payload", started)

uploaded = {"chunks": 0, "bytes": 0, "chain": hashlib.sha256()}


async def bridge(action, data):
    if action == "raw-artifact-init":
        return {"id": "lab-probe", "status": "initialized", "created_at": None}
    if action == "raw-chunk-prepare":
        uploaded["chunks"] += 1; uploaded["bytes"] += data["byteSize"]
        uploaded["chain"].update(f"{data['section']}:{data['chunkIndex']}:{data['sha256']}:{data['rowCount']};".encode())
        return {"alreadyVerified": True, "path": f"lab/{data['section']}/{data['chunkIndex']}"}
    if action == "raw-artifact-finalize":
        return {"id": "lab-probe", "manifest_storage_path": "lab/manifest", "root_digest": data["rootDigest"],
                "status": "ready", "raw_status": "ready", "audit_status": "approved",
                "total_chunks": uploaded["chunks"], "total_rows": 0, "total_bytes": uploaded["bytes"]}
    raise RuntimeError(action)


writer = RawArtifactWriter(context=ArtifactContext(job_id="lab", upload_id="lab", user_id="lab", attempt_number=1,
                                                   demo_sha256=sha, parser=identity, contract_version=1),
                           bridge=bridge, client=None)
started = time.monotonic()
raw = asyncio.run(writer.write(evidence, performance={}))
mark("RawArtifactWriter.write (serialize + gzip + hash, upload stubbed)", started)
stop.set()
total = round(time.monotonic() - t0, 2)

self_ru = resource.getrusage(resource.RUSAGE_SELF)
child_ru = resource.getrusage(resource.RUSAGE_CHILDREN)
peak_parent = max(s[1] for s in samples) / 1024
peak_child = max(s[2] for s in samples) / 1024
peak_sum = max(s[1] + s[2] for s in samples) / 1024
child_phase_parent = max((s[1] for s in samples if s[2] > 0), default=0) / 1024
print(json.dumps({
    "engine": os.path.basename(engine), "demo_bytes": os.path.getsize(demo), "total_s": total,
    "result_file_bytes": text_info.get("file_bytes"), "result_str_bytes": text_info.get("str_bytes"),
    "result_chars": text_info.get("chars"), "bytes_per_char": text_info.get("bytes_per_char"),
    "hot_bytes": hot_bytes, "hot_sha256": hot_sha256, "raw_chunks": uploaded["chunks"], "raw_gzip_bytes": uploaded["bytes"],
    "raw_chunks_sha256": uploaded["chain"].hexdigest(), "raw_root_digest": raw.get("root_digest"),
    "stages": stages,
    "peak_parent_rss_mib": round(peak_parent, 1), "parent_vmhwm_mib": round(status(me, "VmHWM:") / 1024, 1),
    "peak_child_rss_mib_sampled": round(peak_child, 1),
    "parent_rss_while_child_runs_mib": round(child_phase_parent, 1),
    "peak_parent_plus_child_mib": round(peak_sum, 1),
    "parent_cpu_s": round(self_ru.ru_utime + self_ru.ru_stime, 2),
    "child_cpu_s": round(child_ru.ru_utime + child_ru.ru_stime, 2),
    "child_maxrss_mib": round(child_ru.ru_maxrss / 1024, 1),
    "child_output_sha256": text_info.get("child_output_sha256"),
    "cgroup_memory_current_max_mib": round(cgroup_peak["current"] / 2**20, 1) if cgroup_peak["current"] else None,
    "cgroup_memory_peak_mib": (round(cgroup("memory.peak") / 2**20, 1) if cgroup("memory.peak") else None),
    "cgroup_memory_max_mib": (round(cgroup("memory.max") / 2**20, 1) if cgroup("memory.max") else None),
    "cgroup_cpu_max": open("/sys/fs/cgroup/cpu.max").read().strip() if os.path.exists("/sys/fs/cgroup/cpu.max") else None,
}))
