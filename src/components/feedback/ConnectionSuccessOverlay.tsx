/**
 * Full-screen confirmation shown ONCE when the player comes back from a successful
 * Steam or FACEIT link (the callback redirects with `connection=<provider>_success`).
 *
 * Frosted-glass backdrop, a large animated check, "Connected successfully" in the
 * player's language and the provider's mark; it fades out by itself after 8 seconds
 * or on click / Escape. Purely visual: it never decides whether the link worked — the
 * server's redirect does. Honours `prefers-reduced-motion` (no drawing animation).
 */
import { useEffect, useState } from "react";

import { FaceitIcon, SteamIcon } from "@/components/brand/BrandIcons";
import { useT } from "@/i18n";

/** Owner decision (2026-12-02): every connection popup stays 8 s before closing by itself. */
export const SUCCESS_OVERLAY_MS = 8000;
const FADE_MS = 350;

export function ConnectionSuccessOverlay({ provider }: { provider: "steam" | "faceit" | null }) {
  const t = useT();
  // Latched: removing `connection` from the URL (below) makes the page pass `provider = null` on the
  // next render; without the latch the overlay vanished after ~1 s instead of staying 8 s.
  const [shown, setShown] = useState<"steam" | "faceit" | null>(provider);
  const [phase, setPhase] = useState<"in" | "out" | "gone">(provider ? "in" : "gone");

  useEffect(() => {
    if (!provider) return;
    setShown(provider);
    setPhase("in");
    // Shown once: a reload or "back" must not celebrate again.
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get("connection")?.endsWith("_success")) {
        url.searchParams.delete("connection");
        window.history.replaceState(window.history.state, "", url.toString());
      }
    } catch {
      /* ignore */
    }
  }, [provider]);

  // The 8 s run from when the overlay is shown and do NOT depend on `provider` (which goes null
  // as soon as the URL is cleaned): cancelling on that change kept it from ever timing out.
  useEffect(() => {
    if (!shown || phase !== "in") return;
    const out = window.setTimeout(() => setPhase("out"), SUCCESS_OVERLAY_MS);
    return () => window.clearTimeout(out);
  }, [shown, phase]);

  useEffect(() => {
    if (phase !== "out") return;
    const gone = window.setTimeout(() => setPhase("gone"), FADE_MS);
    return () => window.clearTimeout(gone);
  }, [phase]);

  useEffect(() => {
    if (phase !== "in") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPhase("out");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase]);

  if (!shown || phase === "gone") return null;
  const Mark = shown === "steam" ? SteamIcon : FaceitIcon;

  return (
    <div
      role="status"
      aria-live="polite"
      data-connection-success={shown}
      onClick={() => setPhase("out")}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-background/40 backdrop-blur-md transition-opacity duration-300 data-[phase=out]:opacity-0"
      data-phase={phase}
    >
      <div className="cs-success-card flex flex-col items-center gap-5 rounded-3xl border border-white/15 bg-white/5 px-12 py-10 shadow-2xl backdrop-blur-xl">
        <svg
          viewBox="0 0 120 120"
          className="size-32 text-success drop-shadow-[0_0_24px_currentColor] sm:size-40"
          aria-hidden
        >
          <circle
            className="cs-success-ring"
            cx="60"
            cy="60"
            r="52"
            fill="none"
            stroke="currentColor"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <path
            className="cs-success-check"
            d="M38 62 L53 77 L84 45"
            fill="none"
            stroke="currentColor"
            strokeWidth="8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <p className="text-center font-display text-2xl font-semibold tracking-wide text-foreground sm:text-3xl">
          {t("link.success.title")}
        </p>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Mark className="size-4" />
          {t(shown === "steam" ? "identity.source.steam" : "identity.source.faceit")}
        </p>
      </div>
    </div>
  );
}
