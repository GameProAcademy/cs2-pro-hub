/**
 * PX 2.0 — "Painel inicial" (inside Preferências, below the profile photo). Shown only to a
 * member of a team as the SERVER reports it (`useTeamNav` → `getMyTeamState`). The choice is a
 * display preference in the auth user's metadata: it never grants access, and the team panel is
 * used only while the server still says the user is a member (src/lib/startPanel.ts).
 */
import { useEffect, useState } from "react";

import { useTeamNav } from "@/components/team/useTeamNav";
import { useT } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { readStartPanel, START_PANEL_META_KEY, type StartPanel } from "@/lib/startPanel";
import { cn } from "@/lib/utils";

const OPTIONS: { value: StartPanel; label: "px2.start.personal" | "px2.start.team" }[] = [
  { value: "personal", label: "px2.start.personal" },
  { value: "team", label: "px2.start.team" },
];

export function StartPanelCard() {
  const t = useT();
  const team = useTeamNav();
  const [value, setValue] = useState<StartPanel | null>(null);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => {
    let alive = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (alive) setValue(readStartPanel(data.session?.user.user_metadata));
    });
    return () => {
      alive = false;
    };
  }, []);

  // Not a member (or still loading): nothing to choose.
  if (team.loading || team.mode !== "member" || value === null) return null;

  async function choose(next: StartPanel) {
    if (next === value || state === "saving") return;
    const previous = value;
    setValue(next);
    setState("saving");
    const { error } = await supabase.auth.updateUser({ data: { [START_PANEL_META_KEY]: next } });
    if (error) {
      setValue(previous);
      setState("error");
      return;
    }
    setState("saved");
  }

  return (
    // PX 2.0 fechamento: same section-title treatment as "Foto de perfil" (AvatarCard embedded),
    // no rule behind the title — both are parts of the one Preferências card.
    <section
      className="mt-6 space-y-3"
      data-start-panel={value}
      aria-labelledby="start-panel-title"
    >
      <p
        id="start-panel-title"
        className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground"
      >
        {t("px2.start.title")}
      </p>
      <p className="text-sm text-muted-foreground">{t("px2.start.hint")}</p>
      <div className="grid gap-2" role="radiogroup" aria-labelledby="start-panel-title">
        {OPTIONS.map((o) => {
          const on = value === o.value;
          return (
            <label
              key={o.value}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 transition-colors hover:border-primary/40",
                on && "border-primary/60 bg-primary/5",
              )}
              data-start-panel-option={o.value}
            >
              <input
                type="radio"
                name="start-panel"
                value={o.value}
                checked={on}
                disabled={state === "saving"}
                onChange={() => void choose(o.value)}
                className="mt-1 accent-[var(--primary)]"
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">{t(o.label)}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {t(o.value === "team" ? "px2.start.teamDesc" : "px2.start.personalDesc")}
                </span>
              </span>
            </label>
          );
        })}
      </div>
      <p className="mt-2 min-h-4 text-xs" role="status" aria-live="polite">
        {state === "saved" ? (
          <span className="text-success">{t("px2.start.saved")}</span>
        ) : state === "error" ? (
          <span className="text-destructive">{t("px2.start.error")}</span>
        ) : null}
      </p>
    </section>
  );
}
