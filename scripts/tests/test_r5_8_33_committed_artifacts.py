"""R5.8.33 re-pins the runtime after the Server Parser 2.0 release (PR #636), forward-only.

PR #636 integrates the optimized engine B (byte-identical output) and a hash-pinned dependency lock.
Released as ONE Railway deployment of the merge commit d8d76880 (deployment 6f08f497), with the persistent
service source aligned to that commit in the same controlled operation (the source-change deployment
bf5ddb56 was skipped by the watch-pattern freeze and built nothing).
Pins that change: deployment, commit and the parser.py and raw_evidence.py critical blobs. Parser version
0.42.2, adapter.py and every other blob stay.
"""
import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/repin"))
import r5_8_11  # noqa: E402

OLD_DEPLOYMENT = "c372485e-b6b4-4209-8c6b-c4d16678b52d"
NEW_DEPLOYMENT = "6f08f497-8037-457d-adab-7e5c78248aa0"
OLD_COMMIT = "4f7466ec448ed5736ca337224890cd56aae10b85"
NEW_COMMIT = "d8d768802cebb1773fec82451e33229ba9ed2f0c"
OLD_PARSER = "0a039253f2425af661c2830d1aa06f4cd67c3e76"
NEW_PARSER = "56eabe888484f20ab76d3b2c840bf74954357ea9"
OLD_RAW = "3890313eb4855fc58f9636d9688309e3356790b7"
NEW_RAW = "cdf8df739470498075eb1175e71902862ef856d4"
SKIPPED_SOURCE_DEPLOYMENT = "bf5ddb56-ad25-4ed6-ab5f-3a069009036c"
SPEC = json.loads((ROOT / "docs/reference/r5_8_33/spec.json").read_text(encoding="utf-8"))
PREVIOUS = json.loads((ROOT / "docs/reference/r5_8_32/spec.json").read_text(encoding="utf-8"))
MIGRATION = (ROOT / "supabase/migrations/20261214183000_r5_8_33_repin_runtime_release.sql").read_text(encoding="utf-8")
ROLLBACK = (ROOT / "docs/reference/r5_8_33/rollback.sql").read_text(encoding="utf-8")


def _git(*args: str) -> str | None:
    try:
        return subprocess.check_output(("git", *args), cwd=ROOT, text=True, stderr=subprocess.DEVNULL).strip()
    except subprocess.CalledProcessError:
        return None


def test_only_the_server_parser_2_0_release_pins_change():
    assert (PREVIOUS["deployment_id"], SPEC["deployment_id"]) == (OLD_DEPLOYMENT, NEW_DEPLOYMENT)
    assert PREVIOUS["semantic_commit"] == PREVIOUS["build_commit"] == OLD_COMMIT
    assert SPEC["semantic_commit"] == SPEC["build_commit"] == SPEC["deployment_commit"] == NEW_COMMIT
    assert (SPEC["branch"], SPEC["workflow_source_sha"]) == (PREVIOUS["branch"], PREVIOUS["workflow_source_sha"])
    assert SPEC["parser_version"] == PREVIOUS["parser_version"] == "0.42.2"
    changed = {k for k, v in SPEC["critical_hashes"].items() if PREVIOUS["critical_hashes"][k] != v}
    assert changed == {"parser.py", "raw_evidence.py"}
    assert (PREVIOUS["critical_hashes"]["parser.py"], SPEC["critical_hashes"]["parser.py"]) == (OLD_PARSER, NEW_PARSER)
    assert (PREVIOUS["critical_hashes"]["raw_evidence.py"], SPEC["critical_hashes"]["raw_evidence.py"]) == (OLD_RAW, NEW_RAW)
    observed = SPEC["observed"]
    deployment = observed["railway_deployment"]
    assert (deployment["id"], deployment["status"], deployment["commitHash"]) == (NEW_DEPLOYMENT, "SUCCESS", NEW_COMMIT)
    # The persistent source is aligned to the released commit; the source-change deployment built nothing.
    assert deployment["service_source_after_release"]["commitSha"] == NEW_COMMIT
    assert deployment["service_source_after_release"]["rootDirectory"] == "services/cs2-demo-parser"
    assert SKIPPED_SOURCE_DEPLOYMENT in deployment["release_control"] and "SKIPPED" in deployment["release_control"]
    assert str(observed["version_hosts"]).startswith("OBSERVED_2026-12-14")
    assert observed["before"]["deployment_id"] == OLD_DEPLOYMENT
    assert observed["managed_start_state"]["record_parser_runtime_attestation"] == PREVIOUS["recorder_target_md5"]
    assert observed["managed_start_state"]["assert_verified_parser_provenance"] == \
        PREVIOUS["database_target_md5"]["assert_verified_parser_provenance"]


def test_critical_hashes_are_the_blobs_of_the_released_commit():
    if _git("cat-file", "-e", f"{NEW_COMMIT}^{{commit}}") is None:
        return  # shallow checkout without the release commit; the gate checks it remotely
    for name, blob in SPEC["critical_hashes"].items():
        assert _git("rev-parse", f"{NEW_COMMIT}:services/cs2-demo-parser/{name}") == blob, name
    assert _git("merge-base", "--is-ancestor", OLD_COMMIT, NEW_COMMIT) == ""
    requirements = _git("show", f"{NEW_COMMIT}:services/cs2-demo-parser/requirements.txt") or ""
    assert "demoparser2==0.42.2" in requirements.splitlines()


def test_targets_are_the_generator_output():
    md5 = lambda text: hashlib.md5(text.encode()).hexdigest()  # noqa: E731
    assert r5_8_11.target_md5(PREVIOUS) == SPEC["r5_8_32_recorder_target_md5"] == PREVIOUS["recorder_target_md5"]
    assert r5_8_11.target_md5(SPEC) == SPEC["recorder_target_md5"] == "fe6ac66390d7cce23d088d22596232f0"
    for name in r5_8_11.BOUNDARY:
        assert SPEC["r5_8_32_database_target_md5"][name] == PREVIOUS["database_target_md5"][name]
        assert r5_8_11.boundary_target_md5(name, SPEC) == SPEC["database_target_md5"][name]
    # Read-only md5 of the managed definitions after the same substitutions.
    assert SPEC["database_target_md5"]["assert_verified_parser_provenance"] == "3dbe4241184fddc8bd728fa55cbcbc2d"
    assert SPEC["database_target_md5"]["enforce_approved_attestation_workflow"] == \
        PREVIOUS["database_target_md5"]["enforce_approved_attestation_workflow"]
    previous_body = r5_8_11.target_body(PREVIOUS)
    assert (previous_body.count(OLD_DEPLOYMENT), previous_body.count(OLD_COMMIT),
            previous_body.count(OLD_PARSER), previous_body.count(OLD_RAW)) == (1, 4, 1, 1)
    body = r5_8_11.target_body(SPEC)
    assert md5(body) == SPEC["recorder_target_md5"]
    assert (body.count(NEW_DEPLOYMENT), body.count(NEW_COMMIT), body.count(NEW_PARSER), body.count(NEW_RAW)) == (1, 4, 1, 1)
    assert OLD_DEPLOYMENT not in body and OLD_COMMIT not in body and OLD_PARSER not in body and OLD_RAW not in body
    back = body.replace(NEW_DEPLOYMENT, OLD_DEPLOYMENT).replace(NEW_COMMIT, OLD_COMMIT).replace(NEW_PARSER, OLD_PARSER)
    back = back.replace(NEW_RAW, OLD_RAW)
    assert md5(back) == SPEC["r5_8_32_recorder_target_md5"]


def test_migration_is_forward_only_bounded_and_fail_closed():
    statements = [line.strip() for line in MIGRATION.splitlines() if line.strip() and not line.lstrip().startswith("--")]
    assert statements[0] == "BEGIN;" and statements[-1] == "COMMIT;"
    for value in (OLD_DEPLOYMENT, NEW_DEPLOYMENT, OLD_COMMIT, NEW_COMMIT, OLD_PARSER, NEW_PARSER, OLD_RAW, NEW_RAW,
                  SPEC["recorder_target_md5"], SPEC["r5_8_32_recorder_target_md5"],
                  SPEC["database_target_md5"]["assert_verified_parser_provenance"],
                  SPEC["r5_8_32_database_target_md5"]["assert_verified_parser_provenance"],
                  SPEC["database_target_md5"]["enforce_approved_attestation_workflow"]):
        assert value in MIGRATION, value
    for marker in ("R5_8_33_UNEXPECTED_PIN_STATE", "R5_8_33_POSTCONDITION_INVALID",
                   "R5_8_33_FUNCTION_PROPERTIES_CHANGED", "R5_8_33_R5_8_12_WORKFLOW_STATE_MISSING",
                   "R5_8_33_ALREADY_AT_TARGET_STATE",
                   "_counts constant integer[][] := ARRAY[[1, 1], [4, 3], [1, 0], [1, 0]]"):
        assert marker in MIGRATION, marker
    assert "R5_8_32" not in MIGRATION and "0.42.0" not in MIGRATION
    for forbidden in ("CREATE OR REPLACE", "UPDATE public.", "DELETE FROM", "DROP ", "TRUNCATE", "GRANT ", "REVOKE "):
        assert forbidden not in MIGRATION, forbidden
    prior = (ROOT / "supabase/migrations/20261125193500_r5_8_32_repin_runtime_release.sql").read_text(encoding="utf-8")
    assert OLD_DEPLOYMENT in prior and NEW_DEPLOYMENT not in prior and NEW_COMMIT not in prior and NEW_PARSER not in prior and NEW_RAW not in prior


def test_rollback_restores_the_r5_8_32_bodies_and_fails_closed():
    for value in (OLD_DEPLOYMENT, NEW_DEPLOYMENT, OLD_COMMIT, NEW_COMMIT, OLD_PARSER, NEW_PARSER, OLD_RAW, NEW_RAW,
                  SPEC["recorder_target_md5"], SPEC["r5_8_32_recorder_target_md5"],
                  SPEC["database_target_md5"]["assert_verified_parser_provenance"],
                  SPEC["r5_8_32_database_target_md5"]["assert_verified_parser_provenance"]):
        assert value in ROLLBACK, value
    assert "R5_8_33_ROLLBACK_UNEXPECTED_PIN_STATE" in ROLLBACK
    assert "R5_8_33_ROLLBACK_POSTCONDITION_INVALID" in ROLLBACK
    for forbidden in ("UPDATE public.", "DELETE FROM", "DROP ", "TRUNCATE", "GRANT ", "REVOKE "):
        assert forbidden not in ROLLBACK, forbidden


def test_every_active_repository_pin_names_the_released_runtime():
    """R5.8.33's deployment is historical since R5.8.34 (deployment-only re-pin after the rollback drill); its
    commit is historical since R5.8.35. Its parser.py and raw_evidence.py blobs and parser version stay active."""
    r5834 = json.loads((ROOT / "docs/reference/r5_8_34/spec.json").read_text(encoding="utf-8"))
    assert r5834["observed"]["before"]["deployment_id"] == NEW_DEPLOYMENT
    assert (r5834["semantic_commit"], r5834["build_commit"]) == (NEW_COMMIT, NEW_COMMIT)
    assert r5834["critical_hashes"] == SPEC["critical_hashes"]
    # R5.8.35 (GamePro Ops parser) moved commit, deployment and the worker.py/settings.py blobs on.
    successor = json.loads((ROOT / "docs/reference/r5_8_35/spec.json").read_text(encoding="utf-8"))  # active head
    assert successor["observed"]["before"]["deployment_id"] == r5834["deployment_id"]
    for path in ("scripts/parser_runtime_attestation.py", "scripts/h3e91_live_preflight.py",
                 "src/lib/parserAttestation.ts"):
        text = (ROOT / path).read_text(encoding="utf-8")
        assert successor["deployment_id"] in text, path
        assert NEW_DEPLOYMENT not in text and OLD_DEPLOYMENT not in text, path
        assert NEW_COMMIT not in text and OLD_COMMIT not in text, path
    adapter = (ROOT / "src/lib/pipeline/parser/adapter.ts").read_text(encoding="utf-8")
    assert f'DEPLOYED_WORKER_REVISION = "git:{successor["semantic_commit"]}"' in adapter
    assert f'DEPLOYED_WORKER_BUILD_REVISION = "git:{successor["build_commit"]}"' in adapter
    for path in ("scripts/parser_runtime_attestation.py", "src/lib/parserAttestation.ts"):
        text = (ROOT / path).read_text(encoding="utf-8")
        assert NEW_PARSER in text and OLD_PARSER not in text, path
        assert NEW_RAW in text and OLD_RAW not in text, path


def test_migration_comments_name_only_the_released_runtime():
    """The COMMENT statements are metadata read by people and audits: they must describe R5.8.33 only."""
    comments = MIGRATION[MIGRATION.index("COMMENT ON FUNCTION"):]
    assert comments.count("IS 'R5.8.33 re-pinned") == 2
    for value in (NEW_DEPLOYMENT, NEW_COMMIT, NEW_PARSER, NEW_RAW, "demoparser2 0.42.2"):
        assert value in comments, value
    for value in (OLD_DEPLOYMENT, OLD_COMMIT, OLD_PARSER, OLD_RAW, "R5.8.32", "0.42.0"):
        assert value not in comments, value
    rollback_comments = ROLLBACK[ROLLBACK.index("COMMENT ON FUNCTION"):]
    assert rollback_comments.count("IS 'R5.8.32 re-pinned") == 2
    assert NEW_DEPLOYMENT not in rollback_comments and NEW_COMMIT not in rollback_comments
