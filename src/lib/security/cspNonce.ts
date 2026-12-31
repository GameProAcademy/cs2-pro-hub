/**
 * Script allowlist for the pages (CSP `script-src`).
 *
 * TanStack Start writes inline hydration scripts, so `'self'` alone would stop the app. Each page
 * request gets a random nonce: `src/server.ts` puts it in a request header (always replacing what
 * the visitor sent), the router stamps it on its own scripts (`ssr.nonce`) and the same value goes
 * in the response header. An injected script has no nonce and does not run.
 */
export const CSP_NONCE_HEADER = "x-gp-csp-nonce";
export const NONCE_RE = /^[A-Za-z0-9+/]{22}==$/;

export function newCspNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}

/** The page request carrying the nonce. A nonce sent by the visitor never survives. */
export function withCspNonce(request: Request, nonce: string): Request {
  const headers = new Headers(request.headers);
  headers.set(CSP_NONCE_HEADER, nonce);
  return new Request(request, { headers });
}

/**
 * Who may run scripts: this site, its nonce, the GamePro App button (id.gamepro.gg) and Turnstile.
 * `wasm-unsafe-eval` only allows compiling WebAssembly (never `eval`); workers come from this site.
 */
export function scriptPolicy(nonce: string): string {
  return [
    `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval' https://id.gamepro.gg https://challenges.cloudflare.com`,
    "script-src-attr 'none'",
    "worker-src 'self' blob:",
  ].join("; ");
}
