import { useSyncExternalStore } from "react";

import { useI18n, useT } from "@/i18n";
import {
  deriveJobTimes,
  formatDurationMs,
  formatLocalDateTime,
  type JobTimesSource,
} from "@/lib/pipeline/jobTimes";

const subscribe = () => () => undefined;

/**
 * W3 — when the analysis was completed (main line), when the demo was uploaded and the total time.
 * Times are formatted only in the browser, in the reader's own time zone (the server renders the
 * "not available" placeholder for the instant before hydration, never a guessed time).
 */
export function JobTimesSummary({ job }: { job: JobTimesSource }) {
  const t = useT();
  const { intlTag } = useI18n();
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const times = deriveJobTimes(job);
  const unavailable = t("jobTimes.unavailable");
  const show = (date: Date | null) =>
    hydrated && date ? formatLocalDateTime(date, intlTag) : unavailable;
  const running = job.status === "pending" || job.status === "processing";
  const duration = formatDurationMs(times.totalDurationMs);

  return (
    <div className="mt-2 space-y-0.5 text-xs text-muted-foreground" data-job-times>
      {running ? (
        <p className="font-medium text-foreground">{t("jobTimes.inProgress")}</p>
      ) : times.endedAt ? (
        <p className="font-medium text-foreground">
          {t("jobTimes.endedLabel")}:{" "}
          <time dateTime={times.endedAt.toISOString()}>{show(times.endedAt)}</time>
        </p>
      ) : (
        <p className="font-medium text-foreground">
          {t("jobTimes.completedLabel")}:{" "}
          {times.completedAt ? (
            <time dateTime={times.completedAt.toISOString()}>{show(times.completedAt)}</time>
          ) : (
            unavailable
          )}
        </p>
      )}
      <p>
        {t("jobTimes.uploadedLabel")}:{" "}
        {times.uploadedAt ? (
          <time dateTime={times.uploadedAt.toISOString()}>{show(times.uploadedAt)}</time>
        ) : (
          unavailable
        )}
        {duration ? (
          <>
            {" · "}
            {t("jobTimes.durationLabel")}: {duration}
          </>
        ) : null}
      </p>
    </div>
  );
}
