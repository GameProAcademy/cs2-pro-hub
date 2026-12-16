// Outermost Worker entry for the STAGING Worker `cs2pro-web` (copied next to nitro's index.mjs by
// staging-deploy.mjs, which makes it `main`). Every request — pages, server functions, /api/*,
// static assets (run_worker_first) — passes the staging gate before nitro sees it.
import app from "./index.mjs";
import { createGatedWorker } from "./staging-gate.mjs";

export default createGatedWorker(app);
