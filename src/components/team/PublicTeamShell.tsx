/** CS2 PRO TIMES — frame of the public team pages (visitors without an account included). */
import type { ReactNode } from "react";

import { useT } from "@/i18n";

export function PublicTeamShell({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <a
            href="/"
            className="font-display text-sm font-bold uppercase tracking-[0.2em] text-primary"
          >
            CS2 PRO · {t("team.eyebrow")}
          </a>
          <a href="/login" className="text-sm font-semibold text-foreground hover:text-primary">
            {t("team.inv.landing.login")}
          </a>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
