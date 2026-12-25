/**
 * GamePro App in the Insights shell: the menu entry (desktop sidebar, below Tutorial e Suporte;
 * mobile drawer) and the wait mark for the invite. The invite itself is drawn by the shared
 * script (lib/pwa/gameproApp.ts), the same on every GamePro platform.
 */
import { Download, LayoutGrid } from "lucide-react";
import { useEffect } from "react";

import { useT } from "@/i18n";
import {
  GAMEPRO_APP_HOLD,
  openGameProApp,
  registerServiceWorker,
  useGameProApp,
} from "@/lib/pwa/gameproApp";
import { cn } from "@/lib/utils";

/** "Install App" while it is not installed; inside the app, "Switch area" (the area chooser). */
export function InstallAppButton({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  const t = useT();
  const state = useGameProApp();
  if (state !== "available" && state !== "inside") return null;
  const inside = state === "inside";
  const label = t(inside ? "vgl51.pwa.switch" : "vgl51.pwa.button");
  const Icon = inside ? LayoutGrid : Download;
  return (
    <button
      type="button"
      onClick={openGameProApp}
      className={cn(
        "flex min-h-10 w-full items-center gap-2 rounded-md px-3 text-sm text-muted-foreground transition-colors hover:bg-sidebar-accent/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        compact && "justify-center px-0",
        className,
      )}
      data-gp-app-menu={state}
      aria-label={compact ? label : undefined}
      title={compact ? label : undefined}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      {compact ? null : label}
    </button>
  );
}

/** Mounted by the shell: while `suppressed`, the invite waits (setup in progress, Coach composer). */
export function InstallInvite({ suppressed = false }: { suppressed?: boolean }) {
  useEffect(registerServiceWorker, []);
  return suppressed ? (
    <i
      aria-hidden
      className="pointer-events-none fixed left-0 top-0 size-px"
      {...{ [GAMEPRO_APP_HOLD]: "" }}
    />
  ) : null;
}
