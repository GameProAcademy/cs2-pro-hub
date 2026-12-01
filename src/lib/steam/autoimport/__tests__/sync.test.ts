import { describe, expect, it } from "vitest";

import { encodeShareCode } from "../shareCode";
import { encryptAuthCode } from "../crypto.server";
import type { WalkOptions, WalkResult } from "../historyApi.server";
import {
  nextAuthorizationState,
  runDueSteamAutoSyncs,
  runHistorySync,
  type AuthorizationRow,
  type DiscoveredInsert,
  type SteamStore,
} from "../sync.server";

const KEY = "33".repeat(32);
const env = (flag?: string) => (name: string) =>
  name === "STEAM_HISTORY_ENC_KEY_V1"
    ? KEY
    : name === "STEAM_AUTOIMPORT_ENABLED"
      ? flag
      : undefined;
const USER = "00000000-0000-4000-8000-0000000000aa";
const STEAM = "76561198000000042";
const code = (n: number) =>
  encodeShareCode({
    matchId: String(3_000_000_000_000_000_000n + BigInt(n)),
    reservationId: String(n * 7),
    tvPort: 27015,
  });

async function makeStore(overrides: Partial<AuthorizationRow> = {}) {
  const sealed = await encryptAuthCode(
    "AB12-CD34E-FG56",
    { userId: USER, steamId64: STEAM },
    env(),
  );
  const auth: AuthorizationRow = {
    user_id: USER,
    steam_id64: STEAM,
    auth_code_ciphertext: sealed.ciphertext,
    auth_code_iv: sealed.iv,
    auth_code_key_version: sealed.keyVersion,
    status: "active",
    cursor_share_code: code(0),
    auto_sync: true,
    consecutive_failures: 0,
    ...overrides,
  };
  const matches = new Map<string, DiscoveredInsert>();
  const log: string[] = [];
  const runs: Record<string, unknown>[] = [];
  const store: SteamStore & {
    auth: AuthorizationRow;
    matches: typeof matches;
    log: string[];
    runs: typeof runs;
  } = {
    auth,
    matches,
    log,
    runs,
    async getAuthorization() {
      return { ...auth };
    },
    async updateAuthorization(_u, patch) {
      Object.assign(auth, patch);
      if ("cursor_share_code" in patch) log.push(`cursor:${patch["cursor_share_code"]}`);
    },
    async upsertDiscovered(row) {
      log.push(`match:${row.valve_match_id}`);
      if (matches.has(row.valve_match_id)) return false;
      matches.set(row.valve_match_id, row);
      return true;
    },
    async startRun() {
      runs.push({});
      return "run-1";
    },
    async finishRun(_id, patch) {
      Object.assign(runs[runs.length - 1]!, patch);
    },
    async listDueUserIds() {
      return [USER];
    },
  };
  return store;
}

/** Fake walk that replays the real contract: persist first, then report. */
function fakeWalk(codes: string[], stop: WalkResult["stopReason"]) {
  const seen: WalkOptions[] = [];
  const walk = async (opts: WalkOptions): Promise<WalkResult> => {
    seen.push(opts);
    for (const c of codes) {
      if (opts.shouldContinue && !(await opts.shouldContinue())) {
        return {
          discovered: [],
          lastConfirmedCode: opts.startCode,
          stopReason: "revoked",
          partial: true,
          pages: 0,
          httpStatuses: [],
        };
      }
      await opts.onDiscovered(c);
    }
    return {
      discovered: codes,
      lastConfirmedCode: codes.at(-1) ?? opts.startCode,
      stopReason: stop,
      partial: stop !== "end_of_chain",
      pages: codes.length + 1,
      httpStatuses: [200, 202],
    };
  };
  return { walk, seen };
}

describe("runHistorySync", () => {
  it("persists each match BEFORE moving the cursor and decrypts the code only in memory", async () => {
    const store = await makeStore();
    const { walk, seen } = fakeWalk([code(1), code(2)], "end_of_chain");
    const out = await runHistorySync(
      { store, apiKey: "k", walk, env: env() },
      { userId: USER, trigger: "manual" },
    );
    expect(out).toMatchObject({ ok: true, newMatches: 2, stopReason: "end_of_chain" });
    expect(seen[0]!.authCode).toBe("AB12-CD34E-FG56");
    expect(seen[0]!.startCode).toBe(code(0));
    expect(store.log).toEqual([
      "match:3000000000000000001",
      `cursor:${code(1)}`,
      "match:3000000000000000002",
      `cursor:${code(2)}`,
    ]);
    expect((store.auth as unknown as Record<string, unknown>)["last_success_at"]).toBeTruthy();
    expect(store.runs[0]).toMatchObject({ stop_reason: "end_of_chain", new_matches: 2 });
  });

  it("is idempotent: a repeated code is not counted twice", async () => {
    const store = await makeStore();
    await runHistorySync(
      { store, apiKey: "k", walk: fakeWalk([code(1)], "end_of_chain").walk, env: env() },
      { userId: USER, trigger: "manual" },
    );
    const again = await runHistorySync(
      { store, apiKey: "k", walk: fakeWalk([code(1)], "end_of_chain").walk, env: env() },
      { userId: USER, trigger: "manual" },
    );
    expect(again).toMatchObject({ ok: true, newMatches: 0 });
    expect(store.matches.size).toBe(1);
  });

  it("a code Valve rejects is erased and the authorization becomes invalid", async () => {
    const store = await makeStore();
    await runHistorySync(
      { store, apiKey: "k", walk: fakeWalk([], "authorization_invalid").walk, env: env() },
      { userId: USER, trigger: "scheduled" },
    );
    expect(store.auth.status).toBe("invalid");
    expect(store.auth.auth_code_ciphertext).toBeNull();
    expect(store.auth.auth_code_iv).toBeNull();
  });

  it("an expired / rejected cursor keeps the code and asks for a new match token", async () => {
    for (const stop of ["invalid_cursor", "expired_initial_code"] as const) {
      const store = await makeStore();
      await runHistorySync(
        { store, apiKey: "k", walk: fakeWalk([], stop).walk, env: env() },
        { userId: USER, trigger: "manual" },
      );
      expect(store.auth.status).toBe("cursor_expired");
      expect(store.auth.auth_code_ciphertext).not.toBeNull();
    }
  });

  it("stops between pages when the player revokes during a run", async () => {
    const store = await makeStore();
    const { walk } = fakeWalk([code(1), code(2)], "end_of_chain");
    const revoking: typeof walk = async (opts) =>
      walk({
        ...opts,
        onDiscovered: async (c) => {
          await opts.onDiscovered(c);
          store.auth.status = "revoked";
        },
      });
    const out = await runHistorySync(
      { store, apiKey: "k", walk: revoking, env: env() },
      { userId: USER, trigger: "manual" },
    );
    expect(out).toMatchObject({ ok: true, stopReason: "revoked" });
    expect(store.matches.size).toBe(1);
  });

  it("refuses to run without API key, authorization, active status or key", async () => {
    const store = await makeStore();
    expect(
      await runHistorySync(
        { store, apiKey: "", walk: fakeWalk([], "end_of_chain").walk, env: env() },
        { userId: USER, trigger: "manual" },
      ),
    ).toEqual({ ok: false, reason: "NO_API_KEY" });
    const paused = await makeStore({ status: "paused" });
    expect(
      await runHistorySync(
        { store: paused, apiKey: "k", walk: fakeWalk([], "end_of_chain").walk, env: env() },
        { userId: USER, trigger: "manual" },
      ),
    ).toEqual({ ok: false, reason: "NOT_ACTIVE" });
    const empty = await makeStore({
      auth_code_ciphertext: null,
      auth_code_iv: null,
      auth_code_key_version: null,
    });
    expect(
      await runHistorySync(
        { store: empty, apiKey: "k", walk: fakeWalk([], "end_of_chain").walk, env: env() },
        { userId: USER, trigger: "manual" },
      ),
    ).toEqual({ ok: false, reason: "NO_AUTHORIZATION" });
    const noKey = await makeStore();
    expect(
      await runHistorySync(
        {
          store: noKey,
          apiKey: "k",
          walk: fakeWalk([], "end_of_chain").walk,
          env: () => undefined,
        },
        { userId: USER, trigger: "manual" },
      ),
    ).toEqual({ ok: false, reason: "KEY_UNAVAILABLE" });
  });
});

describe("nextAuthorizationState", () => {
  const now = 1_000_000;
  it("schedules the next automatic run and backs off on failures", () => {
    expect(nextAuthorizationState("end_of_chain", 3, now)).toMatchObject({
      success: true,
      consecutiveFailures: 0,
      nextSyncAt: now + 2 * 3600_000,
    });
    expect(nextAuthorizationState("page_limit", 0, now).nextSyncAt).toBe(now + 5 * 60_000);
    expect(nextAuthorizationState("rate_limited", 0, now)).toMatchObject({
      success: false,
      nextSyncAt: now + 30 * 60_000,
      consecutiveFailures: 1,
    });
    const p1 = nextAuthorizationState("provider_error", 0, now).nextSyncAt!;
    const p3 = nextAuthorizationState("provider_error", 2, now).nextSyncAt!;
    expect(p3 - now).toBeGreaterThan(p1 - now);
    expect(nextAuthorizationState("provider_error", 50, now).nextSyncAt! - now).toBeLessThanOrEqual(
      24 * 3600_000,
    );
  });
});

describe("runDueSteamAutoSyncs (scheduler)", () => {
  it("does nothing while the flag is OFF and no preview predicate is given", async () => {
    const store = await makeStore();
    const out = await runDueSteamAutoSyncs(
      { store, apiKey: "k", walk: fakeWalk([code(1)], "end_of_chain").walk, env: env(undefined) },
      10_000,
    );
    expect(out).toEqual({ ran: 0, skipped: "flag_off" });
    expect(store.matches.size).toBe(0);
  });

  it("flag OFF: runs only players the preview predicate allows (master admins)", async () => {
    const store = await makeStore();
    const denied = await runDueSteamAutoSyncs(
      {
        store,
        apiKey: "k",
        walk: fakeWalk([code(1)], "end_of_chain").walk,
        env: env(undefined),
        previewAllowed: async () => false,
      },
      10_000,
    );
    expect(denied.ran).toBe(0);
    const allowed = await runDueSteamAutoSyncs(
      {
        store,
        apiKey: "k",
        walk: fakeWalk([code(1)], "end_of_chain").walk,
        env: env(undefined),
        previewAllowed: async () => true,
      },
      10_000,
    );
    expect(allowed.ran).toBe(1);
    expect(store.matches.size).toBe(1);
  });

  it("flag ON: runs due players", async () => {
    const store = await makeStore();
    const out = await runDueSteamAutoSyncs(
      { store, apiKey: "k", walk: fakeWalk([code(1)], "end_of_chain").walk, env: env("true") },
      10_000,
    );
    expect(out).toEqual({ ran: 1, skipped: null });
  });
});
