"""R5.8.31 re-pins the runtime after the PM4 round-economy telemetry release (PR #319), forward-only.

PR #319 makes parser.py read cash_spent_this_round at each round end and attach the spend per player and
the human player_disconnect ticks to each round_end event; raw_evidence.py maps the player_disconnect
fields. Released as ONE Railway deployment of the merge commit 0c646583 (deployment 584ea563), with the
persistent service source aligned to that commit in the same controlled operation (the source-change
deployment 90e6a5d5 was skipped by the watch-pattern freeze and built nothing).
Pins that change: deployment, commit and the parser.py and raw_evidence.py critical blobs. Parser version
0.42.2 and every other blob stay.
"""
import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/repin"))
import r5_8_11  # noqa: E402

OLD_DEPLOYMENT = "3335c88d-2a0f-461c-8919-5d6086b518fd"
NEW_DEPLOYMENT = "584ea563-f978-476a-9ba6-9984d16ca0ab"
OLD_COMMIT = "768646ea76646219b1749f9fd2e757703292a24c"
NEW_COMMIT = "0c646583dc98426d4a2298a8797658253ad565c0"
OLD_PARSER = "bc30a72f6e8429387f0945d781a9ecc1c65dcb3a"
NEW_PARSER = "421dfd9563ae1a7950d4d5a4229556a1e20df17d"
OLD_RAW = "81c0f7e5d690fcf9796838eaad6901446901a586"
NEW_RAW = "3890313eb4855fc58f9636d9688309e3356790b7"
SKIPPED_SOURCE_DEPLOYMENT = "90e6a5d5-4ced-4aec-a275-046c1439b9f4"
SPEC = json.loads((ROOT / "docs/reference/r5_8_31/spec.json").read_text(encoding="utf-8"))
PREVIOUS = json.loads((ROOT / "docs/reference/r5_8_30/spec.json").read_text(encoding="utf-8"))
MIGRATION = (ROOT / "supabase/migrations/20261117235000_r5_8_31_repin_runtime_release.sql").read_text(encoding="utf-8")
ROLLBACK = (ROOT / "docs/reference/r5_8_31/rollback.sql").read_text(encoding="utf-8")


def _git(*args: str) -> str | None:
    try:
        return subprocess.check_output(("git", *args), cwd=ROOT, text=True, stderr=subprocess.DEVNULL).strip()
    except subprocess.CalledProcessError:
        return None


def test_only_the_pm4_round_economy_release_pins_change():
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
    assert str(observed["version_hosts"]).startswith("PROVEN_AFTER_REPIN_BY_THE_H3E_ACTIVATION_GATE")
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
    assert r5_8_11.target_md5(PREVIOUS) == SPEC["r5_8_30_recorder_target_md5"] == PREVIOUS["recorder_target_md5"]
    assert r5_8_11.target_md5(SPEC) == SPEC["recorder_target_md5"] == "515f433f919370312dbe9a8a60c9dd31"
    for name in r5_8_11.BOUNDARY:
        assert SPEC["r5_8_30_database_target_md5"][name] == PREVIOUS["database_target_md5"][name]
        assert r5_8_11.boundary_target_md5(name, SPEC) == SPEC["database_target_md5"][name]
    # Read-only md5 of the managed definitions after the same substitutions.
    assert SPEC["database_target_md5"]["assert_verified_parser_provenance"] == "e35c5ff8903e331f7b47214665fcab31"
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
    assert md5(back) == SPEC["r5_8_30_recorder_target_md5"]


def test_migration_is_forward_only_bounded_and_fail_closed():
    statements = [line.strip() for line in MIGRATION.splitlines() if line.strip() and not line.lstrip().startswith("--")]
    assert statements[0] == "BEGIN;" and statements[-1] == "COMMIT;"
    for value in (OLD_DEPLOYMENT, NEW_DEPLOYMENT, OLD_COMMIT, NEW_COMMIT, OLD_PARSER, NEW_PARSER, OLD_RAW, NEW_RAW,
                  SPEC["recorder_target_md5"], SPEC["r5_8_30_recorder_target_md5"],
                  SPEC["database_target_md5"]["assert_verified_parser_provenance"],
                  SPEC["r5_8_30_database_target_md5"]["assert_verified_parser_provenance"],
                  SPEC["database_target_md5"]["enforce_approved_attestation_workflow"]):
        assert value in MIGRATION, value
    for marker in ("R5_8_31_UNEXPECTED_PIN_STATE", "R5_8_31_POSTCONDITION_INVALID",
                   "R5_8_31_FUNCTION_PROPERTIES_CHANGED", "R5_8_31_R5_8_12_WORKFLOW_STATE_MISSING",
                   "R5_8_31_ALREADY_AT_TARGET_STATE",
                   "_counts constant integer[][] := ARRAY[[1, 1], [4, 3], [1, 0], [1, 0]]"):
        assert marker in MIGRATION, marker
    assert "R5_8_30" not in MIGRATION and "0.42.0" not in MIGRATION
    for forbidden in ("CREATE OR REPLACE", "UPDATE public.", "DELETE FROM", "DROP ", "TRUNCATE", "GRANT ", "REVOKE "):
        assert forbidden not in MIGRATION, forbidden
    prior = (ROOT / "supabase/migrations/20261117120000_r5_8_30_repin_runtime_release.sql").read_text(encoding="utf-8")
    assert OLD_DEPLOYMENT in prior and NEW_DEPLOYMENT not in prior and NEW_COMMIT not in prior and NEW_PARSER not in prior and NEW_RAW not in prior


def test_rollback_restores_the_r5_8_30_bodies_and_fails_closed():
    for value in (OLD_DEPLOYMENT, NEW_DEPLOYMENT, OLD_COMMIT, NEW_COMMIT, OLD_PARSER, NEW_PARSER, OLD_RAW, NEW_RAW,
                  SPEC["recorder_target_md5"], SPEC["r5_8_30_recorder_target_md5"],
                  SPEC["database_target_md5"]["assert_verified_parser_provenance"],
                  SPEC["r5_8_30_database_target_md5"]["assert_verified_parser_provenance"]):
        assert value in ROLLBACK, value
    assert "R5_8_31_ROLLBACK_UNEXPECTED_PIN_STATE" in ROLLBACK
    assert "R5_8_31_ROLLBACK_POSTCONDITION_INVALID" in ROLLBACK
    for forbidden in ("UPDATE public.", "DELETE FROM", "DROP ", "TRUNCATE", "GRANT ", "REVOKE "):
        assert forbidden not in ROLLBACK, forbidden


def test_every_active_repository_pin_names_the_released_runtime():
    """R5.8.31 is historical since R5.8.32 (R-07 round winner evidence): no active pin may still name it."""
    r5832 = json.loads((ROOT / "docs/reference/r5_8_32/spec.json").read_text(encoding="utf-8"))
    assert r5832["observed"]["before"]["deployment_id"] == NEW_DEPLOYMENT
    r5833 = json.loads((ROOT / "docs/reference/r5_8_33/spec.json").read_text(encoding="utf-8"))
    assert r5833["observed"]["before"]["deployment_id"] == r5832["deployment_id"]
    r5834 = json.loads((ROOT / "docs/reference/r5_8_34/spec.json").read_text(encoding="utf-8"))
    assert r5834["observed"]["before"]["deployment_id"] == r5833["deployment_id"]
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
    # parser.py moved on in R5.8.32 and again, with raw_evidence.py, in R5.8.33 (Server Parser 2.0).
    for path in ("scripts/parser_runtime_attestation.py", "src/lib/parserAttestation.ts"):
        text = (ROOT / path).read_text(encoding="utf-8")
        assert NEW_RAW not in text and OLD_RAW not in text, path
        assert NEW_PARSER not in text and OLD_PARSER not in text, path
        for name, blob in successor["critical_hashes"].items():
            assert blob in text, (path, name)


def test_migration_comments_name_only_the_released_runtime():
    """The COMMENT statements are metadata read by people and audits: they must describe R5.8.31 only."""
    comments = MIGRATION[MIGRATION.index("COMMENT ON FUNCTION"):]
    assert comments.count("IS 'R5.8.31 re-pinned") == 2
    for value in (NEW_DEPLOYMENT, NEW_COMMIT, NEW_PARSER, NEW_RAW, "demoparser2 0.42.2"):
        assert value in comments, value
    for value in (OLD_DEPLOYMENT, OLD_COMMIT, OLD_PARSER, OLD_RAW, "R5.8.30", "0.42.0"):
        assert value not in comments, value
    rollback_comments = ROLLBACK[ROLLBACK.index("COMMENT ON FUNCTION"):]
    assert rollback_comments.count("IS 'R5.8.30 re-pinned") == 2
    assert NEW_DEPLOYMENT not in rollback_comments and NEW_COMMIT not in rollback_comments
