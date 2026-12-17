/**
 * W6/F3 — parser state from evidence the app owns (bridge polls, queue, job heartbeats).
 *
 * The durable parser pulls work; the app never calls it. Its health is therefore read from the
 * database (`public.parser_runtime_status`), never from an HTTP probe, and never includes a
 * secret, a worker id or a URL.
 */

export type ParserRuntimeState =
  "wrong_version" | "no_heartbeat" | "queue_stalled" | "running" | "available" | "unavailable";

export interface ParserRuntimeSnapshot {
  now: string;
  last_poll_at: string | null;
  workers_polling_2m: number;
  queue_length: number;
  queue_oldest_age_sec: number | null;
  processing_jobs: number;
  oldest_heartbeat_age_sec: number | null;
  last_finished_at: string | null;
  last_parser_revision: string | null;
  identity_mismatch_30m: number;
}

export interface ParserRuntimeView {
  state: ParserRuntimeState;
  lastPollAgeSec: number | null;
  queueLength: number;
  queueOldestAgeSec: number | null;
  processingJobs: number;
  oldestHeartbeatAgeSec: number | null;
  lastFinishedAt: string | null;
  /** null when either side is unknown. */
  revisionMatches: boolean | null;
}

/** A bridge poll every 5 s is recorded at most every 30 s; 2 min without one = not polling. */
export const POLL_STALE_SEC = 120;
/** Job heartbeat every 60 s; 5 missed heartbeats = the worker holding the job is gone. */
export const HEARTBEAT_STALE_SEC = 300;
/** Messages waiting this long with nobody processing = the queue is not moving. */
export const QUEUE_STALLED_SEC = 300;

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);

/** Validates the RPC payload; anything malformed is rejected rather than shown as healthy. */
export function parseRuntimeSnapshot(raw: unknown): ParserRuntimeSnapshot | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const now = str(r["now"]);
  if (!now || Number.isNaN(Date.parse(now))) return null;
  return {
    now,
    last_poll_at: str(r["last_poll_at"]),
    workers_polling_2m: num(r["workers_polling_2m"]) ?? 0,
    queue_length: num(r["queue_length"]) ?? 0,
    queue_oldest_age_sec: num(r["queue_oldest_age_sec"]),
    processing_jobs: num(r["processing_jobs"]) ?? 0,
    oldest_heartbeat_age_sec: num(r["oldest_heartbeat_age_sec"]),
    last_finished_at: str(r["last_finished_at"]),
    last_parser_revision: str(r["last_parser_revision"]),
    identity_mismatch_30m: num(r["identity_mismatch_30m"]) ?? 0,
  };
}

/** Most serious first: a wrong build or a lost worker matters more than "idle". */
export function classifyParserRuntime(
  s: ParserRuntimeSnapshot,
  expectedRevision: string | null,
): ParserRuntimeView {
  const lastPollAgeSec = s.last_poll_at
    ? Math.max(0, Math.round((Date.parse(s.now) - Date.parse(s.last_poll_at)) / 1000))
    : null;
  const revisionMatches =
    expectedRevision && s.last_parser_revision ? s.last_parser_revision === expectedRevision : null;

  let state: ParserRuntimeState;
  if (s.identity_mismatch_30m > 0) state = "wrong_version";
  else if (s.processing_jobs > 0 && (s.oldest_heartbeat_age_sec ?? Infinity) > HEARTBEAT_STALE_SEC)
    state = "no_heartbeat";
  else if (
    s.processing_jobs === 0 &&
    s.queue_length > 0 &&
    (s.queue_oldest_age_sec ?? 0) > QUEUE_STALLED_SEC
  )
    state = "queue_stalled";
  else if (s.processing_jobs > 0) state = "running";
  else if (lastPollAgeSec !== null && lastPollAgeSec <= POLL_STALE_SEC) state = "available";
  else state = "unavailable";

  return {
    state,
    lastPollAgeSec,
    queueLength: s.queue_length,
    queueOldestAgeSec: s.queue_oldest_age_sec,
    processingJobs: s.processing_jobs,
    oldestHeartbeatAgeSec: s.oldest_heartbeat_age_sec,
    lastFinishedAt: s.last_finished_at,
    revisionMatches,
  };
}

export const PARSER_RUNTIME_HEALTH: Record<ParserRuntimeState, "ok" | "warn" | "fail"> = {
  running: "ok",
  available: "ok",
  queue_stalled: "fail",
  no_heartbeat: "fail",
  wrong_version: "fail",
  unavailable: "fail",
};

/**
 * W7 — the upload page asks "can a demo be processed now?". In durable mode the parser pulls work
 * and the app holds no parser token, so the answer comes from the runtime state: a worker polling
 * (or running a job) with no failure signal. Anything else is reported honestly as unavailable.
 */
export function durableParserServing(view: ParserRuntimeView | null): boolean {
  return view !== null && PARSER_RUNTIME_HEALTH[view.state] === "ok";
}
