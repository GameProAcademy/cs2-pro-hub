/**
 * Contextual guidance for the Match Importer extension, driven ONLY by `useImportEnvironment()`:
 * phones and tablets get "continue on a computer" (never an install/import button), an installed
 * desktop app without a bridge gets "open in the browser", an unsupported desktop browser gets
 * "use Chrome or Edge". The Steam codes method and the rest of the app are never hidden by this.
 */
import { Check, Copy, ExternalLink, Laptop, MonitorSmartphone, RefreshCw } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { TranslationKey } from "@/i18n/config";
import { browserAddressFor } from "@/lib/environment/importEnvironment";
import type { ImportEnvironmentState } from "@/lib/environment/useImportEnvironment";

/** States in which the extension cannot be used from this window. */
export function extensionBlocked(env: ImportEnvironmentState): boolean {
  return (
    env.recommendedAction === "use_computer" ||
    env.recommendedAction === "use_computer_app" ||
    env.recommendedAction === "open_in_browser" ||
    env.recommendedAction === "unsupported_browser"
  );
}

function currentAddress(): string {
  if (typeof window === "undefined") return "https://gamepro.network/connected-accounts";
  return browserAddressFor(window.location.pathname, window.location.origin);
}

function CopyAddress() {
  const t = useT();
  const [copied, setCopied] = useState<"idle" | "ok" | "fail">("idle");
  return (
    <Button
      size="lg"
      variant="outline"
      className="min-h-11"
      data-env-copy
      onClick={() => {
        const url = currentAddress();
        void navigator.clipboard
          ?.writeText(url)
          .then(() => setCopied("ok"))
          .catch(() => setCopied("fail"));
        if (!navigator.clipboard) setCopied("fail");
      }}
    >
      {copied === "ok" ? (
        <Check className="size-4" aria-hidden />
      ) : (
        <Copy className="size-4" aria-hidden />
      )}
      {copied === "ok" ? t("env.copied") : t("env.copy")}
      {copied === "fail" ? <span className="sr-only">{t("env.copyFailed")}</span> : null}
    </Button>
  );
}

/** Full guidance card (Match Importer card on Connected Accounts). Null when not blocked. */
export function ImporterEnvironmentNotice({ env }: { env: ImportEnvironmentState }) {
  const t = useT();
  if (!extensionBlocked(env)) return null;
  const key = env.recommendedAction as
    "use_computer" | "use_computer_app" | "open_in_browser" | "unsupported_browser";
  const Icon =
    key === "open_in_browser" || key === "unsupported_browser" ? Laptop : MonitorSmartphone;
  return (
    <div
      className="mt-4 space-y-3 rounded-lg border border-context/30 bg-context/5 p-4"
      data-import-env={key}
      data-env-device={env.deviceType}
      data-env-display={env.displayMode}
    >
      <p className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em] text-context">
        <Icon className="size-4" aria-hidden /> {t(`env.${key}.eyebrow` as TranslationKey)}
      </p>
      <h3 className="font-display text-base font-semibold text-foreground">
        {t(`env.${key}.title` as TranslationKey)}
      </h3>
      <p className="text-sm text-muted-foreground">{t(`env.${key}.text` as TranslationKey)}</p>
      {key === "open_in_browser" ? (
        <p className="text-xs text-muted-foreground">{t("env.open_in_browser.menuHint")}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {key === "open_in_browser" ? (
          <Button asChild size="lg" className="min-h-11">
            <a href={currentAddress()} target="_blank" rel="noopener noreferrer" data-env-open>
              <ExternalLink className="size-4" aria-hidden /> {t("env.open")}
            </a>
          </Button>
        ) : null}
        <CopyAddress />
        {key === "open_in_browser" || key === "unsupported_browser" ? (
          <Button size="lg" variant="ghost" className="min-h-11" onClick={env.recheck}>
            <RefreshCw className="size-4" aria-hidden /> {t("env.recheck")}
          </Button>
        ) : null}
      </div>
      {key === "use_computer" || key === "use_computer_app" ? (
        <p className="text-xs text-muted-foreground">{t("env.rest")}</p>
      ) : null}
    </div>
  );
}

/** One-line version for panels that already explain the import (Steam method 2, Gamers Club). */
export function ImporterEnvironmentHint({ env }: { env: ImportEnvironmentState }) {
  const t = useT();
  if (!extensionBlocked(env)) return null;
  return (
    <p
      className="rounded-lg border border-context/30 bg-context/5 px-3 py-2 text-xs text-muted-foreground"
      data-import-env-hint={env.recommendedAction}
    >
      {t(`env.${env.recommendedAction}.short` as TranslationKey)}
    </p>
  );
}
