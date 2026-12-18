#!/usr/bin/env python3
"""Build deterministic independent parser-runtime evidence; never writes provenance."""
from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
import subprocess
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
REPOSITORY = "GameProAcademy/cs2-pro-hub"
BRANCH = "main"
# Semantic revision: first main commit whose worker tree (df89b1f5) is the served one (R5.8.35: the
# GamePro Ops parser declares PARSER_REVISION git:cccdacc).
COMMIT = "cccdacc76888f1bbae076f86da1a353ebcf04ff5"
# Build revision: exact source commit embedded in the served Railway image (/version build.commit and
# parser.build_revision; PARSER_BUILD_REVISION is set to it, so declared_revision_matches is true).
BUILD_COMMIT = "158c9d64c2fd6813094c9805e71b416416ade76d"
# Active successful Railway deployment of the GamePro Ops parser (parser.gamepro.network).
DEPLOYMENT = "557fe0a4-50cc-4d34-874a-0cde994a0116"
# Source commit Railway built that deployment from (/version build.commit). Its worker tree is
# byte-identical to COMMIT's (git tree df89b1f5), so the critical hashes below hold for both.
DEPLOYMENT_SOURCE_COMMIT = "158c9d64c2fd6813094c9805e71b416416ade76d"
PROJECT = "7307eceb-00dc-4b8f-b000-f2779215320e"
SERVICE = "daa98665-d600-4c1d-b455-7ab71ee3981c"
ENVIRONMENT = "d6810adb-47df-42b9-938e-818cb7f82c3c"
RAILWAY_DOMAIN = "https://cs2-demo-parser-staging-production.up.railway.app"
EXPECTED_HASHES = {
    "services/cs2-demo-parser/parser.py": "56eabe888484f20ab76d3b2c840bf74954357ea9",
    "services/cs2-demo-parser/adapter.py": "b95b430f3783e7f637c8321eff0f86618a1525a6",
    "services/cs2-demo-parser/worker.py": "a360d895a33f8c8d65e048f27685c98fcc20ec37",
    "services/cs2-demo-parser/raw_evidence.py": "cdf8df739470498075eb1175e71902862ef856d4",
    "services/cs2-demo-parser/settings.py": "12d861a46c71c37329f898daadc78bbcb4f724b2",
}
IDENTITY_FIELDS = ("name", "version", "revision", "semantic_revision", "build_revision")
WORKFLOW_PATH = ".github/workflows/parser-runtime-attestation.yml"
WORKFLOW_REGISTRY_PATH = "scripts/approved_attestation_workflow.json"
INVENTORY_DIGEST = "cf0549c2dfbdc4df25b42ce8204edf8705071c586e99696e9ef596c1e742d7b1"
MATRIX_DIGEST = "a276b0306c05ca6a2555db8b3c055bff2df6262b3e2bafccf6d1b5cca8425702"
MAPPING_RELEASE_ID = "cf0549c2-dfbd-c4df-25b4-2ce8204edf87"


def stable_json(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def digest(value: Any) -> str:
    return hashlib.sha256(stable_json(value).encode()).hexdigest()


def git_value(*args: str) -> str:
    return subprocess.check_output(("git", *args), cwd=ROOT, text=True).strip()


def git_object_bytes(spec: str) -> bytes:
    return subprocess.check_output(("git", "cat-file", "blob", spec), cwd=ROOT)


def git_blob_sha1(data: bytes) -> str:
    return hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()


def approved_workflow_identity(workflow_commit: str) -> dict[str, str]:
    registry = json.loads((ROOT / WORKFLOW_REGISTRY_PATH).read_text(encoding="utf-8"))
    path = registry.get("path")
    expected_sha = registry.get("source_sha")
    if path != WORKFLOW_PATH or not isinstance(expected_sha, str):
        raise ValueError("ATTESTATION_WORKFLOW_REGISTRY_INVALID")
    observed_sha = git_blob_sha1(git_object_bytes(f"{workflow_commit}:{path}"))
    if observed_sha != expected_sha:
        raise ValueError("ATTESTATION_WORKFLOW_VERSION_NOT_APPROVED")
    return {"workflow_path": path, "workflow_source_sha": observed_sha}


def fetch_json(url: str, *, data: bytes | None = None, headers: dict[str, str] | None = None) -> dict[str, Any]:
    request_headers = {"User-Agent": "gamepro-parser-attestor/2", **(headers or {})}
    request = urllib.request.Request(url, data=data, headers=request_headers, method="POST" if data else "GET")
    try:
        with urllib.request.urlopen(request, timeout=20) as response:  # noqa: S310 - pinned HTTPS endpoints
            payload = json.load(response)
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")[:2000]
        raise ValueError(f"RAILWAY_API_HTTP_{exc.code}:{body}") from exc
    if not isinstance(payload, dict):
        raise ValueError("RUNTIME_RESPONSE_INVALID")
    return payload


def railway_deployment_evidence(token: str) -> dict[str, Any]:
    if len(token) < 20:
        raise ValueError("RAILWAY_API_TOKEN_MISSING")
    query = """query DeploymentEvidence($id: String!) { deployment(id: $id) { id status projectId serviceId environmentId meta } }"""
    response = fetch_json(
        "https://backboard.railway.com/graphql/v2",
        data=stable_json({"query": query, "variables": {"id": DEPLOYMENT}}).encode(),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    )
    if response.get("errors"):
        raise ValueError("RAILWAY_API_QUERY_FAILED")
    deployment = (response.get("data") or {}).get("deployment")
    if not isinstance(deployment, dict):
        raise ValueError("RAILWAY_DEPLOYMENT_NOT_FOUND")
    meta = deployment.get("meta") if isinstance(deployment.get("meta"), dict) else {}
    observed = {
        "deployment_id": deployment.get("id"),
        "project_id": deployment.get("projectId"),
        "service_id": deployment.get("serviceId"),
        "environment_id": deployment.get("environmentId"),
        "deployment_status": deployment.get("status"),
        "source_repository": meta.get("repo") or meta.get("repository"),
        "source_branch": meta.get("branch"),
        "source_commit": meta.get("commitHash") or meta.get("commit"),
    }
    expected = {
        "deployment_id": DEPLOYMENT, "project_id": PROJECT, "service_id": SERVICE,
        "environment_id": ENVIRONMENT, "deployment_status": "SUCCESS",
        "source_repository": REPOSITORY, "source_branch": BRANCH, "source_commit": DEPLOYMENT_SOURCE_COMMIT,
    }
    if observed != expected:
        raise ValueError("RAILWAY_DEPLOYMENT_BINDING_MISMATCH")
    proof = {
        **observed,
        "verification_source": "RAILWAY_API",
        "independently_verified": True,
        "observed_at": datetime.now(timezone.utc).isoformat(),
    }
    proof["query_digest"] = digest({"query": query, "observed": observed})
    return proof


def runtime_identity(payload: dict[str, Any]) -> dict[str, Any]:
    parser = payload.get("parser") if isinstance(payload.get("parser"), dict) else payload
    result = {field: parser.get(field) for field in IDENTITY_FIELDS}
    result["contract_version"] = payload.get("contract_version", payload.get("contractVersion"))
    return result


def release_gate_evidence(
    *,
    runtime_identity_verified: bool,
    github_identity_verified: bool,
    railway_identity_verified: bool,
    runtime_version_verified: bool,
    custom_domain_verified: bool,
    critical_hashes_verified: bool,
    mapping_artifact_verified: bool,
) -> dict[str, Any]:
    # Only mark a gate VERIFIED when this attestation execution itself has
    # produced the corresponding objective evidence. Server-side state,
    # production DEM state and Canonical state remain separate gates.
    blocked = {"status": "BLOCKED", "evidence_ref": "NOT_PROVEN"}
    evidence = {key: dict(blocked) for key in (
        "parser_runtime_identity", "provenance_verified", "provenance_fresh",
        "provenance_immutable", "attestation_valid", "github_source_identity",
        "railway_deployment_identity", "runtime_version", "custom_domain_binding",
        "critical_file_hashes", "canonical_scoped_field_gate", "tick_domain",
        "real_demo_authorization", "attempt_sequencing", "cleanup_safety",
        "retry_safety", "storage_copy_safety", "no_attempt_10_plus",
        "no_canonical_contamination", "unresolved_required_mapping", "ci",
    )}

    proven = {
        "parser_runtime_identity": (runtime_identity_verified, "payload.runtime_identity"),
        "github_source_identity": (github_identity_verified, "payload.workflow_identity"),
        "railway_deployment_identity": (railway_identity_verified, "payload.deployment_evidence"),
        "runtime_version": (runtime_version_verified, "payload.runtime_identity"),
        "custom_domain_binding": (custom_domain_verified, "payload.custom_domain_version"),
        "critical_file_hashes": (critical_hashes_verified, "payload.critical_file_hashes"),
    }
    for key, (verified, evidence_ref) in proven.items():
        if verified:
            evidence[key] = {"status": "VERIFIED", "evidence_ref": evidence_ref}

    # The mapping artifact itself may be independently verified, but the
    # mapping gate remains BLOCKED until canonical authorization/admission is
    # proven. This status is consumed by the server-side attestation contract.
    evidence["mapping_inventory"] = {
        "status": "BLOCKED",
        "evidence_ref": "payload.mapping_release" if mapping_artifact_verified else "NOT_PROVEN",
        "inventory_digest": INVENTORY_DIGEST,
        "matrix_digest": MATRIX_DIGEST,
        "row_count": 105,
        "authorized_count": 0,
        "generic_count": 0,
        "verified_count": 0,
        "release_id": MAPPING_RELEASE_ID,
        "inventory_version": "canonical-demo-v2",
    }
    return evidence


def mapping_authority_matches_artifact() -> bool:
    inventory_path = ROOT / "docs/client-parser/canonical-mapping-inventory.json"
    matrix_path = ROOT / "docs/client-parser/reconciled-field-matrix.json"
    inventory = json.loads(inventory_path.read_text(encoding="utf-8"))
    matrix = json.loads(matrix_path.read_text(encoding="utf-8"))
    return (
        inventory.get("digest") == INVENTORY_DIGEST
        and inventory.get("matrixDigest") == MATRIX_DIGEST
        and matrix.get("digest") == MATRIX_DIGEST
        and len(inventory.get("rows", [])) == 105
        and all(row.get("canonicalAuthorization") is False for row in inventory["rows"])
    )


def build_attestation() -> dict[str, Any]:
    statuses: list[str] = []
    mapping_artifact_verified = mapping_authority_matches_artifact()
    if not mapping_artifact_verified:
        statuses.append("CANONICAL_MAPPING_AUTHORITY_MISMATCH")
    repository = os.getenv("GITHUB_REPOSITORY", "")
    ref_name = os.getenv("GITHUB_REF_NAME", "")
    trigger_commit_sha = os.getenv("GITHUB_SHA", "")
    workflow_file_commit_sha = os.getenv("GITHUB_WORKFLOW_SHA", "")
    event = os.getenv("GITHUB_EVENT_NAME", "")
    run_id = os.getenv("GITHUB_RUN_ID", "")
    run_attempt = os.getenv("GITHUB_RUN_ATTEMPT", "")
    workflow_ref = os.getenv("GITHUB_WORKFLOW_REF", "")
    try:
        workflow_source = approved_workflow_identity(workflow_file_commit_sha)
    except (ValueError, OSError, subprocess.CalledProcessError):
        workflow_source = {"workflow_path": WORKFLOW_PATH, "workflow_source_sha": None}
        statuses.append("ATTESTATION_WORKFLOW_VERSION_NOT_APPROVED")
    # The attestor source is deliberately main; the Railway runtime branch is
    # fetched separately as immutable evidence. This prevents workflow source
    # and deployed runtime identity from being conflated.
    if ref_name != "main":
        statuses.append("GITHUB_ATTESTOR_SOURCE_REF_MISMATCH")
    if repository != REPOSITORY:
        statuses.append("GITHUB_SOURCE_IDENTITY_MISMATCH")
    if event != "workflow_dispatch" or not run_id or not run_attempt:
        statuses.append("GITHUB_WORKFLOW_IDENTITY_MISSING")
    if not re.fullmatch(r"[0-9a-f]{40}", trigger_commit_sha):
        statuses.append("GITHUB_TRIGGER_COMMIT_INVALID")
    if not re.fullmatch(r"[0-9a-f]{40}", workflow_file_commit_sha):
        statuses.append("GITHUB_WORKFLOW_FILE_COMMIT_INVALID")
    workflow_source_verified = workflow_source.get("workflow_source_sha") is not None
    expected_workflow_ref = f"{REPOSITORY}/{WORKFLOW_PATH}@"
    if not workflow_ref.startswith(expected_workflow_ref):
        statuses.append("GITHUB_WORKFLOW_REF_MISMATCH")

    try:
        git_value("cat-file", "-e", f"{COMMIT}^{{commit}}")
        tree = git_value("rev-parse", f"{COMMIT}^{{tree}}")
    except subprocess.CalledProcessError:
        tree = None
        statuses.append("RUNTIME_GIT_COMMIT_NOT_FOUND")
    runtime_ref = f"refs/remotes/origin/{BRANCH}"
    try:
        subprocess.check_call(
            ("git", "merge-base", "--is-ancestor", COMMIT, runtime_ref),
            cwd=ROOT,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        branch_contains_commit = True
    except subprocess.CalledProcessError:
        branch_contains_commit = False
        statuses.append("RUNTIME_BRANCH_DOES_NOT_CONTAIN_COMMIT")

    # Critical source hashes attest the exact deployed source commit, not the semantic
    # demoparser revision. The runtime can report semantic revision 5703... while
    # Railway deploys source commit 91a...; conflating these identities caused the
    # server-side recorder to reject otherwise valid post-A9.1 evidence.
    observed_hashes: dict[str, dict[str, Any]] = {}
    for path, expected in EXPECTED_HASHES.items():
        try:
            observed = git_blob_sha1(git_object_bytes(f"{DEPLOYMENT_SOURCE_COMMIT}:{path}"))
        except subprocess.CalledProcessError:
            observed = None
        observed_hashes[path] = {"expected": expected, "observed": observed, "match": observed == expected}
        if observed != expected:
            statuses.append(f"CRITICAL_HASH_MISMATCH:{path}")

    custom_version = fetch_json("https://parser.gamepro.network/version")
    custom_health = fetch_json("https://parser.gamepro.network/health")
    railway_version = fetch_json(f"{RAILWAY_DOMAIN}/version")
    railway_health = fetch_json(f"{RAILWAY_DOMAIN}/health")
    custom_identity = runtime_identity(custom_version)
    railway_identity = runtime_identity(railway_version)
    expected_identity = {
        "name": "demoparser2", "version": "0.42.2", "revision": f"git:{COMMIT}",
        "semantic_revision": f"git:{COMMIT}", "build_revision": f"git:{BUILD_COMMIT}", "contract_version": 1,
    }
    if custom_identity != expected_identity or railway_identity != expected_identity or custom_identity != railway_identity:
        statuses.append("RUNTIME_IDENTITY_MISMATCH")

    deployment_evidence: dict[str, Any] | None = None
    railway_token = os.getenv("RAILWAY_API_TOKEN", "")
    try:
        deployment_evidence = railway_deployment_evidence(railway_token)
    except (ValueError, OSError):
        statuses.append("BLOCKED_EXTERNAL_PROOF")

    payload = {
        "schema_version": 3,
        "attested_at": datetime.now(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z"),
        "nonce": secrets.token_hex(32),
        "repository": REPOSITORY, "railway_branch": BRANCH,
        "git_commit": COMMIT, "git_tree": tree, "deployment_id": DEPLOYMENT,
        "railway_project_id": PROJECT, "railway_service_id": SERVICE,
        "railway_environment_id": ENVIRONMENT,
        "deployment_source_commit": DEPLOYMENT_SOURCE_COMMIT,
        "parser_name": "demoparser2",
        "parser_version": "0.42.2", "contract_version": 1,
        "semantic_revision": f"git:{COMMIT}", "build_revision": f"git:{BUILD_COMMIT}",
        "runtime_health": {"custom": custom_health, "railway": railway_health},
        "custom_domain_version": custom_identity, "railway_domain_version": railway_identity,
        "critical_file_hashes": observed_hashes, "deployment_evidence": deployment_evidence,
        "attestor_source_identity": {
            "repository": REPOSITORY,
            "branch": "main",
            "workflow_sha": workflow_file_commit_sha,
            "trigger_commit_sha": trigger_commit_sha,
            "workflow_file_commit_sha": workflow_file_commit_sha,
            "workflow_path": WORKFLOW_PATH,
            "workflow_source_sha": workflow_source.get("workflow_source_sha"),
        },
        "runtime_identity": {"repository": REPOSITORY, "branch": BRANCH, "commit": COMMIT,
                             "tree": tree, "branch_contains_commit": branch_contains_commit},
        "workflow_identity": {"provider": "github_actions", "repository": repository,
                              "ref_name": ref_name, "workflow_ref": workflow_ref,
                              "run_id": run_id, "run_attempt": run_attempt, "workflow_sha": workflow_file_commit_sha,
                               "trigger_commit_sha": trigger_commit_sha,
                               "workflow_file_commit_sha": workflow_file_commit_sha,
                               "event_name": event, **workflow_source},
        "release_gate_evidence": release_gate_evidence(
            runtime_identity_verified=(
                branch_contains_commit
                and custom_identity == expected_identity
                and railway_identity == expected_identity
                and custom_identity == railway_identity
            ),
            github_identity_verified=(
                repository == REPOSITORY
                and ref_name == "main"
                and event == "workflow_dispatch"
                and bool(run_id)
                and bool(run_attempt)
                and bool(re.fullmatch(r"[0-9a-f]{40}", trigger_commit_sha))
                and bool(re.fullmatch(r"[0-9a-f]{40}", workflow_file_commit_sha))
                and workflow_ref.startswith(expected_workflow_ref)
                and workflow_source_verified
                and workflow_source.get("workflow_source_sha") == json.loads((ROOT / WORKFLOW_REGISTRY_PATH).read_text(encoding="utf-8")).get("source_sha")
            ),
            railway_identity_verified=(
                deployment_evidence is not None
                and deployment_evidence.get("deployment_id") == DEPLOYMENT
                and deployment_evidence.get("project_id") == PROJECT
                and deployment_evidence.get("service_id") == SERVICE
                and deployment_evidence.get("environment_id") == ENVIRONMENT
                and deployment_evidence.get("deployment_status") == "SUCCESS"
                and deployment_evidence.get("source_repository") == REPOSITORY
                and deployment_evidence.get("source_branch") == BRANCH
                and deployment_evidence.get("source_commit") == DEPLOYMENT_SOURCE_COMMIT
            ),
            runtime_version_verified=(
                custom_identity == expected_identity
                and railway_identity == expected_identity
                and custom_identity == railway_identity
            ),
            custom_domain_verified=(
                custom_identity == expected_identity
                and isinstance(custom_version, dict)
                and isinstance(custom_health, dict)
            ),
            critical_hashes_verified=(bool(EXPECTED_HASHES) and len(observed_hashes) == len(EXPECTED_HASHES)
                                     and all(item["match"] for item in observed_hashes.values())),
            mapping_artifact_verified=mapping_artifact_verified,
        ),
        "mapping_release": {
            "release_id": MAPPING_RELEASE_ID,
            "inventory_version": "canonical-demo-v2",
            "inventory_digest": INVENTORY_DIGEST,
            "matrix_digest": MATRIX_DIGEST,
            "row_count": 105,
            "generic_count": 0,
            "authorized_count": 0,
            "verified_count": 0,
            "status": "BLOCKED",
        },
    }
    attestation_digest = digest(payload)
    return {"status": "VERIFIED" if not statuses else "BLOCKED", "blockers": sorted(set(statuses)),
            "attestation_digest": attestation_digest, "payload": payload}


def main() -> int:
    output = Path(sys.argv[1] if len(sys.argv) > 1 else "parser-runtime-attestation.json")
    try:
        result = build_attestation()
    except Exception as exc:  # fail closed while preserving a machine-readable artifact
        result = {"status": "FAILED", "blockers": [f"{type(exc).__name__}:{exc}"], "payload": None,
                  "attestation_digest": None}
    output.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(result["status"])
    if result.get("blockers"):
        print("BLOCKERS=" + "|".join(result["blockers"]))
    return 0 if result["status"] == "VERIFIED" else 1


if __name__ == "__main__":
    raise SystemExit(main())
