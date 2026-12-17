/**
 * W3 — the times shown on a demo card, from the database's own timestamps (stored in UTC).
 *
 * - uploaded:  `uploads.created_at` (the upload was registered);
 * - completed: `demo_jobs.finished_at` of a PROCESSED job: when the analysis was really done;
 * - ended:     `finished_at` of a job that stopped without an analysis (failed, cancelled, review);
 * - total:     `finished_at − demo_jobs.created_at` (queue + processing). `duration_ms` is NOT used:
 *              it is the parser's own time only (e.g. 95 s of a 2 min 46 s job, 16/12 audit).
 * Nothing is estimated: a missing or inconsistent timestamp yields null ("Data não disponível").
 */
export interface JobTimesSource {
  status: string;
  uploadedAt?: string | null;
  jobCreatedAt?: string | null;
  finishedAt: string | null;
}

export interface JobTimes {
  uploadedAt: Date | null;
  completedAt: Date | null;
  endedAt: Date | null;
  totalDurationMs: number | null;
}

const ENDED_WITHOUT_ANALYSIS = new Set(["failed", "cancelled", "blocked_raw_audit"]);

export function parseUtc(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function deriveJobTimes(job: JobTimesSource): JobTimes {
  const uploadedAt = parseUtc(job.uploadedAt);
  const finished = parseUtc(job.finishedAt);
  const created = parseUtc(job.jobCreatedAt);
  const processed = job.status === "processed";
  const completedAt = processed ? finished : null;
  const endedAt = !processed && ENDED_WITHOUT_ANALYSIS.has(job.status) ? finished : null;
  const span = completedAt && created ? completedAt.getTime() - created.getTime() : null;
  return {
    uploadedAt,
    completedAt,
    endedAt,
    totalDurationMs: span !== null && span >= 0 ? span : null,
  };
}

/** "45 s", "2 min 46 s", "1 h 05 min" — units shared by the five locales. */
export function formatDurationMs(ms: number | null): string | null {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return null;
  const total = Math.round(ms / 1000);
  if (total < 60) return `${total} s`;
  const h = Math.floor(total / 3600);
  const min = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h} h ${String(min).padStart(2, "0")} min`;
  return s > 0 ? `${min} min ${s} s` : `${min} min`;
}

/** Date and time in the reader's locale and own time zone (the browser's). */
export function formatLocalDateTime(date: Date, intlTag: string, timeZone?: string): string {
  return new Intl.DateTimeFormat(intlTag, {
    dateStyle: "medium",
    timeStyle: "short",
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
}
