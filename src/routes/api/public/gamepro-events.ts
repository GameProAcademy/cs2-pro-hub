/**
 * GamePro ID account events receiver. Public on purpose: the request is authenticated by the signed
 * `event_token` (see `handleAccountEvent`).
 */
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/gamepro-events")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleAccountEvent } = await import("@/lib/gameproId/accountEvents.server");
        return handleAccountEvent(request);
      },
    },
  },
});
