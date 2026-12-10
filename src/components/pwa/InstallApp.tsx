/**
 * PWA Install 2.0 — installable app UI. One entry in the menu (desktop sidebar, below Tutorial
 * e Suporte; mobile drawer) while the app is not installed: where the browser offers it, the
 * click opens the NATIVE install dialog directly; elsewhere, the steps for this browser. A small
 * banner (never on the first visit; after a close: 7 days, 30 days, then never) does the same.
 * Never a fake "native" button, never a prompt without a click.
 */
import { Download, Share, X } from "lucide-react";
import { useEffect, useState } from "react";

import gameproSymbol from "@/assets/gamepro-symbol.png";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT, type TranslationKey } from "@/i18n";
import type { PwaInstallMode } from "@/lib/pwa/install";
import { dismissInvite, promptInstall, startPwa, usePwaInstall } from "@/lib/pwa/usePwaInstall";
import { cn } from "@/lib/utils";

const STEPS: Record<Exclude<PwaInstallMode, "prompt" | "unsupported">, string> = {
  "ios-share": "vgl51.pwa.ios",
  "mac-safari": "vgl51.pwa.macSafari",
  chromium: "vgl51.pwa.chromium",
  "android-menu": "vgl51.pwa.android",
  "in-app": "nav1.pwa.inapp",
};

/** Opens the native dialog where it exists; otherwise the instructions for this browser. */
function useInstallAction() {
  const pwa = usePwaInstall();
  const [help, setHelp] = useState(false);
  const act = async () => {
    if (pwa.canPrompt) {
      const r = await promptInstall();
      if (r === "unavailable") setHelp(true);
      return;
    }
    setHelp(true);
  };
  return { pwa, act, help, setHelp };
}

export function InstallInstructions({
  open,
  onOpenChange,
  mode,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  mode: PwaInstallMode;
}) {
  const t = useT();
  const steps = mode === "prompt" ? STEPS.chromium : mode === "unsupported" ? null : STEPS[mode];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-pwa-instructions={mode}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <img src={gameproSymbol} alt="" className="size-6" />
            {mode === "in-app" ? t("nav1.pwa.inapp.title") : t("vgl51.pwa.dialog.title")}
          </DialogTitle>
          <DialogDescription>{t("vgl51.pwa.dialog.intro")}</DialogDescription>
        </DialogHeader>
        {steps ? (
          <ol className="space-y-3">
            {[1, 2, 3].map((n) => (
              <li key={n} className="flex gap-3 text-sm">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/15 font-mono text-xs text-primary">
                  {n}
                </span>
                <span className="leading-relaxed">
                  {n === 1 && mode === "ios-share" ? (
                    <Share
                      className="mr-1 inline size-4 align-text-bottom text-primary"
                      aria-hidden
                    />
                  ) : null}
                  {t(`${steps}.${n}` as TranslationKey)}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm leading-relaxed text-muted-foreground" data-pwa-unsupported>
            {t("vgl51.pwa.unsupported")}
          </p>
        )}
        {mode === "ios-share" ? (
          <p className="text-xs text-muted-foreground">{t("vgl51.pwa.ios.note")}</p>
        ) : null}
        <DialogFooter>
          <Button type="button" onClick={() => onOpenChange(false)}>
            {t("vgl51.pwa.done")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Menu entry. Renders nothing once the app is installed (or while the state is unknown). */
export function InstallAppButton({
  className,
  compact = false,
}: {
  className?: string;
  /** Icon-only (collapsed desktop sidebar); the label stays as the accessible name. */
  compact?: boolean;
}) {
  const t = useT();
  const { pwa, act, help, setHelp } = useInstallAction();
  if (pwa.state === "installed" || pwa.state === "unknown" || !pwa.platform) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => void act()}
        className={cn(
          "flex min-h-10 w-full items-center gap-2 rounded-md px-3 text-sm text-muted-foreground transition-colors hover:bg-sidebar-accent/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          compact && "justify-center px-0",
          className,
        )}
        data-pwa-install-button={pwa.platform.mode}
        data-pwa-state={pwa.state}
        aria-label={compact ? t("vgl51.pwa.button") : undefined}
        title={compact ? t("vgl51.pwa.button") : undefined}
      >
        <Download className="size-4 shrink-0" aria-hidden />
        {compact ? null : t("vgl51.pwa.button")}
      </button>
      <InstallInstructions open={help} onOpenChange={setHelp} mode={pwa.platform.mode} />
    </>
  );
}

/**
 * Starts the PWA wiring and shows the banner when due. Mounted by the app shell; the decision
 * lives in a module store, so changing route never re-opens a closed or answered banner.
 * Mobile: a slim bar above the bottom navigation, clear of the Coach button. Desktop: the
 * bottom of the content column, at the Coach button's height.
 */
export function InstallInvite({
  suppressed = false,
}: {
  /** True while something more important owns the bottom of the screen (setup in progress). */
  suppressed?: boolean;
}) {
  const t = useT();
  const { pwa, act, help, setHelp } = useInstallAction();
  useEffect(() => startPwa(), []);
  const show =
    !suppressed &&
    pwa.inviteOpen &&
    pwa.platform !== null &&
    (pwa.state === "installable" || pwa.state === "manual_install_required");
  if (!show)
    return (
      <InstallInstructions
        open={help}
        onOpenChange={setHelp}
        mode={pwa.platform?.mode ?? "chromium"}
      />
    );
  const platform = pwa.platform!;
  const mobile = platform.device === "mobile";
  return (
    <>
      <aside
        role="region"
        aria-label={t("vgl51.pwa.button")}
        className={cn(
          "fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] left-3 right-[4.75rem] z-40 flex items-center gap-3 rounded-xl border border-primary/25 bg-card/90 p-2.5 pl-3 shadow-[0_12px_40px_-12px_rgba(0,0,0,0.7)] backdrop-blur-xl",
          "lg:bottom-6 lg:left-[calc(16rem+(100vw-16rem)/2)] lg:right-auto lg:w-[min(36rem,calc(100vw-39rem))] lg:-translate-x-1/2 lg:p-3",
        )}
        data-pwa-invite={platform.device}
      >
        <img src={gameproSymbol} alt="" className="size-8 shrink-0 rounded-md" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-xs font-semibold uppercase tracking-wide sm:text-sm">
            {mobile ? t("vgl51.pwa.invite.titleMobile") : t("vgl51.pwa.invite.titleDesktop")}
          </p>
          <p className="hidden text-xs text-muted-foreground lg:line-clamp-1 lg:block">
            {t("vgl51.pwa.invite.body")}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          className="shrink-0"
          onClick={() => void act()}
          data-pwa-invite-action
        >
          {pwa.canPrompt ? (
            <>
              <Download className="size-4" aria-hidden />
              {t("vgl51.pwa.invite.install")}
            </>
          ) : (
            t("vgl51.pwa.invite.how")
          )}
        </Button>
        <button
          type="button"
          onClick={() => dismissInvite()}
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={t("vgl51.pwa.invite.close")}
          data-pwa-invite-close
        >
          <X className="size-4" aria-hidden />
        </button>
      </aside>
      <InstallInstructions open={help} onOpenChange={setHelp} mode={platform.mode} />
    </>
  );
}
