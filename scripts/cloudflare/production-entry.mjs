// Outermost Worker entry for PRODUCTION `cs2pro-web` (copied next to nitro's index.mjs by
// production-deploy.mjs, which makes it `main`). The nitro entry never passes `env` to the app,
// so the R2 buckets (DEMOS, MEDIA, EVIDENCE) are published on the process-wide registry read by
// src/lib/storage/bindings.server.ts. Without it the app falls back to Supabase Storage (W7 bug:
// demo uploads went to /storage/v1/upload/resumable and failed with 404).
import app from "./index.mjs";
import { createProductionWorker } from "./production-worker.mjs";

export default createProductionWorker(app);
