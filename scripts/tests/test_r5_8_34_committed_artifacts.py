"""R5.8.34 re-pins only the Railway deployment after the R5.8.33 rollback drill, forward-only.

The owner-authorized drill redeployed the c372485e build and then the 6f08f497 build; Railway gives every
redeploy a new id, so the serving deployment is 5808f41e: the same image and the same commit d8d76880.
Pins that change: the deployment only. Commit, critical blobs and parser version stay those of R5.8.33.
"""
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/repin"))
import r5_8_11  # noqa: E402

OLD_DEPLOYMENT = "6f08f497-8037-457d-adab-7e5c78248aa0"
NEW_DEPLOYMENT = "5808f41e-e9e2-447a-967e-6973aebcc3a1"
COMMIT = "d8d768802cebb1773fec82451e33229ba9ed2f0c"
SPEC = json.loads((ROOT / "docs/reference/r5_8_34/spec.json").read_text(encoding="utf-8"))
PREVIOUS = json.loads((ROOT / "docs/reference/r5_8_33/spec.json").read_text(encoding="utf-8"))
MIGRATION = (ROOT / "supabase/migrations/20261214220000_r5_8_34_repin_runtime_release.sql").read_text(encoding="utf-8")
ROLLBACK = (ROOT / "docs/reference/r5_8_34/rollback.sql").read_text(encoding="utf-8")


def test_only_the_deployment_pin_changes():
    assert (PREVIOUS["deployment_id"], SPEC["deployment_id"]) == (OLD_DEPLOYMENT, NEW_DEPLOYMENT)
    for key in ("semantic_commit", "build_commit", "deployment_commit", "branch", "workflow_source_sha", "parser_version",
                "critical_hashes"):
        assert SPEC[key] == PREVIOUS[key], key
    assert SPEC["semantic_commit"] == COMMIT
    observed = SPEC["observed"]
    assert (observed["railway_deployment"]["id"], observed["railway_deployment"]["status"],
            observed["railway_deployment"]["commitHash"]) == (NEW_DEPLOYMENT, "SUCCESS", COMMIT)
    assert observed["before"]["deployment_id"] == OLD_DEPLOYMENT
    assert observed["managed_start_state"]["record_parser_runtime_attestation"] == PREVIOUS["recorder_target_md5"]
    assert observed["managed_start_state"]["assert_verified_parser_provenance"] == \
        PREVIOUS["database_target_md5"]["assert_verified_parser_provenance"]
    assert "R5_8_34_DRY_RUN_OK_ROLLED_BACK" in observed["production_dry_run"]


def test_targets_are_the_generator_output():
    md5 = lambda text: hashlib.md5(text.encode()).hexdigest()  # noqa: E731
    assert r5_8_11.target_md5(PREVIOUS) == SPEC["r5_8_33_recorder_target_md5"] == PREVIOUS["recorder_target_md5"]
    assert r5_8_11.target_md5(SPEC) == SPEC["recorder_target_md5"] == "dc84c4578c4d3ba163cbee98ef573285"
    assert SPEC["database_target_md5"]["assert_verified_parser_provenance"] == "15c15e439125ef320684d859e6cdf353"
    assert SPEC["database_target_md5"]["enforce_approved_attestation_workflow"] == \
        PREVIOUS["database_target_md5"]["enforce_approved_attestation_workflow"]
    for name in r5_8_11.BOUNDARY:
        assert SPEC["r5_8_33_database_target_md5"][name] == PREVIOUS["database_target_md5"][name]
        assert r5_8_11.boundary_target_md5(name, SPEC) == SPEC["database_target_md5"][name]
    body = r5_8_11.target_body(SPEC)
    assert md5(body) == SPEC["recorder_target_md5"]
    assert (body.count(NEW_DEPLOYMENT), body.count(COMMIT)) == (1, 4) and OLD_DEPLOYMENT not in body
    assert md5(body.replace(NEW_DEPLOYMENT, OLD_DEPLOYMENT)) == PREVIOUS["recorder_target_md5"]


def test_migration_is_forward_only_bounded_and_fail_closed():
    statements = [line.strip() for line in MIGRATION.splitlines() if line.strip() and not line.lstrip().startswith("--")]
    assert statements[0] == "BEGIN;" and statements[-1] == "COMMIT;"
    for value in (OLD_DEPLOYMENT, NEW_DEPLOYMENT, SPEC["recorder_target_md5"], PREVIOUS["recorder_target_md5"],
                  SPEC["database_target_md5"]["assert_verified_parser_provenance"],
                  PREVIOUS["database_target_md5"]["assert_verified_parser_provenance"],
                  SPEC["database_target_md5"]["enforce_approved_attestation_workflow"],
                  "_counts constant integer[][] := ARRAY[[1, 1]]",
                  "R5_8_34_UNEXPECTED_PIN_STATE", "R5_8_34_POSTCONDITION_INVALID",
                  "R5_8_34_FUNCTION_PROPERTIES_CHANGED", "R5_8_34_ALREADY_AT_TARGET_STATE"):
        assert value in MIGRATION, value
    assert "R5_8_33" not in MIGRATION
    for forbidden in ("CREATE OR REPLACE", "UPDATE public.", "DELETE FROM", "DROP ", "TRUNCATE", "GRANT ", "REVOKE "):
        assert forbidden not in MIGRATION, forbidden
    comments = MIGRATION[MIGRATION.index("COMMENT ON FUNCTION"):]
    assert comments.count("IS 'R5.8.34 re-pinned") == 2 and OLD_DEPLOYMENT not in comments


def test_rollback_restores_the_r5_8_33_bodies_and_fails_closed():
    for value in (OLD_DEPLOYMENT, NEW_DEPLOYMENT, SPEC["recorder_target_md5"], PREVIOUS["recorder_target_md5"],
                  SPEC["database_target_md5"]["assert_verified_parser_provenance"],
                  PREVIOUS["database_target_md5"]["assert_verified_parser_provenance"],
                  "R5_8_34_ROLLBACK_UNEXPECTED_PIN_STATE", "R5_8_34_ROLLBACK_POSTCONDITION_INVALID"):
        assert value in ROLLBACK, value
    rollback_comments = ROLLBACK[ROLLBACK.index("COMMENT ON FUNCTION"):]
    assert rollback_comments.count("IS 'R5.8.33 re-pinned") == 2 and NEW_DEPLOYMENT not in rollback_comments
    for forbidden in ("UPDATE public.", "DELETE FROM", "DROP ", "TRUNCATE", "GRANT ", "REVOKE "):
        assert forbidden not in ROLLBACK, forbidden


def test_every_active_repository_pin_names_the_released_runtime():
    """R5.8.34 is historical since R5.8.35 (GamePro Ops parser): no active pin may still name its deployment or
    commit, and every active pin names the R5.8.35 head."""
    successor = json.loads((ROOT / "docs/reference/r5_8_35/spec.json").read_text(encoding="utf-8"))  # active head
    assert successor["observed"]["before"]["deployment_id"] == NEW_DEPLOYMENT
    for path in ("scripts/parser_runtime_attestation.py", "scripts/h3e91_live_preflight.py", "src/lib/parserAttestation.ts"):
        text = (ROOT / path).read_text(encoding="utf-8")
        assert successor["deployment_id"] in text, path
        assert NEW_DEPLOYMENT not in text and OLD_DEPLOYMENT not in text, path
        assert COMMIT not in text, path
    adapter = (ROOT / "src/lib/pipeline/parser/adapter.ts").read_text(encoding="utf-8")
    assert f'DEPLOYED_WORKER_REVISION = "git:{successor["semantic_commit"]}"' in adapter
