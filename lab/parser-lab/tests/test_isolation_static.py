"""Static isolation checks of the lab code (CI): no production client, address or credential."""
import re
from pathlib import Path

import isolation

LAB = Path(__file__).resolve().parents[1]
OWN_CODE = [p for p in LAB.rglob("*") if p.is_file() and p.suffix in (".py", ".ts", ".mjs", ".sh", ".html")
            and "official" not in p.parts and "dist" not in p.parts and "node_modules" not in p.parts
            and "tests" not in p.parts]
FORBIDDEN = re.compile(r"psycopg|asyncpg|sqlalchemy|pgmq|supabase-js|createClient\(|SUPABASE_SERVICE_ROLE|"
                       r"DEMO_PIPELINE_BRIDGE|\.supabase\.co|storage/v1|rest/v1", re.I)


def test_lab_code_has_no_production_client_or_address():
    hits = []
    for path in OWN_CODE:
        text = path.read_text(encoding="utf-8", errors="replace")
        for line_no, line in enumerate(text.splitlines(), 1):
            if FORBIDDEN.search(line) and path.name not in ("isolation.py", "build.mjs"):
                hits.append(f"{path.relative_to(LAB)}:{line_no}")
    assert not hits, hits


def test_only_production_reference_is_the_negative_probe():
    refs = [p.relative_to(LAB).as_posix() for p in OWN_CODE
            if "parser.gamepro.network" in p.read_text(encoding="utf-8", errors="replace")]
    assert refs == ["server/isolation.py"]


def test_environment_check_flags_production_variables(monkeypatch):
    monkeypatch.setenv("DEMO_PARSER_TOKEN", "x")
    assert isolation.environment_check()["status"] == "FAIL"
    monkeypatch.delenv("DEMO_PARSER_TOKEN")
    monkeypatch.setenv("SUPABASE_ANYTHING", "x")
    assert isolation.environment_check()["status"] == "FAIL"


def test_comparator_bundle_build_stubs_the_database_client():
    text = (LAB / "comparator" / "build.mjs").read_text()
    assert "integrations\\/supabase\\/client\\.server" in text and "throw new Error" in text
    assert "@supabase" in text  # the build fails if Supabase code reaches the bundle


def test_dockerfile_does_not_touch_the_production_worker():
    text = (LAB / "Dockerfile").read_text()
    assert "COPY services/cs2-demo-parser ./services/cs2-demo-parser" in text  # web stage, read-only input
    assert "@sha256:191083cdf6c7bda8c76158983163ead5d5cf7b77cf3033e805bb0f5296f51b4b" in text
