/**
 * VGL 5.2 (12): one frame for the three account cards of the profile (Steam, FACEIT, Gamers
 * Club) so they carry the same weight: HUD panel, platform mark in a tile, title, subtitle and
 * a lime corner bracket. Presentation only; each card keeps its own content and actions.
 */
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type AccountPlatform = "steam" | "faceit" | "gamersclub";

const ACCENT: Record<AccountPlatform, string> = {
  steam: "text-[#66c0f4] border-[#66c0f4]/35 bg-[#66c0f4]/10",
  faceit: "text-[#ff5500] border-[#ff5500]/35 bg-[#ff5500]/10",
  gamersclub: "text-[#f2c94c] border-[#f2c94c]/35 bg-[#f2c94c]/10",
};

export function AccountShell({
  platform,
  mark,
  title,
  subtitle,
  status,
  children,
  className,
  id,
}: {
  platform: AccountPlatform;
  mark: ReactNode;
  title: string;
  subtitle?: string | undefined;
  status?: ReactNode;
  children: ReactNode;
  className?: string | undefined;
  id?: string | undefined;
}) {
  return (
    <section
      id={id}
      className={cn(
        "surface-panel vgl-grid relative isolate flex h-full min-w-0 flex-col overflow-hidden rounded-xl border border-border",
        className,
      )}
      data-account-card={platform}
    >
      <span aria-hidden className="absolute left-0 top-0 h-0.5 w-20 bg-primary" />
      <span aria-hidden className="absolute left-0 top-0 h-8 w-0.5 bg-primary" />
      <header className="flex items-start gap-3 border-b border-border bg-elevated/40 px-5 py-4">
        <span
          className={cn(
            "flex size-11 shrink-0 items-center justify-center rounded-lg border",
            ACCENT[platform],
          )}
        >
          {mark}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-base font-semibold uppercase tracking-[0.12em] text-foreground">
            {title}
          </h2>
          {subtitle ? (
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{subtitle}</p>
          ) : null}
        </div>
        {status ? <div className="shrink-0">{status}</div> : null}
      </header>
      <div className="flex-1 p-4 sm:p-5">{children}</div>
    </section>
  );
}
