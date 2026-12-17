import { supabaseAdmin } from "./client.server";

/** W6: upper bound on how long a refused scheduler call waits for its security event. */
export const CRON_AUTH_EVENT_WAIT_MS = 1500;

async function withinMs(work: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  try {
    await Promise.race([
      work.then(
        () => undefined,
        () => undefined,
      ),
      timeout,
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

/** Constant-time comparison of two strings through their SHA-256 digests (equal length). */
async function sameSecret(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/**
 * W6: a refused scheduler call (public endpoint protected only by the scheduler secret) is recorded
 * as `cron.auth_failed`. Awaited and bounded, like worker.auth_failed (#672): on Workers a write left
 * running after the response can be cancelled. Never records the supplied value.
 */
async function refused(request: Request, reason: "missing" | "invalid"): Promise<Response> {
  await withinMs(
    import("@/lib/security/securityEvents.server").then(
      async ({ recordSecurityEvent, securityClientHash }) =>
        recordSecurityEvent({
          type: "cron.auth_failed",
          severity: "warning",
          outcome: "denied",
          source: "pipeline",
          resource: new URL(request.url).pathname.slice(0, 120),
          clientHash: await securityClientHash(request.headers),
          context: { reason },
        }),
    ),
    CRON_AUTH_EVENT_WAIT_MS,
  );
  return new Response("Unauthorized", { status: 401 });
}

/**
 * Authenticates the pipeline scheduler without exposing a scheduler secret to
 * the browser. The existing Lovable cron secret remains valid; the database
 * backed secret is an additional path used by the native pg_cron scheduler.
 */
export async function authenticatePipelineCronRequest(request: Request): Promise<Response | null> {
  const match = /^Bearer ([^\s,]+)$/.exec(request.headers.get("authorization") ?? "");
  const token = match?.[1];
  if (!token) return refused(request, "missing");

  const currentSecret = process.env["LOVABLE_CRON_SECRET"];
  if (currentSecret && (await sameSecret(token, currentSecret))) return null;

  try {
    const { data, error } = await supabaseAdmin.rpc("verify_pipeline_cron_secret", {
      candidate: token,
    });

    if (error) {
      console.error(`[cron] scheduler_auth_db_error code=${error.code ?? "unknown"}`);
      return new Response("Server configuration error", { status: 500 });
    }

    if (data === true) return null;
    return refused(request, "invalid");
  } catch (error) {
    const code = error instanceof Error ? error.name : "unknown_error";
    console.error(`[cron] scheduler_auth_error code=${code}`);
    return new Response("Server configuration error", { status: 500 });
  }
}
