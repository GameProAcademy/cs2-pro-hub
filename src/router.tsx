import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { requestCspNonce } from "./lib/security/requestCspNonce";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient();
  const nonce = requestCspNonce();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    ...(nonce ? { ssr: { nonce } } : {}),
  });

  return router;
};
