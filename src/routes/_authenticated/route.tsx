import { useQuery } from "@tanstack/react-query";
import { Outlet, createFileRoute, useLocation } from "@tanstack/react-router";

import { NavigateOnce } from "@/components/common/NavigateOnce";
import { PassGate } from "@/components/pass/PassGate";
import { PaymentNotice } from "@/components/pass/GameProBilling";
import { AcademyProvider } from "@/components/academy/AcademyProvider";
import { InitialAppLoader } from "@/components/common/AppLoaders";
import { ActivationError, SetupDock } from "@/components/onboarding/SetupDock";
import { isSetupAllowedPath } from "@/config/onboarding";
import { ACTIVATION_QUERY_KEY, getActivationState } from "@/lib/onboarding.functions";
import { supabase } from "@/integrations/supabase/client";
import { fetchAccountStatus } from "@/lib/auth";
import { safeReturnTo } from "@/lib/postLogin";

/**
 * Authenticated gate. The session can only be read in the browser, so the
 * subtree is client-rendered (`ssr: false`).
 *
 * The decision is taken in `beforeLoad` (fail-closed), but the NAVIGATION away
 * happens during render, through `<NavigateOnce>` (one navigation per mount; see that component). Throwing a redirect from
 * `beforeLoad` swaps the rendered route while React is still hydrating the
 * server markup (hydration mismatch), and navigating from an effect can update
 * a component the router has already unmounted ("state update on a component
 * that hasn't mounted yet"). Declarative navigation avoids both while staying
 * just as closed: children are never rendered without an active session whose
 * account status is `active`.
 */
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return { user: null, mfa: false as const };

    // Fail-closed: a valid session is not enough. The profile must exist and
    // be confirmed active, otherwise the session is ended.
    const status = await fetchAccountStatus(data.user.id);
    // Optional two-step verification (e-mail code): an account that enabled it and has not
    // verified this session goes to /mfa — the database serves it nothing until then. It is NOT
    // signed out: the second step is all that is missing. Accounts without it skip this.
    if (status === "mfa") return { user: null, mfa: true as const };
    if (status !== "active") {
      await supabase.auth.signOut();
      return { user: null, mfa: false as const };
    }

    return { user: data.user, mfa: false as const };
  },
  pendingComponent: InitialAppLoader,
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { user, mfa } = Route.useRouteContext();
  const location = useLocation();

  // VGLX: keep where the visitor was going, so the login can bring them back.
  if (!user && mfa) {
    const returnTo = safeReturnTo(location.href);
    return <NavigateOnce to="/mfa" search={returnTo ? { returnTo } : {}} replace />;
  }
  if (!user) {
    const returnTo = safeReturnTo(location.href);
    return <NavigateOnce to="/login" search={returnTo ? { returnTo } : {}} replace />;
  }
  return (
    <>
      <PassGate pathname={location.pathname}>
        <ActivationGate pathname={location.pathname} />
      </PassGate>
      {/* Missão 3.0: global payment popup (reason from the GamePro Core snapshot). */}
      <PaymentNotice pathname={location.pathname} />
    </>
  );
}

/**
 * ONBOARDING 1.0 — the ONE activation gate of the authenticated area. The decision is the
 * server's (`getActivationState`: account age, admin role, own valid demo matches); the client
 * only routes on it. Not activated: setup pages render (with the setup dock), every other page
 * goes to /setup. Activated: everything renders, /setup included (it shows the completed state).
 * A failed read never unlocks: it shows an error with retry and sign-out.
 */
function ActivationGate({ pathname }: { pathname: string }) {
  const activation = useQuery({
    queryKey: ACTIVATION_QUERY_KEY,
    queryFn: () => getActivationState(),
    staleTime: 60_000,
    // While setting up, follow the real processing (jobs finish while the player waits).
    refetchInterval: (q) => (q.state.data && !q.state.data.activated ? 15_000 : false),
  });
  if (activation.isPending) return <InitialAppLoader />;
  if (activation.isError || !activation.data)
    return <ActivationError onRetry={() => void activation.refetch()} />;
  if (activation.data.activated)
    return (
      <AcademyProvider>
        <Outlet />
      </AcademyProvider>
    );
  if (!isSetupAllowedPath(pathname)) return <NavigateOnce to="/setup" replace />;
  return (
    <AcademyProvider>
      <Outlet />
      {pathname.startsWith("/setup") ? null : <SetupDock state={activation.data} />}
    </AcademyProvider>
  );
}
