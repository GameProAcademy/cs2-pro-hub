"""Engine A end to end on a synthetic, corrupted demo (needs the exact production packages).

The demo is the CS2 magic followed by zeros: the official parser must reject it and the lab
must report the official error class, through the official child-process boundary.
"""
import json
import subprocess
import sys
from pathlib import Path

import pytest

LAB = Path(__file__).resolve().parents[1]
pytest.importorskip("demoparser2")


def test_engine_a_reports_the_official_error_for_a_corrupted_demo(tmp_path):
    demo = tmp_path / "bad.dem"
    demo.write_bytes(b"PBDEMS2\0" + bytes(4096))
    identity = tmp_path / "id.json"
    identity.write_text(json.dumps({"name": "demoparser2", "version": "0.42.2",
                                    "revision": "parser-lab:test", "semantic_revision": "parser-lab:test",
                                    "build_revision": "parser-lab:test"}))
    out = tmp_path / "out.json"
    subprocess.run([sys.executable, str(LAB / "engine_a" / "run_engine_a.py"), str(demo), str(out), str(identity)],
                   check=True, timeout=300)
    doc = json.loads(out.read_text())
    meta = json.loads(Path(str(out) + ".meta.json").read_text())
    assert doc["ok"] is False
    assert doc["error_type"] in ("CorruptedDemoError", "InvalidDemoError", "UnsupportedDemoError")
    assert meta["usage"]["children_maxrss_bytes"] > 0  # the official parser child really ran
    assert set(meta["stages_ms"]) >= {"hash_ms", "total_ms"}
