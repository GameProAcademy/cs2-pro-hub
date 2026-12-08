/**
 * Mission 2 — "Relatar um bug" (Tutorial e Suporte). Sends to the EXISTING reports system
 * (`reportPlatformProblem` → demo_problem_reports kind = platform + the support inbox), tied to
 * the signed-in player on the server. Fields are the ones that system stores: area (category),
 * and a sanitized text made of title, description, steps, expected and actual results.
 */
import { useMutation } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { CheckCircle2, Loader2, Send } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { fill } from "@/lib/format";
import { PLATFORM_AREAS, type PlatformArea } from "@/lib/support/problemReport";
import { reportPlatformProblem, type PlatformReportResult } from "@/lib/support/support.functions";

const FIELD =
  "w-full rounded-md border border-border bg-background/60 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Pure: the form is ready to send. */
export function canSendReport(f: { title: string; description: string }) {
  return f.title.trim().length >= 3 && f.description.trim().length >= 10;
}

export function BugReportForm() {
  const t = useT();
  const { locale } = useI18n();
  const id = useId();
  const page = useRouterState({ select: (s) => s.location.pathname });
  const [area, setArea] = useState<PlatformArea>("other");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [steps, setSteps] = useState("");
  const [expected, setExpected] = useState("");
  const [actual, setActual] = useState("");
  const [result, setResult] = useState<PlatformReportResult | null>(null);
  const [showShort, setShowShort] = useState(false);

  const send = useMutation({
    mutationFn: () =>
      reportPlatformProblem({
        data: {
          area,
          title,
          description,
          steps: steps || undefined,
          expected: expected || undefined,
          actual: actual || undefined,
          locale,
          page,
        },
      }),
    onSuccess: (r) => setResult(r),
  });

  if (result)
    return (
      <div
        className="rounded-lg border border-primary/40 bg-primary/10 p-4"
        role="status"
        data-bug-report-done={result.protocol}
      >
        <p className="flex items-center gap-2 text-sm font-medium text-foreground">
          <CheckCircle2 className="size-4 text-primary" aria-hidden />
          {fill(t(result.email === "sent" ? "sup.bug.done" : "sup.bug.doneEmail"), {
            protocol: result.protocol,
          })}
        </p>
        <Button
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={() => {
            setResult(null);
            setTitle("");
            setDescription("");
            setSteps("");
            setExpected("");
            setActual("");
            send.reset();
          }}
        >
          {t("sup.bug.another")}
        </Button>
      </div>
    );

  const error =
    send.error instanceof Error
      ? send.error.message.includes("RATE_LIMITED")
        ? t("sup.bug.errRate")
        : t("sup.bug.errGeneric")
      : null;
  const label = (k: TranslationKey, optional = false) => (
    <span className="mb-1 block text-xs font-medium uppercase tracking-wider text-muted-foreground">
      {t(k)}
      {optional ? (
        <span className="ml-1 normal-case tracking-normal">({t("sup.bug.optional")})</span>
      ) : null}
    </span>
  );

  return (
    <form
      className="grid gap-4 md:grid-cols-2"
      data-bug-report-form
      onSubmit={(e) => {
        e.preventDefault();
        if (send.isPending) return;
        if (!canSendReport({ title, description })) {
          setShowShort(true);
          return;
        }
        setShowShort(false);
        send.mutate();
      }}
    >
      <h3 className="font-mono text-xs uppercase tracking-[0.2em] text-primary md:col-span-2">
        {t("sup.bug.title")}
      </h3>
      <label htmlFor={`${id}-area`}>
        {label("sup.bug.area")}
        <select
          id={`${id}-area`}
          className={FIELD}
          value={area}
          onChange={(e) => setArea(e.target.value as PlatformArea)}
          data-bug-area
        >
          {PLATFORM_AREAS.map((a) => (
            <option key={a} value={a}>
              {t(`sup.area.${a}` as TranslationKey)}
            </option>
          ))}
        </select>
      </label>
      <label htmlFor={`${id}-title`}>
        {label("sup.bug.titleField")}
        <input
          id={`${id}-title`}
          className={FIELD}
          value={title}
          maxLength={160}
          onChange={(e) => setTitle(e.target.value)}
          required
          data-bug-title
        />
      </label>
      <label htmlFor={`${id}-desc`} className="md:col-span-2">
        {label("sup.bug.description")}
        <textarea
          id={`${id}-desc`}
          className={FIELD}
          rows={4}
          value={description}
          maxLength={1200}
          onChange={(e) => setDescription(e.target.value)}
          required
          data-bug-description
        />
      </label>
      <label htmlFor={`${id}-steps`} className="md:col-span-2">
        {label("sup.bug.steps", true)}
        <textarea
          id={`${id}-steps`}
          className={FIELD}
          rows={3}
          value={steps}
          maxLength={1200}
          onChange={(e) => setSteps(e.target.value)}
          data-bug-steps
        />
      </label>
      <label htmlFor={`${id}-exp`}>
        {label("sup.bug.expected", true)}
        <textarea
          id={`${id}-exp`}
          className={FIELD}
          rows={2}
          value={expected}
          maxLength={600}
          onChange={(e) => setExpected(e.target.value)}
        />
      </label>
      <label htmlFor={`${id}-act`}>
        {label("sup.bug.actual", true)}
        <textarea
          id={`${id}-act`}
          className={FIELD}
          rows={2}
          value={actual}
          maxLength={600}
          onChange={(e) => setActual(e.target.value)}
        />
      </label>
      <p className="text-xs text-muted-foreground md:col-span-2">{t("sup.bug.privacy")}</p>
      {showShort ? (
        <p className="text-sm text-warning md:col-span-2" role="alert">
          {t("sup.bug.errShort")}
        </p>
      ) : null}
      {error ? (
        <p className="text-sm text-destructive md:col-span-2" role="alert">
          {error}
        </p>
      ) : null}
      <div className="md:col-span-2">
        <Button type="submit" className="gap-2" disabled={send.isPending} data-bug-submit>
          {send.isPending ? (
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
          ) : (
            <Send className="size-4" aria-hidden />
          )}
          {send.isPending ? t("sup.bug.sending") : t("sup.bug.submit")}
        </Button>
      </div>
    </form>
  );
}
