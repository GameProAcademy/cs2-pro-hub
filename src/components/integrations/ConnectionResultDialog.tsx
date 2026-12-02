/**
 * One result popup for connected accounts (Steam, FACEIT, Gamers Club link).
 *
 * The OAuth/OpenID callbacks land on /profile?connection=…; the cards that also show the result
 * inline sit far down the page, so without this the player saw nothing. The popup only REPORTS an
 * outcome the server already decided (success or a public reason code); it never retries or links.
 */
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { useEffect, useRef } from "react";

import { SUCCESS_OVERLAY_MS } from "@/components/feedback/ConnectionSuccessOverlay";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/i18n";
import type { TranslationKey } from "@/i18n/config";

export type ConnectionPlatform = "steam" | "faceit" | "gamersclub";

export interface ConnectionResult {
  platform: ConnectionPlatform;
  status: "success" | "error";
  /** Public reason code (steam.reason.* / faceit.reason.*); ignored for success. */
  reason?: string;
  /** Gamers Club only: the link was removed rather than saved. */
  removed?: boolean;
}

const KNOWN_REASONS: Record<"steam" | "faceit", RegExp> = {
  steam: /^[a-z_]{1,40}$/,
  faceit: /^[a-z_]{1,40}$/,
};

export function connectionResultText(r: ConnectionResult): {
  title: TranslationKey;
  body: TranslationKey;
} {
  if (r.platform === "gamersclub") {
    if (r.status === "error") return { title: "conn.gc.errorTitle", body: "vgl52.gc.saveError" };
    return r.removed
      ? { title: "conn.gc.removedTitle", body: "conn.gc.removedBody" }
      : { title: "conn.gc.successTitle", body: "conn.gc.successBody" };
  }
  if (r.status === "success") {
    return r.platform === "steam"
      ? { title: "conn.steam.successTitle", body: "conn.steam.successBody" }
      : { title: "conn.faceit.successTitle", body: "faceit.success" };
  }
  const reason = r.reason && KNOWN_REASONS[r.platform].test(r.reason) ? r.reason : "error";
  return {
    title: r.platform === "steam" ? "conn.steam.errorTitle" : "conn.faceit.errorTitle",
    body: `${r.platform}.reason.${reason}` as TranslationKey,
  };
}

export function ConnectionResultDialog({
  result,
  onClose,
}: {
  result: ConnectionResult | null;
  onClose: () => void;
}) {
  const t = useT();
  // Same on-screen time as the success overlay (8 s), then it closes by itself. The timer is
  // tied to the popup being shown, not to `onClose` identity, so parent re-renders don't extend it.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => closeRef.current(), SUCCESS_OVERLAY_MS);
    return () => window.clearTimeout(timer);
  }, [result]);
  if (!result) return null;
  const text = connectionResultText(result);
  const ok = result.status === "success";
  // An unknown reason key falls back to the generic message instead of showing a raw key.
  const translated = t(text.body);
  const body =
    translated === text.body && !ok
      ? t(`${result.platform === "faceit" ? "faceit" : "steam"}.reason.error` as TranslationKey)
      : translated;
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        className="max-w-md"
        data-connection-result={`${result.platform}:${result.status}`}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {ok ? (
              <CheckCircle2 className="size-5 text-primary" aria-hidden />
            ) : (
              <AlertTriangle className="size-5 text-destructive" aria-hidden />
            )}
            {t(text.title)}
          </DialogTitle>
          <DialogDescription>{body}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={onClose}>{t("conn.ok")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
