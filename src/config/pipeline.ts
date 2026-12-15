/**
 * Central configuration for the demo ingestion / processing pipeline (Phase 2).
 *
 * Every version number, limit and window used by the pipeline lives here.
 * Nothing in the pipeline is allowed to hard-code these values inline.
 */

/**
 * Schema version of the DEMO INGESTION layer (`demo_jobs.schema_version` and
 * `uploads.schema_version`) — the per-upload projection produced by this
 * pipeline. It is NOT the canonical model version.
 *
 * FASE 2.7.2 GATE 02-A audit: version 1 is CORRECT and must not be bumped.
 * Evidence:
 *  - the canonical model has its own independent axis,
 *    `CANONICAL_SCHEMA_VERSION = 2` (`src/lib/canonical/canonical.versions.ts`),
 *    written to the separate `canonical_schema_version` columns, which the
 *    migrations declare with `DEFAULT 2` and the persistence layer validates;
 *  - the FASE 2.6 rewrite changed the canonical model, not the shape of the
 *    ingestion rows this constant stamps, so no migration ever moved
 *    `schema_version` past 1;
 *  - bumping it would only desynchronise stored rows from the code that wrote
 *    them, for cosmetic alignment with the canonical history.
 */
export const SCHEMA_VERSION = 1;

/** Version of the derived-metrics / feature-extraction layer. */
export const ANALYSIS_VERSION = "v1";

/**
 * Parser identity — EXPECTED values only.
 *
 * The external worker is provisioned and reports its own identity. These values
 * are the expected defaults; deployment env vars may pin the same identity.
 */
export const PARSER_NAME = "demoparser2";
/**
 * Expected parser release selected for the provisioned remote worker.
 * CS2 demo compatibility remains a separate E2E concern.
 */
export const PARSER_VERSION = "0.42.2";
export const PARSER_VERSION_CONFIRMED = true;
/**
 * Version of the JSON CONTRACT exchanged with the parser worker. This is a
 * different concept from `PARSER_VERSION` (the parser executing the `.dem`) and
 * from the parser revision (a specific build); the three never conflate.
 */
export const PARSER_CONTRACT_VERSION = 1;

/** Largest accepted demo file. CS2 demos of long matches are big by nature. */
export const MAX_DEMO_SIZE_BYTES = 1_500 * 1024 * 1024; // 1.5 GB

/** Smallest plausible demo file; anything below is empty/truncated. */
export const MIN_DEMO_SIZE_BYTES = 64 * 1024; // 64 KB

/** Accepted demo extension (frontend + backend). */
export const DEMO_EXTENSION = ".dem";

/** Content type used for the demo upload. */
export const DEMO_CONTENT_TYPE = "application/octet-stream";

/** Private bucket that temporarily holds the uploaded demo files. */
export const DEMO_BUCKET = "demos";

/**
 * How long a demo file is kept after a successful, validated processing (owner decision 2026-12-15:
 * 6 hours after the successful completion, UTC). The database trigger is the authority.
 */
export const DEMO_RETENTION_HOURS = 6;

/** How long a failed demo is kept for retry/debug purposes. */
export const FAILED_DEMO_RETENTION_HOURS = 72;

/** Auditable identity of the centralized original-DEMO retention policy. */
export const DEMO_RETENTION_POLICY_VERSION = "demo-retention-v2";

/**
 * A processed job whose RAW admission or Canonical persistence is still incomplete is held for review
 * only up to this bound after finished_at; then the gate makes it eligible (ELIGIBLE_INCOMPLETE_HARD_LIMIT).
 */
export const INCOMPLETE_DEMO_HARD_LIMIT_HOURS = 72;

/** The only architecture allowed to remove an original DEM. */
export const DEMO_CLEANUP_AUTHORITY = "G6_VERIFIED_DELETE_ONLY" as const;

/**
 * Enabled by the owner on 2026-12-15 (demo-retention-v2). The batch runs from the pipeline cron and only
 * deletes what the database gate (evaluate_demo_deletion_gate) declares eligible.
 */
export const DEMO_CLEANUP_EXECUTION_ENABLED = true;

/** Short lease used to serialize Storage cleanup against retry/recovery. */
export const DEMO_CLEANUP_CLAIM_SECONDS = 300;

/** Trade detection window. Documented, configurable, never inlined. */
export const TRADE_WINDOW_SECONDS = 5;

/**
 * Maximum time between a flash and the kill it may be credited for.
 * Conservative on purpose: CS2 flash blindness rarely stays decisive beyond
 * ~3 seconds, so a longer window would invent assists that did not happen.
 */
export const FLASH_ASSIST_WINDOW_SECONDS = 3;

/** A death in the first N seconds of a round counts as an early death. */
export const EARLY_DEATH_SECONDS = 20;

/** Optional continuous position sampling interval (seconds). 0 disables it. */
export const POSITION_SAMPLE_INTERVAL = 0;

/** Conservative concurrency for demo processing. */
export const MAX_CONCURRENT_DEMO_JOBS = 1;

/** Maximum automatic retries for transient failures. */
export const MAX_JOB_RETRIES = 2;

/** A job stuck in `processing` for longer than this is considered dead. */
export const JOB_STALE_MINUTES = 30;

/** Minimum rounds required before a match is considered a usable sample. */
export const MIN_VALID_ROUNDS = 8;

/**
 * FASE 2.7 — version stamps of the derived layers. They are recorded on every
 * observation so a future reprocessing can tell which code produced a number.
 */
export const METRICS_VERSION = "metrics-v1";
export const FEATURES_VERSION = "features-v1";

/**
 * Resource ceilings. The parse itself runs in an external worker, so the app
 * server can only enforce the transport-side limits; the worker owns CPU and
 * memory. Documented honestly rather than pretended.
 */
export const PARSER_MAX_DURATION_MS = 240_000;
/** Largest parser response accepted before the payload is refused. */
export const MAX_PARSER_PAYLOAD_BYTES = 96 * 1024 * 1024;
