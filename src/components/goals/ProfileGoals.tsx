/**
 * VGL 5.2 (11): every objective chosen in the profile appears here automatically as an editable
 * objective — its name, a default explanation (5 languages) and the player's own title/text once
 * edited. Metric goals (GoalsPanel) are unchanged below.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Pencil, RotateCcw } from "lucide-react";
import { useState } from "react";

import { GameIcon, type GameIconName } from "@/components/common/GameIcon";
import { ToneBadge } from "@/components/common/VisualBadges";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useT, type TranslationKey } from "@/i18n";
import { getMyProfileGoals, saveMyGoalNote, type ProfileGoalView } from "@/lib/goalNotes.functions";
import { goalLabelKey, type GoalCode } from "@/lib/profile/taxonomy";

const KEY = ["profile-goals"] as const;

const ICON: Record<GoalCode, GameIconName> = {
  CLIMB_RATING: "trend",
  AIM_MECHANICS: "crosshair",
  GAMESENSE_DECISION: "map",
  CONSISTENCY: "target",
  COMPETITIVE_TEAM: "trade",
  PRO_CAREER: "clutch",
};

export function ProfileGoals() {
  const t = useT();
  const q = useQuery({ queryKey: KEY, queryFn: () => getMyProfileGoals() });
  if (q.isPending || q.isError || !q.data?.hasPlayer) return null;
  const goals = q.data.goals;
  return (
    <section aria-labelledby="profile-goals-title" className="space-y-3" data-profile-goals>
      <div>
        <h2
          id="profile-goals-title"
          className="flex items-center gap-2 font-display text-lg font-semibold uppercase tracking-wide text-foreground"
        >
          <span aria-hidden className="h-4 w-1 -skew-x-12 rounded-sm bg-primary" />
          {t("vgl52.goals.section")}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("vgl52.goals.sectionDesc")}</p>
      </div>
      {goals.length === 0 ? (
        <div className="surface-panel flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border-strong p-5">
          <p className="text-sm text-muted-foreground">{t("vgl52.goals.empty")}</p>
          <Button asChild size="sm" variant="outline">
            <Link to="/profile">{t("vgl52.goals.choose")}</Link>
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {goals.map((g) => (
            <GoalCard key={g.code} g={g} />
          ))}
        </div>
      )}
    </section>
  );
}

function GoalCard({ g }: { g: ProfileGoalView }) {
  const t = useT();
  const qc = useQueryClient();
  const name = t(goalLabelKey(g.code));
  const defaultText = t(`vgl52.goals.default.${g.code}` as TranslationKey);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(g.title ?? "");
  const [note, setNote] = useState(g.note ?? defaultText);
  const save = useMutation({
    mutationFn: (v: { title: string; note: string }) =>
      saveMyGoalNote({ data: { code: g.code, title: v.title, note: v.note } }),
    onSuccess: (r) => {
      if (r.ok) {
        setEditing(false);
        void qc.invalidateQueries({ queryKey: KEY });
      }
    },
  });
  const edited = g.note !== null;
  return (
    <article
      className="surface-panel vgl-grid relative isolate flex flex-col overflow-hidden rounded-xl border border-border p-5"
      data-profile-goal={g.code}
      data-profile-goal-edited={edited || undefined}
    >
      <span aria-hidden className="absolute left-0 top-0 h-0.5 w-16 bg-primary" />
      <header className="mb-3 flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
          <GameIcon name={ICON[g.code]} className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="break-words font-display text-base font-semibold text-foreground">
            {g.title || name}
          </h3>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {g.title ? <ToneBadge tone="neutral">{name}</ToneBadge> : null}
            {g.primary ? <ToneBadge tone="brand">{t("vgl52.goals.primary")}</ToneBadge> : null}
            {edited ? <ToneBadge tone="context">{t("vgl52.goals.edited")}</ToneBadge> : null}
          </div>
        </div>
        {!editing ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setTitle(g.title ?? "");
              setNote(g.note ?? defaultText);
              setEditing(true);
            }}
            data-profile-goal-edit
          >
            <Pencil className="size-3.5" aria-hidden />
            {t("vgl52.goals.edit")}
          </Button>
        ) : null}
      </header>
      {editing ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ title, note });
          }}
        >
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">
              {t("vgl52.goals.titleLabel")}
            </span>
            <Input
              value={title}
              maxLength={80}
              placeholder={name}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">
              {t("vgl52.goals.noteLabel")}
            </span>
            <Textarea
              value={note}
              maxLength={1200}
              rows={6}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {save.data && !save.data.ok ? (
            <p role="alert" className="text-xs text-destructive">
              {t("vgl52.goals.saveError")}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={save.isPending || note.trim() === ""}>
              {t("vgl52.goals.save")}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setEditing(false)}>
              {t("vgl52.goals.cancel")}
            </Button>
            {edited ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={save.isPending}
                onClick={() => save.mutate({ title: "", note: "" })}
              >
                <RotateCcw className="size-3.5" aria-hidden />
                {t("vgl52.goals.reset")}
              </Button>
            ) : null}
          </div>
        </form>
      ) : (
        <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
          {g.note ?? defaultText}
        </p>
      )}
    </article>
  );
}
