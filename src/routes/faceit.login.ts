/**
 * "Continue with FACEIT" as a separate way into CS2 INSIGHTS is retired (owner decision,
 * 2026-12-19): the GamePro ID is the only way to sign in or create an account, and FACEIT is linked
 * at the GamePro ID for every platform. Old links land on the sign-in.
 */
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/faceit/login")({
  server: {
    handlers: {
      GET: async () =>
        new Response(null, {
          status: 303,
          headers: { location: "/login", "cache-control": "no-store" },
        }),
    },
  },
});
