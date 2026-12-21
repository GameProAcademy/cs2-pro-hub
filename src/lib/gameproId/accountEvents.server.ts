/**
 * GamePro ID account events. When someone signs up, or chooses in "Minhas plataformas" to
 * deactivate, reactivate or delete their CS2 INSIGHTS account, id.gamepro.gg POSTs a signed
 * `event_token` here. Nothing is e-mailed.
 *
 * Fail-closed: RS256 JWT signed by a key in the GamePro ID JWKS, header typ `gamepro-event+jwt`,
 * issued by https://id.gamepro.gg for this client, recent (exp/iat), with `sub` and a known
 * `event.type`. The person is found by issuer + subject, never by e-mail
 * (public.gamepro_account_event).
 */
import { GAMEPRO_ID_CLIENT_ID, GAMEPRO_ID_ISSUER } from "./config";
import { verifyGameproJwt } from "./backchannel.server";

export const EVENT_TYPES = [
  "account.provision",
  "account.update",
  "account.deactivate",
  "account.reactivate",
  "account.delete",
  // Snapshot of the person's current access rights here (GamePro Core plans), newest `version` wins.
  "entitlements.update",
  // Global commercial mode (GamePro Core "Pagamento Global"): no person; sub is the Core itself.
  "commercial.mode",
] as const;

/** `sub` of platform-wide events sent by the GamePro Core (no person involved). */
export const CORE_SUBJECT = "gamepro-core";
export type AccountEventType = (typeof EVENT_TYPES)[number];
export type AccountEvent = { sub: string; type: AccountEventType; data: Record<string, unknown> };

const MAX_AGE_SECONDS = 600;
const CLOCK_SKEW_SECONDS = 60;

/** Pure claim checks (exported for tests). Empty = valid. */
export function eventClaimProblems(claims: Record<string, unknown>, now: number): string[] {
  const problems: string[] = [];
  if (claims["iss"] !== GAMEPRO_ID_ISSUER) problems.push("ISSUER");
  const aud = claims["aud"];
  if (!(aud === GAMEPRO_ID_CLIENT_ID || (Array.isArray(aud) && aud.includes(GAMEPRO_ID_CLIENT_ID))))
    problems.push("AUDIENCE");
  const iat = claims["iat"];
  if (typeof iat !== "number" || iat > now + CLOCK_SKEW_SECONDS || now - iat > MAX_AGE_SECONDS)
    problems.push("IAT");
  const exp = claims["exp"];
  if (typeof exp !== "number" || exp < now - CLOCK_SKEW_SECONDS) problems.push("EXP");
  if (typeof claims["sub"] !== "string" || !claims["sub"]) problems.push("SUB");
  const ev = claims["event"] as { type?: unknown; data?: unknown } | undefined;
  if (!ev || typeof ev !== "object" || !EVENT_TYPES.includes(ev.type as AccountEventType))
    problems.push("EVENT");
  else if (ev.data !== undefined && (typeof ev.data !== "object" || Array.isArray(ev.data)))
    problems.push("DATA");
  // A platform-wide event must come with the Core subject, and a person event never with it.
  if (
    ev &&
    typeof ev === "object" &&
    (ev.type === "commercial.mode") !== (claims["sub"] === CORE_SUBJECT)
  )
    problems.push("SUBJECT_KIND");
  return problems;
}

export async function verifyEventToken(
  token: string,
  opts: { nowSeconds?: number; fetchImpl?: typeof fetch } = {},
): Promise<AccountEvent> {
  const claims = await verifyGameproJwt(token, ["gamepro-event+jwt"], opts.fetchImpl);
  const problems = eventClaimProblems(claims, opts.nowSeconds ?? Math.floor(Date.now() / 1000));
  if (problems.length) throw new Error(`CLAIMS:${problems.join(",")}`);
  const ev = claims["event"] as { type: AccountEventType; data?: Record<string, unknown> };
  return { sub: claims["sub"] as string, type: ev.type, data: ev.data ?? {} };
}

export async function handleAccountEvent(
  request: Request,
  deps: {
    verify?: typeof verifyEventToken;
    apply?: (ev: AccountEvent) => Promise<{ result: string } | null>;
  } = {},
): Promise<Response> {
  const headers = { "cache-control": "no-store" };
  if (!(request.headers.get("content-type") ?? "").includes("application/x-www-form-urlencoded"))
    return Response.json({ error: "invalid_request" }, { status: 400, headers });
  const token = new URLSearchParams(await request.text()).get("event_token") ?? "";
  if (!token || token.length > 16384)
    return Response.json({ error: "invalid_request" }, { status: 400, headers });
  let ev: AccountEvent;
  try {
    ev = await (deps.verify ?? verifyEventToken)(token);
  } catch {
    return Response.json({ error: "invalid_token" }, { status: 401, headers });
  }
  const apply =
    deps.apply ??
    (async (e: AccountEvent) => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data, error } =
        e.type === "commercial.mode"
          ? await supabaseAdmin.rpc(
              "gamepro_commercial_mode_event" as never,
              { _data: e.data } as never,
            )
          : e.type === "entitlements.update"
            ? await supabaseAdmin.rpc(
                "gamepro_entitlements_event" as never,
                { _subject: e.sub, _data: e.data } as never,
              )
            : await supabaseAdmin.rpc(
                "gamepro_account_event" as never,
                { _type: e.type, _subject: e.sub, _data: e.data } as never,
              );
      if (error) return null;
      return data as unknown as { result: string };
    });
  const out = await apply(ev);
  if (!out) return Response.json({ error: "temporarily_unavailable" }, { status: 503, headers });
  return Response.json({ result: out.result }, { status: 200, headers });
}
