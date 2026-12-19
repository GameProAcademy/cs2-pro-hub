/**
 * GamePro ID back-channel logout receiver. Public on purpose: the request is authenticated by the
 * signed `logout_token` (see `handleBackchannelLogout`).
 */
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/gamepro-backchannel-logout")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleBackchannelLogout } = await import("@/lib/gameproId/backchannel.server");
        return handleBackchannelLogout(request);
      },
    },
  },
});
