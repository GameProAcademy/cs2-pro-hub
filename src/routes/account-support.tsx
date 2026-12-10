import { createFileRoute, Link } from "@tanstack/react-router";

import { AuthLayout } from "@/components/layout/AuthLayout";
import { Button } from "@/components/ui/button";
import { useT, type TranslationKey } from "@/i18n";

/**
 * Public page linked from the "account deactivated by the GamePro team" e-mail (2026-12-10): the
 * person cannot sign in, so the in-app support page is out of reach. Shows the support address
 * as text (the codebase never links to e-mail clients).
 */
export const Route = createFileRoute("/account-support")({
  head: () => ({ meta: [{ title: "Suporte — CS2 PRO AI COACH" }] }),
  component: AccountSupportPage,
});

const tk = (k: string) => k as TranslationKey;
const SUPPORT = "support@gamepro.academy";

function AccountSupportPage() {
  const t = useT();
  return (
    <AuthLayout title={t(tk("m3.accountSupport.title"))} subtitle={t(tk("m3.accountSupport.body"))}>
      <div className="space-y-4">
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            {t(tk("m3.accountSupport.addressLabel"))}
          </p>
          <p className="mt-1 select-all font-mono text-base text-foreground" data-support-address>
            {SUPPORT}
          </p>
        </div>
        <Button asChild variant="outline" className="w-full">
          <Link to="/login">{t(tk("m3.emailLink.toLogin"))}</Link>
        </Button>
      </div>
    </AuthLayout>
  );
}
