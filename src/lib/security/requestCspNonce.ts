import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

import { CSP_NONCE_HEADER, NONCE_RE } from "./cspNonce";

/** Nonce of the page being rendered (server only; the browser reads it from the page itself). */
export const requestCspNonce = createIsomorphicFn()
  .server((): string | undefined => {
    try {
      const value = getRequest()?.headers.get(CSP_NONCE_HEADER);
      return value && NONCE_RE.test(value) ? value : undefined;
    } catch {
      return undefined;
    }
  })
  .client((): string | undefined => undefined);
