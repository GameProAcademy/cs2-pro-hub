import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  HEARTBEAT_STALE_SEC,
  PARSER_RUNTIME_HEALTH,
  POLL_STALE_SEC,
  QUEUE_STALLED_SEC,
  classifyParserRuntime,
  durableParserServing,
  parseRuntimeSnapshot,
  type ParserRuntimeSnapshot,
} from "../parserRuntimeStatus";

const NOW = "2026-12-17T06:00:00.000Z";
const ago = (s: number) => new Date(Date.parse(NOW) - s * 1000).toISOString();
const base = (o: Partial<ParserRuntimeSnapshot> = {}): ParserRuntimeSnapshot => ({
  now: NOW,
  last_poll_at: ago(10),
  workers_polling_2m: 1,
  queue_length: 0,
  queue_oldest_age_sec: null,
  processing_jobs: 0,
  oldest_heartbeat_age_sec: null,
  last_finished_at: ago(3600),
  last_parser_revision: "git:abc",
  identity_mismatch_30m: 0,
  ...o,
});
const state = (o: Partial<ParserRuntimeSnapshot>, rev: string | null = "git:abc") =>
  classifyParserRuntime(base(o), rev).state;

describe("W6/F3 — parser state from database evidence", () => {
  it("idle worker polling the queue is available (the old HTTP probe called this unavailable)", () => {
    expect(state({})).toBe("available");
    expect(PARSER_RUNTIME_HEALTH.available).toBe("ok");
  });

  it("no poll for longer than the window, or never: unavailable", () => {
    expect(state({ last_poll_at: ago(POLL_STALE_SEC + 1) })).toBe("unavailable");
    expect(state({ last_poll_at: null })).toBe("unavailable");
    expect(state({ last_poll_at: ago(POLL_STALE_SEC) })).toBe("available");
  });

  it("job in progress with a fresh heartbeat: running, even between polls", () => {
    expect(
      state({ processing_jobs: 1, oldest_heartbeat_age_sec: 40, last_poll_at: ago(600) }),
    ).toBe("running");
  });

  it("job in progress whose heartbeat stopped: no_heartbeat", () => {
    expect(state({ processing_jobs: 1, oldest_heartbeat_age_sec: HEARTBEAT_STALE_SEC + 1 })).toBe(
      "no_heartbeat",
    );
    expect(state({ processing_jobs: 1, oldest_heartbeat_age_sec: null })).toBe("no_heartbeat");
  });

  it("messages waiting with nobody processing: queue_stalled; a fresh message is not", () => {
    expect(state({ queue_length: 2, queue_oldest_age_sec: QUEUE_STALLED_SEC + 1 })).toBe(
      "queue_stalled",
    );
    expect(state({ queue_length: 1, queue_oldest_age_sec: 20 })).toBe("available");
  });

  it("identity mismatches in the last 30 min win over every other state", () => {
    expect(
      state({ identity_mismatch_30m: 3, processing_jobs: 1, oldest_heartbeat_age_sec: 10 }),
    ).toBe("wrong_version");
  });

  it("revision comparison is informative only and null when either side is unknown", () => {
    expect(classifyParserRuntime(base(), "git:abc").revisionMatches).toBe(true);
    expect(classifyParserRuntime(base(), "git:other").revisionMatches).toBe(false);
    expect(classifyParserRuntime(base(), null).revisionMatches).toBeNull();
    expect(
      classifyParserRuntime(base({ last_parser_revision: null }), "git:abc").revisionMatches,
    ).toBeNull();
  });

  it("malformed payloads are rejected, never shown as healthy", () => {
    expect(parseRuntimeSnapshot(null)).toBeNull();
    expect(parseRuntimeSnapshot([])).toBeNull();
    expect(parseRuntimeSnapshot({ now: "not a date" })).toBeNull();
    expect(parseRuntimeSnapshot({ ...base(), queue_length: "9" })?.queue_length).toBe(0);
  });

  it("the view carries no worker id, URL or secret", () => {
    const view = classifyParserRuntime(base(), "git:abc");
    expect(Object.keys(view).sort()).toEqual(
      [
        "lastFinishedAt",
        "lastPollAgeSec",
        "oldestHeartbeatAgeSec",
        "processingJobs",
        "queueLength",
        "queueOldestAgeSec",
        "revisionMatches",
        "state",
      ].sort(),
    );
  });
});

describe("W6/F3 — wiring", () => {
  const sql = readFileSync("supabase/migrations/20261217070000_parser_runtime_status.sql", "utf8");
  it("both functions are service_role only and the presence table is closed", () => {
    for (const fn of ["record_parser_worker_poll(text)", "parser_runtime_status()"]) {
      expect(sql).toContain(
        `REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, anon, authenticated;`,
      );
      expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${fn} TO service_role;`);
    }
    expect(sql).toContain(
      "REVOKE ALL ON TABLE private.parser_worker_presence FROM PUBLIC, anon, authenticated;",
    );
    expect(sql).not.toMatch(/\bDROP\b|\bTRUNCATE\b/);
    expect(sql).not.toMatch(/storage_delete|retain_until|cleanup_claim/);
  });

  it("the claim records presence best effort, before claiming", () => {
    const bridge = readFileSync("src/lib/pipeline/durableBridge.server.ts", "utf8");
    const at = bridge.indexOf('rpc("record_parser_worker_poll"');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(bridge.indexOf('rpc("claim_demo_parse_message"'));
  });

  it("the admin panel no longer derives parser health from the HTTP probe", () => {
    const page = readFileSync("src/routes/_authenticated/admin/index.tsx", "utf8");
    expect(page).toContain("PARSER_RUNTIME_HEALTH");
    expect(page).not.toMatch(/worker\.data\.healthy|p\.parserAvailable/);
  });
});

describe("W7 — upload availability in durable mode", () => {
  it("is available only while a worker polls or runs a job with no failure signal", () => {
    expect(durableParserServing(classifyParserRuntime(base(), "git:abc"))).toBe(true);
    expect(
      durableParserServing(
        classifyParserRuntime(
          base({ processing_jobs: 1, oldest_heartbeat_age_sec: 30 }),
          "git:abc",
        ),
      ),
    ).toBe(true);
    expect(
      durableParserServing(
        classifyParserRuntime(base({ last_poll_at: ago(POLL_STALE_SEC + 1) }), "git:abc"),
      ),
    ).toBe(false);
    expect(
      durableParserServing(classifyParserRuntime(base({ identity_mismatch_30m: 1 }), "git:abc")),
    ).toBe(false);
    expect(durableParserServing(null)).toBe(false);
  });

  it("the upload status no longer depends only on a parser token", () => {
    const src = readFileSync("src/lib/pipeline.functions.ts", "utf8");
    const at = src.indexOf("export const getPipelineStatus");
    const body = src.slice(at, src.indexOf("});", at));
    expect(body).toContain('rpc("parser_runtime_status")');
    expect(body).toContain("durableParserServing(view)");
  });
});
