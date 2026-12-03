/**
 * VGL 7.0 — "Show in mini replay" toggle used by Duels, Deaths, Utility and Moments. The replay
 * is only fetched when opened (one round per request, the existing `getReplaySegment`).
 */
import { useNavigate } from "@tanstack/react-router";
import { Film } from "lucide-react";
import { useState } from "react";

import { MiniReplay } from "@/components/real/RealReplay";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";

export function MiniReplayToggle({
  matchId,
  round,
  tick,
  focus = "you",
  className,
}: {
  matchId: string;
  round: number;
  tick: number;
  focus?: string;
  className?: string;
}) {
  const t = useT();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  return (
    <div className={cn("w-full", className)} data-mini-replay-toggle>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Film className="size-3.5" aria-hidden />
        {open ? t("tr.mini.hide") : t("tr.mini.show")}
      </button>
      {open ? (
        <div className="mt-2 rounded-lg border border-border bg-background/40 p-3">
          <MiniReplay
            matchId={matchId}
            round={round}
            tick={tick}
            focus={focus}
            onOpenFull={() => void navigate({ to: "/replay", search: { matchId, round, tick } })}
          />
        </div>
      ) : null}
    </div>
  );
}
