import { describe, expect, it } from "vitest";
import { DEPLOYED_WORKER_BUILD_REVISION } from "@/lib/pipeline/parser/adapter";
import {
  PARSER_ATTESTATION_EXPECTED,
  PARSER_ATTESTATION_OIDC,
  validateParserAttestationOidcClaims,
  validateParserAttestationPayload,
} from "@/lib/parserAttestation";

const triggerCommit = "62023bbd603af1fb697f01055b392fc2ed80260e";
const workflowFileCommit = "700e792cec0b97d9dd3b0e595ebe444aec599090";
const tree = "1111111111111111111111111111111111111111";
const queryDigest = "2222222222222222222222222222222222222222222222222222222222222222";

function workflowIdentity() {
  return {
    repository: PARSER_ATTESTATION_EXPECTED.repository,
    ref_name: PARSER_ATTESTATION_EXPECTED.attestorBranch,
    workflow_ref: PARSER_ATTESTATION_EXPECTED.workflowRef,
    run_id: "123456789",
    run_attempt: "1",
    workflow_sha: workflowFileCommit,
    trigger_commit_sha: triggerCommit,
    workflow_file_commit_sha: workflowFileCommit,
    event_name: PARSER_ATTESTATION_OIDC.eventName,
    workflow_path: PARSER_ATTESTATION_EXPECTED.workflowPath,
    workflow_source_sha: PARSER_ATTESTATION_EXPECTED.workflowSourceSha,
  };
}

describe("parser runtime attestation SHA binding", () => {
  it("keeps semantic revision and build commit as distinct immutable identities", () => {
    // Two separately pinned identities. In R5.8.18 (D29 parser release, controlled deploy of
    // the exact merge commit) they coincide: the released commit is the one that changed the
    // worker tree. R5.8.13 had distinct values (diagnostics-only build on top of the semantic), and so
    // does R5.8.35 (GamePro Ops parser: semantic cccdacc, build 158c9d6, same worker tree df89b1f5).
    expect(PARSER_ATTESTATION_EXPECTED.commit).toBe("cccdacc76888f1bbae076f86da1a353ebcf04ff5");
    expect(PARSER_ATTESTATION_EXPECTED.buildCommit).toBe(
      "158c9d64c2fd6813094c9805e71b416416ade76d",
    );
    expect(Object.keys(PARSER_ATTESTATION_EXPECTED)).toEqual(
      expect.arrayContaining(["commit", "buildCommit", "deploymentSourceCommit"]),
    );
    expect(PARSER_ATTESTATION_EXPECTED.deploymentSourceCommit).toBe(
      PARSER_ATTESTATION_EXPECTED.buildCommit,
    );
    expect(DEPLOYED_WORKER_BUILD_REVISION).toBe(`git:${PARSER_ATTESTATION_EXPECTED.buildCommit}`);
  });

  it("documents the exact critical-file allowlist and verified worker blob hash", () => {
    const hashes = {
      "services/cs2-demo-parser/parser.py": "56eabe888484f20ab76d3b2c840bf74954357ea9",
      "services/cs2-demo-parser/adapter.py": "b95b430f3783e7f637c8321eff0f86618a1525a6",
      "services/cs2-demo-parser/worker.py": "a360d895a33f8c8d65e048f27685c98fcc20ec37",
      "services/cs2-demo-parser/raw_evidence.py": "cdf8df739470498075eb1175e71902862ef856d4",
      "services/cs2-demo-parser/settings.py": "12d861a46c71c37329f898daadc78bbcb4f724b2",
    };
    expect(Object.keys(hashes).sort()).toEqual([
      "services/cs2-demo-parser/adapter.py",
      "services/cs2-demo-parser/parser.py",
      "services/cs2-demo-parser/raw_evidence.py",
      "services/cs2-demo-parser/settings.py",
      "services/cs2-demo-parser/worker.py",
    ]);
    expect(hashes["services/cs2-demo-parser/worker.py"]).toBe(
      "a360d895a33f8c8d65e048f27685c98fcc20ec37",
    );
  });

  it("accepts distinct trigger and workflow-file commits when both are bound correctly", () => {
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: PARSER_ATTESTATION_OIDC.issuer,
      aud: PARSER_ATTESTATION_OIDC.audience,
      repository: PARSER_ATTESTATION_EXPECTED.repository,
      repository_id: PARSER_ATTESTATION_OIDC.repositoryId,
      repository_owner: PARSER_ATTESTATION_OIDC.repositoryOwner,
      repository_owner_id: PARSER_ATTESTATION_OIDC.repositoryOwnerId,
      ref: PARSER_ATTESTATION_OIDC.branchRef,
      workflow_ref: PARSER_ATTESTATION_EXPECTED.workflowRef,
      sub: PARSER_ATTESTATION_OIDC.subject,
      event_name: PARSER_ATTESTATION_OIDC.eventName,
      sha: triggerCommit,
      workflow_sha: workflowFileCommit,
      run_id: "123456789",
      run_attempt: "1",
      exp: now + 120,
      iat: now,
    };

    expect(validateParserAttestationOidcClaims(claims, workflowIdentity(), now)).toEqual([]);
  });

  it("rejects a workflow-file SHA that is not the approved workflow-file commit", () => {
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: PARSER_ATTESTATION_OIDC.issuer,
      aud: PARSER_ATTESTATION_OIDC.audience,
      repository: PARSER_ATTESTATION_EXPECTED.repository,
      repository_id: PARSER_ATTESTATION_OIDC.repositoryId,
      repository_owner: PARSER_ATTESTATION_OIDC.repositoryOwner,
      repository_owner_id: PARSER_ATTESTATION_OIDC.repositoryOwnerId,
      ref: PARSER_ATTESTATION_OIDC.branchRef,
      workflow_ref: PARSER_ATTESTATION_EXPECTED.workflowRef,
      sub: PARSER_ATTESTATION_OIDC.subject,
      event_name: PARSER_ATTESTATION_OIDC.eventName,
      sha: triggerCommit,
      workflow_sha: workflowFileCommit,
      run_id: "123456789",
      run_attempt: "1",
      exp: now + 120,
      iat: now,
    };
    const identity = {
      ...workflowIdentity(),
      workflow_file_commit_sha: "3333333333333333333333333333333333333333",
    };

    expect(validateParserAttestationOidcClaims(claims, identity, now)).toContain(
      "OIDC_CLAIMS_MISMATCH",
    );
  });

  it("accepts payloads with distinct trigger and workflow-file commits", () => {
    const expected = PARSER_ATTESTATION_EXPECTED;
    const hashes = {
      "services/cs2-demo-parser/parser.py": {
        observed: "56eabe888484f20ab76d3b2c840bf74954357ea9",
        match: true,
      },
      "services/cs2-demo-parser/adapter.py": {
        observed: "b95b430f3783e7f637c8321eff0f86618a1525a6",
        match: true,
      },
      "services/cs2-demo-parser/worker.py": {
        observed: "a360d895a33f8c8d65e048f27685c98fcc20ec37",
        match: true,
      },
      "services/cs2-demo-parser/raw_evidence.py": {
        observed: "cdf8df739470498075eb1175e71902862ef856d4",
        match: true,
      },
      "services/cs2-demo-parser/settings.py": {
        observed: "12d861a46c71c37329f898daadc78bbcb4f724b2",
        match: true,
      },
    };
    const runtimeVersion = {
      name: expected.parser,
      version: expected.parserVersion,
      contract_version: expected.contractVersion,
      semantic_revision: `git:${expected.commit}`,
      build_revision: `git:${expected.buildCommit}`,
    };

    const payload = {
      schema_version: 3,
      repository: expected.repository,
      railway_branch: expected.branch,
      git_commit: expected.commit,
      deployment_id: expected.deploymentId,
      railway_project_id: expected.projectId,
      railway_service_id: expected.serviceId,
      railway_environment_id: expected.environmentId,
      workflow_identity: workflowIdentity(),
      attestor_source_identity: {
        repository: PARSER_ATTESTATION_EXPECTED.repository,
        branch: PARSER_ATTESTATION_EXPECTED.attestorBranch,
        workflow_ref: PARSER_ATTESTATION_EXPECTED.workflowRef,
        workflow_sha: workflowFileCommit,
        trigger_commit_sha: triggerCommit,
        workflow_file_commit_sha: workflowFileCommit,
        event_name: PARSER_ATTESTATION_OIDC.eventName,
        workflow_path: PARSER_ATTESTATION_EXPECTED.workflowPath,
        workflow_source_sha: PARSER_ATTESTATION_EXPECTED.workflowSourceSha,
      },
      release_gate_evidence: {
        mapping_inventory: { status: "BLOCKED", evidence_ref: "payload.mapping_release" },
      },
      attested_at: new Date().toISOString(),
      nonce: "a".repeat(64),
      parser_name: expected.parser,
      parser_version: expected.parserVersion,
      contract_version: expected.contractVersion,
      semantic_revision: `git:${expected.commit}`,
      build_revision: `git:${expected.buildCommit}`,
      runtime_identity: {
        repository: expected.repository,
        branch: expected.branch,
        commit: expected.commit,
        branch_contains_commit: true,
        tree,
      },
      deployment_evidence: {
        verification_source: "RAILWAY_API",
        independently_verified: true,
        deployment_id: expected.deploymentId,
        project_id: expected.projectId,
        service_id: expected.serviceId,
        environment_id: expected.environmentId,
        source_branch: expected.branch,
        source_commit: expected.deploymentSourceCommit,
        deployment_status: "SUCCESS",
        query_digest: queryDigest,
      },
      custom_domain_version: runtimeVersion,
      railway_domain_version: runtimeVersion,
      critical_file_hashes: hashes,
      mapping_release: {
        release_id: expected.mappingReleaseId,
        inventory_version: expected.inventoryVersion,
        inventory_digest: expected.inventoryDigest,
        matrix_digest: expected.matrixDigest,
        row_count: 105,
        generic_count: 0,
        authorized_count: 0,
        verified_count: 0,
        status: "BLOCKED",
      },
    };

    expect(validateParserAttestationPayload(payload)).toEqual([]);

    const wrongWorkerHash = {
      ...payload,
      critical_file_hashes: {
        ...hashes,
        "services/cs2-demo-parser/worker.py": {
          observed: "ab5fba0c8c2d9e17db9c04df7c2050416d2216f9",
          match: true,
        },
      },
    };
    expect(validateParserAttestationPayload(wrongWorkerHash)).toContain(
      "CRITICAL_HASH_MISMATCH:services/cs2-demo-parser/worker.py",
    );

    const extraHash = {
      ...payload,
      critical_file_hashes: {
        ...hashes,
        "services/cs2-demo-parser/unapproved.py": {
          observed: "3333333333333333333333333333333333333333",
          match: true,
        },
      },
    };
    expect(validateParserAttestationPayload(extraHash)).toContain(
      "CRITICAL_HASH_ALLOWLIST_MISMATCH",
    );
  });
});
