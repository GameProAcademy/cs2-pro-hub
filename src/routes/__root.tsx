import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
// Must use the SAME specifier as every consumer ("@/i18n"). Mixing the alias
// with a relative path can yield two module instances (two React contexts)
// across the SSR/client graphs, which makes useI18n() throw inside the provider.
import { I18nProvider } from "@/i18n";
import { DEFAULT_LOCALE } from "@/i18n/config";
import { requestLocale } from "@/i18n/localeCookie";
import { InitialAppLoader } from "@/components/common/AppLoaders";
import { supabase } from "@/integrations/supabase/client";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { shouldRetryExpiredState } from "@/lib/gameproId/config";
import { startGameProIdSignIn } from "@/lib/gameproId/signIn";
import { GAMEPRO_APP_HOLD, GAMEPRO_APP_SCRIPT, GAMEPRO_APP_SKIP } from "@/lib/pwa/gameproApp";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "CS2 INSIGHTS" },
      {
        name: "description",
        content:
          "Plataforma de análise de performance e treinamento personalizado para Counter-Strike 2.",
      },
      { property: "og:title", content: "CS2 INSIGHTS" },
      {
        property: "og:description",
        content: "Dados, diagnóstico e treinamento para jogadores de Counter-Strike 2.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      // VGL 5.1 (Frente 1): installable app.
      { name: "theme-color", content: "#0d1117" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "CS2 INSIGHTS" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@400;500;600;700&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap",
      },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "apple-touch-icon", href: "/pwa/apple-touch-icon.png" },
      // GamePro App: this small manifest only points to the one app (lib/pwa/gameproApp.ts).
      { rel: "manifest", href: "/gamepro-app.webmanifest" },
    ],
    scripts: [
      {
        src: GAMEPRO_APP_SCRIPT,
        async: true,
        "data-skip": GAMEPRO_APP_SKIP.join(","),
        "data-after": `[${GAMEPRO_APP_HOLD}]`,
      },
    ],
  }),

  shellComponent: RootShell,
  component: RootComponent,
  pendingComponent: InitialAppLoader,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  // The single global I18nProvider lives in the shell, which is the outermost
  // component TanStack Start renders on both SSR and client. Everything below it
  // — RootComponent, its error/not-found boundaries, pending states and every
  // route — is therefore always inside the same context instance. Providing it
  // only in RootComponent leaves the root error/not-found branches outside the
  // tree, where any useT() consumer would read a null context.
  // The document language follows the same cookie the I18nProvider reads (server and client).
  const lang = requestLocale() ?? DEFAULT_LOCALE;
  return (
    <html lang={lang}>
      <head>
        <HeadContent />
      </head>
      <body>
        <I18nProvider>{children}</I18nProvider>
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();

  // GamePro ID: a sign-in that took longer than Supabase's ~5 min state comes back with
  // bad_oauth_state; the GamePro ID session already exists, so one new attempt finishes at once.
  useEffect(() => {
    if (!shouldRetryExpiredState(window.location.search, window.sessionStorage)) return;
    window.history.replaceState(null, "", window.location.pathname);
    void startGameProIdSignIn({});
  }, []);

  // Single global auth subscriber: keeps router/cache in sync with the real session.
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      router.invalidate();
      if (event !== "SIGNED_OUT") queryClient.invalidateQueries();
    });
    return () => data.subscription.unsubscribe();
  }, [router, queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
    </QueryClientProvider>
  );
}
