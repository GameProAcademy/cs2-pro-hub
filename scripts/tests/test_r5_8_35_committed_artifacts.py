"""R5.8.35 re-pins the attestation recorder and provenance assertion to the GamePro Ops parser.

The CS2 PRO cutover moved the parser to Railway project 7307eceb (service daa98665, environment d6810adb) behind
parser.gamepro.network. The worker tree is unchanged (df89b1f5); semantic git:cccdacc, build git:158c9d6, served
by deployment 557fe0a4. worker.py and settings.py blobs differ from R5.8.34; parser.py, adapter.py and
raw_evidence.py do not.
"""
import hashlib
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/repin"))
import r5_8_35 as g  # noqa: E402

MIGRATION_PATH = ROOT / "supabase/migrations/20261218040000_r5_8_35_repin_gamepro_ops_parser.sql"
MIGRATION = MIGRATION_PATH.read_text(encoding="utf-8")
ROLLBACK = (ROOT / "docs/reference/r5_8_35/rollback.sql").read_text(encoding="utf-8")
OLD_VALUES = (g.DEPLOYMENT_OLD, g.PROJECT_OLD, g.SERVICE_OLD, g.ENVIRONMENT_OLD, g.WORKER_OLD, g.SETTINGS_OLD,
              g.SEMANTIC_OLD)
md5 = lambda text: hashlib.md5(text.encode()).hexdigest()  # noqa: E731


def _git(*args: str) -> str:
    return subprocess.check_output(("git", *args), cwd=ROOT, text=True).strip()


def test_start_bodies_are_the_r5_8_34_targets():
    assert g.START_MD5[g.RECORDER] == "dc84c4578c4d3ba163cbee98ef573285"
    assert g.START_MD5[g.ASSERTION] == "15c15e439125ef320684d859e6cdf353"
    for function in (g.RECORDER, g.ASSERTION):
        assert md5(g.start_body(function)) == g.START_MD5[function]


def test_targets_replace_every_old_pin_in_context():
    assert g.target_md5(g.RECORDER) == "c97a7e4f06c6359a13c875363d86f758"
    assert g.target_md5(g.ASSERTION) == "d6299e122f4e781378f338dea1779f56"
    recorder = g.target_body(g.RECORDER)
    for value in OLD_VALUES:
        assert value not in recorder, value
    assert recorder.count(g.SEMANTIC_NEW) == 2 and recorder.count(g.BUILD_NEW) == 2
    for value in (g.DEPLOYMENT_NEW, g.PROJECT_NEW, g.SERVICE_NEW, g.ENVIRONMENT_NEW, g.WORKER_NEW, g.SETTINGS_NEW):
        assert recorder.count(value) == 1, value
    assertion = g.target_body(g.ASSERTION)
    assert g.DEPLOYMENT_OLD not in assertion and g.SEMANTIC_OLD not in assertion
    assert assertion.count(g.SEMANTIC_NEW) == 2 and assertion.count(g.BUILD_NEW) == 1


def test_pins_match_the_repository():
    for commit in (g.SEMANTIC_NEW, g.BUILD_NEW):
        assert _git("rev-parse", f"{commit}:{g.WORKER_DIR}") == g.WORKER_TREE
    assert _git("rev-parse", f"{g.BUILD_NEW}:{g.WORKER_DIR}/worker.py") == g.WORKER_NEW
    assert _git("rev-parse", f"{g.BUILD_NEW}:{g.WORKER_DIR}/settings.py") == g.SETTINGS_NEW
    _git("merge-base", "--is-ancestor", g.SEMANTIC_NEW, g.BUILD_NEW)


def test_committed_sql_is_the_generator_output():
    assert MIGRATION == g.migration_sql()
    assert ROLLBACK == g.rollback_sql()


def test_migration_is_forward_only_bounded_and_fail_closed():
    statements = [line.strip() for line in MIGRATION.splitlines() if line.strip() and not line.lstrip().startswith("--")]
    assert statements[0] == "BEGIN;" and statements[-1] == "COMMIT;"
    for value in ("R5_8_35_UNEXPECTED_PIN_STATE", "R5_8_35_POSTCONDITION_INVALID", "R5_8_35_FUNCTION_PROPERTIES_CHANGED",
                  "R5_8_35_ALREADY_AT_TARGET_STATE", g.START_MD5[g.RECORDER], g.START_MD5[g.ASSERTION],
                  g.target_md5(g.RECORDER), g.target_md5(g.ASSERTION)):
        assert value in MIGRATION, value
    for forbidden in ("CREATE OR REPLACE", "UPDATE public.", "DELETE FROM", "DROP ", "TRUNCATE", "GRANT ", "REVOKE "):
        assert forbidden not in MIGRATION, forbidden
    comments = MIGRATION[MIGRATION.index("COMMENT ON FUNCTION"):]
    assert comments.count("IS 'R5.8.35 re-pinned") == 2 and g.DEPLOYMENT_OLD not in comments


def test_rollback_restores_the_r5_8_34_bodies():
    for value in ("R5_8_35_ROLLBACK_UNEXPECTED_PIN_STATE", "R5_8_35_ROLLBACK_POSTCONDITION_INVALID",
                  g.START_MD5[g.RECORDER], g.START_MD5[g.ASSERTION]):
        assert value in ROLLBACK, value
    comments = ROLLBACK[ROLLBACK.index("COMMENT ON FUNCTION"):]
    assert comments.count("IS 'R5.8.34 re-pinned") == 2 and g.DEPLOYMENT_NEW not in comments


def test_every_active_repository_pin_names_the_gamepro_ops_runtime():
    old_domain = "https://cs2-demo-parser-production.up.railway.app"
    for path in ("scripts/parser_runtime_attestation.py", "scripts/h3e91_live_preflight.py",
                 "src/lib/parserAttestation.ts", "scripts/ci/h3e_activation_gate.py",
                 "src/lib/pipeline/parser/remoteParser.server.ts"):
        text = (ROOT / path).read_text(encoding="utf-8")
        assert old_domain not in text, path
        for value in (g.DEPLOYMENT_OLD, g.PROJECT_OLD, g.SERVICE_OLD, g.ENVIRONMENT_OLD):
            assert value not in text, (path, value)
    for path in ("scripts/parser_runtime_attestation.py", "scripts/h3e91_live_preflight.py", "src/lib/parserAttestation.ts"):
        text = (ROOT / path).read_text(encoding="utf-8")
        assert g.DEPLOYMENT_NEW in text and g.SEMANTIC_NEW in text and g.BUILD_NEW in text, path
    adapter = (ROOT / "src/lib/pipeline/parser/adapter.ts").read_text(encoding="utf-8")
    assert f'DEPLOYED_WORKER_REVISION = "git:{g.SEMANTIC_NEW}"' in adapter
    assert f'DEPLOYED_WORKER_BUILD_REVISION = "git:{g.BUILD_NEW}"' in adapter
