import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, Play, RotateCcw } from "lucide-react";

import { useAcademy } from "@/components/academy/AcademyProvider";
import { GameIcon, type GameIconName } from "@/components/common/GameIcon";
import { PageHeader } from "@/components/common/PageHeader";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { useT, type TranslationKey } from "@/i18n";
import { TUTORIALS, type TutorialCategory } from "@/lib/academy/registry";
import { fill } from "@/lib/format";
import { ACTIVATION_QUERY_KEY, getActivationState } from "@/lib/onboarding.functions";

/** GUIDED ACADEMY — the tutorial centre (always reachable from the menu). */
export const Route = createFileRoute("/_authenticated/academy")({
  head: () => ({ meta: [{ title: "Guided Academy — CS2 PRO AI COACH" }] }),
  component: AcademyPage,
});

const CATEGORY_ICON: Record<TutorialCategory, GameIconName> = {
  start: "dna",
  matches: "rounds",
  game: "crosshair",
  training: "target",
  coach: "assist",
  import: "shield",
};

const GLOSSARY = ["matches", "game", "room", "score", "dna", "xray", "nodata", "identity"] as const;

function AcademyPage() {
  const t = useT();
  const academy = useAcademy();
  const activation = useQuery({
    queryKey: ACTIVATION_QUERY_KEY,
    queryFn: () => getActivationState(),
  });
  const activated = activation.data?.activated === true;
  const categories = [...new Set(TUTORIALS.filter((x) => x.enabled).map((x) => x.category))];
  return (
    <AppShell>
      <div className="space-y-6" data-academy-page>
        <PageHeader
          eyebrow={t("acad.eyebrow")}
          title={t("acad.title")}
          description={t("acad.desc")}
        />
        {!activated && activation.data ? (
          <p
            className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-foreground"
            role="note"
            data-academy-locked
          >
            {fill(t("acad.locked"), {
              n: activation.data.validMatches,
              total: activation.data.required,
            })}
          </p>
        ) : null}
        {categories.map((cat) => (
          <section key={cat} aria-labelledby={`acad-${cat}`} className="space-y-3">
            <h2
              id={`acad-${cat}`}
              className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground"
            >
              <GameIcon name={CATEGORY_ICON[cat]} className="size-4 text-primary" />
              {t(`acad.cat.${cat}` as TranslationKey)}
            </h2>
            <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {TUTORIALS.filter((x) => x.enabled && x.category === cat).map((tut) => {
                const done = academy.store.completed[tut.id] === tut.version;
                const prog = academy.store.progress[tut.id];
                const inProgress = !done && prog?.version === tut.version && prog.step > 0;
                return (
                  <li
                    key={tut.id}
                    className="surface-panel flex flex-col rounded-xl border border-border p-4"
                    data-academy-tutorial={tut.id}
                    data-academy-done={done || undefined}
                  >
                    <div className="flex items-start gap-2">
                      <h3 className="flex-1 font-display text-sm font-semibold uppercase tracking-wide text-foreground">
                        {t(tut.titleKey)}
                      </h3>
                      {done ? (
                        <CheckCircle2
                          className="size-4 shrink-0 text-primary"
                          aria-label={t("acad.done")}
                        />
                      ) : null}
                    </div>
                    <p className="mt-1 flex-1 text-sm text-muted-foreground">
                      {t(tut.descriptionKey)}
                    </p>
                    <p className="mt-2 font-mono text-xs text-muted-foreground">
                      {done
                        ? t("acad.done")
                        : inProgress
                          ? fill(t("acad.inProgress"), {
                              n: prog.step + 1,
                              total: tut.steps.length,
                            })
                          : fill(t("acad.steps"), { n: tut.steps.length })}
                    </p>
                    <div className="mt-3 flex gap-2">
                      <Button
                        size="sm"
                        className="gap-1.5"
                        disabled={!activated}
                        onClick={() => academy.start(tut.id, { fromStart: done })}
                        data-academy-start={tut.id}
                      >
                        <Play className="size-3.5" aria-hidden />
                        {done ? t("acad.replay") : inProgress ? t("acad.resume") : t("acad.start")}
                      </Button>
                      {inProgress ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="gap-1.5"
                          onClick={() => academy.reset(tut.id)}
                        >
                          <RotateCcw className="size-3.5" aria-hidden />
                          {t("acad.restart")}
                        </Button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <section aria-labelledby="acad-glossary" className="space-y-3" data-academy-glossary>
          <h2
            id="acad-glossary"
            className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground"
          >
            {t("acad.glossary")}
          </h2>
          <dl className="grid gap-3 md:grid-cols-2">
            {GLOSSARY.map((g) => (
              <div key={g} className="rounded-lg border border-border bg-background/40 p-3">
                <dt className="font-medium text-foreground">
                  {t(`acad.g.${g}.term` as TranslationKey)}
                </dt>
                <dd className="mt-1 text-sm text-muted-foreground">
                  {t(`acad.g.${g}.def` as TranslationKey)}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </AppShell>
  );
}
