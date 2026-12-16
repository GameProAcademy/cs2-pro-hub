import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const adminSource = readFileSync(resolve("src/lib/pipeline-admin.functions.ts"), "utf8");
const storageSource = readFileSync(resolve("src/lib/pipeline/storage.server.ts"), "utf8");

describe("G.6-R.3 controlled replay contract", () => {
  it("routes same-attempt admin retry through the lifecycle RPC", () => {
    const retryBlock = adminSource.slice(
      adminSource.indexOf("export const adminRetryDemoJob"),
      adminSource.indexOf("const controlledReplayInput"),
    );
    expect(retryBlock).toContain('rpc("retry_demo_job"');
    expect(retryBlock).not.toContain('.update({\n        status: "pending"');
  });

  it("reserves and finalizes attempt 9 through dedicated transactional RPCs", () => {
    const replayBlock = adminSource.slice(adminSource.indexOf("adminCreateControlledDemoReplay"));
    expect(replayBlock).toContain('"reserve_controlled_demo_replay_attempt_9"');
    expect(replayBlock).toContain('"finalize_controlled_demo_replay_attempt_9"');
    expect(replayBlock).not.toContain('"reserve_demo_upload"');
    expect(replayBlock).not.toContain('rpc("enqueue_demo_job"');
    expect(replayBlock).toContain('Number(reserved["attempt_number"]) !== 9');
    expect(replayBlock).toContain("_provenance_id: data.provenanceId");
    expect(replayBlock).toContain("_admin_user_id: (context as Ctx).userId");
    expect(replayBlock).toContain("_reservation_id: requestedReservationId");
    expect(replayBlock).toContain("_reservation_id: reservationId");
    expect(replayBlock).toContain('typeof reserved["reservation_id"] === "string"');
    expect(replayBlock).toContain('reservationStatus === "ENQUEUED"');
    expect(replayBlock).toContain('copyOutcome: "ALREADY_VERIFIED"');
    expect(replayBlock).toContain('queued["audit_status"] !== "RECORDED"');
    expect(replayBlock).not.toContain('.from("demo_jobs").insert');
    expect(replayBlock).not.toContain('.from("uploads").insert');
    expect(replayBlock).not.toContain('.from("admin_audit_logs").insert');
  });

  it("uses server-side copy and verifies ownership, size, hash, and source preservation", () => {
    const copyBlock = storageSource.slice(
      storageSource.indexOf("copyDemoVerified"),
      storageSource.indexOf("/** Removes only"),
    );
    expect(copyBlock).toContain("assertDemoStoragePath(args.sourcePath");
    expect(copyBlock).toContain("assertDemoStoragePath(");
    // W3: the server-side copy goes through copyDemoObject (Supabase `.copy` in Lovable, verified R2
    // copy on the Worker); both branches stay server-side and never delete the source.
    expect(copyBlock).toContain("copyDemoObject(args.sourcePath, args.destinationPath");
    const helper = storageSource.slice(
      storageSource.indexOf("async function copyDemoObject"),
      storageSource.indexOf("/** Copies an owned DEM"),
    );
    expect(helper).toContain(".copy(source, destination)");
    expect(helper).toContain("copyObjectVerified(r2, source, destination)");
    expect(helper).not.toContain(".remove(");
    expect(helper).not.toContain("delete");
    expect(copyBlock).toContain("computeStoredDemoSha256(args.destinationPath)");
    expect(copyBlock).toContain("computeStoredDemoSha256(args.sourcePath)");
    expect(copyBlock).toContain("SOURCE_NOT_PRESERVED");
    expect(copyBlock).not.toContain(".remove(");
  });
});
