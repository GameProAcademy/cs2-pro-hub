/**
 * CS2 PRO TIMES — "Procurando time (LFT)" card on the player hub (/team), below the three cards
 * (owner decision, 21/12/2026). The only place with the LFT form; /teams links here.
 */
import { GraduationCap } from "lucide-react";
import { useEffect, useRef } from "react";

import { LftEditor } from "@/components/team/LftEditor";
import { useT } from "@/i18n";

export function LftCard() {
  const t = useT();
  const ref = useRef<HTMLElement>(null);
  // "Editar perfil LFT" on /teams links to /team#lft: the card renders after the team state loads,
  // so scroll here once it exists.
  useEffect(() => {
    if (window.location.hash === "#lft") ref.current?.scrollIntoView({ block: "start" });
  }, []);
  return (
    <section
      ref={ref}
      id="lft"
      className="scroll-mt-24 rounded-xl border border-border bg-card p-5"
      data-lft-panel
    >
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold uppercase tracking-wide text-foreground">
        <GraduationCap className="size-5 text-primary" aria-hidden />
        {t("team.lft.panelTitle")}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("team.lft.panelBody")}</p>
      <div className="mt-4">
        <LftEditor />
      </div>
    </section>
  );
}
