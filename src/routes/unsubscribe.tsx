import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { AuthLayout } from "@/components/layout/AuthLayout";
import { Button } from "@/components/ui/button";
import { useT, type TranslationKey } from "@/i18n";
import { tokenFromHash, unsubscribeReminders } from "@/lib/account/emailLinks.functions";

/**
 * "Stop receiving these reminders" from a reengagement e-mail (2026-12-10). The token arrives in
 * the URL fragment; nothing happens until the person confirms with the button (a link scanner
 * that only opens the page changes nothing). The 2-day notice before a deactivation for
 * inactivity is a service notice and is still sent.
 */
export const Route = createFileRoute("/unsubscribe")({
  ssr: false,
  head: () => ({ meta: [{ title: "CS2 PRO AI COACH" }] }),
  component: UnsubscribePage,
});

const tk = (k: string) => k as TranslationKey;

function UnsubscribePage() {
  const t = useT();
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [state, setState] = useState<"idle" | "busy" | "done" | "failed">("idle");

  useEffect(() => {
    setToken(tokenFromHash(window.location.hash));
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  if (token === undefined) return null;
  if (!token || state === "failed")
    return (
      <AuthLayout
        title={t(tk("m3.unsubscribe.invalid.title"))}
        subtitle={t(tk("m3.unsubscribe.invalid.body"))}
      >
        <Button asChild className="w-full">
          <Link to="/login">{t(tk("m3.emailLink.toLogin"))}</Link>
        </Button>
      </AuthLayout>
    );
  if (state === "done")
    return (
      <AuthLayout
        title={t(tk("m3.unsubscribe.done.title"))}
        subtitle={t(tk("m3.unsubscribe.done.body"))}
      >
        <Button asChild variant="outline" className="w-full">
          <Link to="/login">{t(tk("m3.emailLink.toLogin"))}</Link>
        </Button>
      </AuthLayout>
    );
  return (
    <AuthLayout title={t(tk("m3.unsubscribe.title"))} subtitle={t(tk("m3.unsubscribe.body"))}>
      <Button
        className="w-full"
        disabled={state === "busy"}
        onClick={async () => {
          setState("busy");
          const r = await unsubscribeReminders({ data: { token } }).catch(() => ({ ok: false }));
          setState(r.ok ? "done" : "failed");
        }}
      >
        {t(tk("m3.unsubscribe.confirm"))}
      </Button>
    </AuthLayout>
  );
}
