/**
 * ONBOARDING 1.0 — several demos at once, through the OFFICIAL ingestion (`submitDemo`: client
 * pre-check, SHA-256, server registration with dedup, resumable TUS upload, enqueue). No new
 * endpoint, no new pipeline. At most `CONCURRENCY` uploads run together; a failed file never
 * stops the others; the same file is never queued twice from this screen (and the server's
 * SHA-256 dedup answers for a demo already registered).
 */
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileUp, Loader2, TriangleAlert, Upload } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";

import { Button } from "@/components/ui/button";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { fill, formatNumber } from "@/lib/format";
import { emitOnboardingEvent } from "@/lib/onboarding/events";
import { ACTIVATION_QUERY_KEY } from "@/lib/onboarding.functions";
import { DemoUploadError, precheckDemo, submitDemo } from "@/lib/pipeline/client";
import { cn } from "@/lib/utils";
import { fileKey, nextToStart, type UploadItem } from "@/lib/onboarding/uploadQueue";
import { publishPendingUploads, type PendingUpload } from "@/lib/onboarding/uploadProgress";

export function MultiDemoUploader() {
  const t = useT();
  const { intlTag } = useI18n();
  const queryClient = useQueryClient();
  const [items, setItems] = useState<UploadItem[]>([]);
  const files = useRef(new Map<string, File>());
  const started = useRef(new Set<string>());
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);

  const patch = useCallback(
    (key: string, p: Partial<UploadItem>) =>
      setItems((list) => list.map((i) => (i.key === key ? { ...i, ...p } : i))),
    [],
  );

  const add = (picked: FileList | File[]) => {
    const next: UploadItem[] = [];
    for (const file of Array.from(picked)) {
      const key = fileKey(file);
      if (files.current.has(key)) continue; // never queue the same file twice
      files.current.set(key, file);
      let error: string | null = null;
      try {
        precheckDemo(file);
      } catch (e) {
        error = e instanceof DemoUploadError ? e.code : "PROCESSING_ERROR";
      }
      next.push({
        key,
        name: file.name,
        size: file.size,
        phase: error ? "error" : "waiting",
        percent: 0,
        error,
        duplicate: null,
      });
    }
    if (next.length) {
      emitOnboardingEvent("demo_upload_started", { files: next.length, step: "matches" });
      setItems((list) => [...list, ...next]);
    }
  };

  // Scheduler: start waiting items while there is room (each key exactly once).
  useEffect(() => {
    for (const item of nextToStart(items)) {
      if (started.current.has(item.key)) continue;
      started.current.add(item.key);
      const file = files.current.get(item.key);
      if (!file) continue;
      patch(item.key, { phase: "hashing" });
      submitDemo(file, {
        onProgress: ({ state, percent }) =>
          patch(item.key, { phase: state, percent: state === "uploading" ? percent : 0 }),
      })
        .then(async (result) => {
          emitOnboardingEvent("demo_upload_completed", {
            outcome: result.duplicate
              ? `duplicate_${result.duplicateStatus ?? "unknown"}`
              : "queued",
          });
          // The job list is refreshed BEFORE the item leaves the "on its way" set, so the
          // processing overlay never loses count of it in between.
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ["pipeline", "jobs"] }),
            queryClient.invalidateQueries({ queryKey: ACTIVATION_QUERY_KEY }),
          ]).catch(() => null);
          patch(item.key, {
            phase: "done",
            percent: 100,
            duplicate: result.duplicate ? result.duplicateStatus : null,
          });
        })
        .catch((e: unknown) => {
          const code = e instanceof DemoUploadError ? e.code : "PROCESSING_ERROR";
          patch(item.key, { phase: "error", error: code });
          emitOnboardingEvent("demo_upload_completed", { outcome: `error_${code}` });
        });
    }
  }, [items, patch, queryClient]);

  // Demos still on their way, for the processing overlay (owner, 18/12: it opens during upload).
  useEffect(() => {
    publishPendingUploads(
      items.flatMap((i): PendingUpload[] =>
        i.phase === "waiting" ||
        i.phase === "hashing" ||
        i.phase === "registering" ||
        i.phase === "uploading"
          ? [{ key: i.key, name: i.name, percent: i.percent, phase: i.phase }]
          : i.phase === "completed"
            ? [{ key: i.key, name: i.name, percent: 100, phase: "uploading" }]
            : [],
      ),
    );
  }, [items]);
  useEffect(() => () => publishPendingUploads([]), []);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) add(e.dataTransfer.files);
  };

  return (
    <div className="space-y-3" data-multi-uploader>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        data-tutorial-id="setup-dropzone"
        className={cn(
          "flex flex-col items-center gap-3 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors",
          dragging ? "border-primary bg-primary/10" : "border-border-strong bg-background/40",
        )}
      >
        <FileUp className="size-7 text-primary" aria-hidden />
        <p className="text-sm text-foreground">{t("imp.drop.title")}</p>
        <p className="text-xs text-muted-foreground">{t("imp.drop.hint")}</p>
        <input
          ref={input}
          type="file"
          accept=".dem"
          multiple
          className="sr-only"
          aria-label={t("imp.drop.choose")}
          onChange={(e) => {
            if (e.target.files?.length) add(e.target.files);
            e.target.value = "";
          }}
          data-multi-uploader-input
        />
        <Button type="button" className="gap-2" onClick={() => input.current?.click()}>
          <Upload className="size-4" aria-hidden />
          {t("imp.drop.choose")}
        </Button>
      </div>
      {items.length ? (
        <ul className="space-y-2" aria-live="polite" data-upload-items>
          {items.map((i) => (
            <li
              key={i.key}
              className="rounded-lg border border-border bg-background/50 px-3 py-2"
              data-upload-item={i.phase}
            >
              <div className="flex items-center gap-2 text-sm">
                {i.phase === "done" ? (
                  <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden />
                ) : i.phase === "error" ? (
                  <TriangleAlert className="size-4 shrink-0 text-destructive" aria-hidden />
                ) : (
                  <Loader2
                    className="size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none"
                    aria-hidden
                  />
                )}
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
                  {i.name}
                </span>
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                  {formatNumber(i.size / 1_048_576, intlTag, 0)} MB
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {i.phase === "error"
                  ? t(`imp.error.${i.error ?? "PROCESSING_ERROR"}` as TranslationKey)
                  : i.phase === "done"
                    ? t(
                        i.duplicate === "processed"
                          ? "imp.done.duplicateProcessed"
                          : i.duplicate
                            ? "imp.done.duplicatePending"
                            : "imp.done.queued",
                      )
                    : fill(t(`imp.phase.${i.phase}` as TranslationKey), { pct: i.percent })}
              </p>
              {i.phase === "uploading" ? (
                <span
                  aria-hidden
                  className="mt-1.5 block h-1 overflow-hidden rounded-full bg-muted"
                >
                  <span
                    className="block h-full rounded-full bg-primary transition-[width]"
                    style={{ width: `${i.percent}%` }}
                  />
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
