"""Provenance of the official engine clone: byte-identical to the deployed commit, manifest current."""
import json
import subprocess
import sys
from pathlib import Path

import pytest

LAB = Path(__file__).resolve().parents[1]
REPO = LAB.parents[1]
MANIFEST = json.loads((LAB / "engine_a" / "MANIFEST.json").read_text())


def _git_show(path: str) -> bytes | None:
    try:
        return subprocess.run(["git", "-C", str(REPO), "show", f"{MANIFEST['sourceCommit']}:{path}"],
                              check=True, capture_output=True).stdout
    except (subprocess.CalledProcessError, FileNotFoundError):
        return None


def test_manifest_is_current():
    result = subprocess.run([sys.executable, str(LAB / "tools" / "make_manifest.py"), "--check"],
                            capture_output=True, text=True)
    assert result.returncode == 0, result.stderr


def test_manifest_points_at_the_deployed_commit():
    assert MANIFEST["sourceCommit"] == "4f7466ec448ed5736ca337224890cd56aae10b85"
    assert MANIFEST["sourceDeployment"] == "c372485e-b6b4-4209-8c6b-c4d16678b52d"
    assert "demoparser2==0.42.2" in MANIFEST["packages"]
    assert "numpy==2.5.5" in MANIFEST["packages"] and "polars==2.2.0" in MANIFEST["packages"]


@pytest.mark.parametrize("name", sorted(MANIFEST["files"]))
def test_official_files_are_byte_identical_to_the_deployed_commit(name):
    original = _git_show(f"services/cs2-demo-parser/{name}")
    if original is None:
        pytest.skip("deployed commit not available in this checkout (fetch-depth)")
    assert (LAB / "engine_a" / "official" / name).read_bytes() == original


def test_runtime_allowlist_of_the_production_image_is_cloned():
    dockerfile = _git_show("services/cs2-demo-parser/Dockerfile")
    if dockerfile is None:
        pytest.skip("deployed commit not available in this checkout")
    line = next(l for l in dockerfile.decode().splitlines() if l.startswith("COPY adapter.py"))
    allowlisted = set(line.split()[1:-1])
    assert allowlisted <= set(MANIFEST["files"])
