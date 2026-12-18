// W7 — production wrapper around the nitro app: publishes the Worker bindings for the app code
// (same key as the staging gate, src/lib/storage/bindings.server.ts BINDINGS_REGISTRY_KEY) and
// delegates. No gate, no header changes.
export const BINDINGS_REGISTRY_KEY = "__CS2PRO_BINDINGS__";

export function createProductionWorker(app) {
  return {
    async fetch(request, env, ctx) {
      globalThis[BINDINGS_REGISTRY_KEY] = env;
      return app.fetch(request, env, ctx);
    },
  };
}
