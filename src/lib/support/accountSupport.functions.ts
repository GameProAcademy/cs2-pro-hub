/**
 * Public support form (/account-support), linked from the "account deactivated by the GamePro
 * team" e-mail (2026-12-10): the person cannot sign in, so the in-app support page is out of
 * reach. Name + e-mail + message go to support@gamepro.academy.
 *
 * Abuse controls: strict lengths, a hidden honeypot field, limits per network address (salted
 * hash, never the address itself), per e-mail and global (SQL `public_support_message_record`).
 * Nothing is ever sent to the address typed in the form, so it cannot be used to e-mail anyone.
 */
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

export const SUPPORT_INBOX = "support@gamepro.academy";

export const accountSupportInput = z
  .object({
    name: z.string().trim().min(1).max(80),
    email: z.string().trim().email().max(254),
    message: z.string().trim().min(10).max(4000),
    locale: z.string().max(10).optional(),
    /** Honeypot: hidden from people; bots fill it. */
    website: z.string().max(200).optional(),
    /** Security Program Phase 3: Cloudflare Turnstile token (single-use, never stored/logged). */
    captchaToken: z.string().max(2048).optional(),
  })
  .strict();

export type AccountSupportResult =
  { ok: true } | { ok: false; reason: "rate_limited" | "failed" | "captcha" };

function escape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Subject-safe single line: no control characters, at most 60 characters. */
export function oneLine(value: string): string {
  return value
    .split("")
    .map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? " " : c))
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

export function renderSupportEmail(input: {
  id: string;
  name: string;
  email: string;
  message: string;
  locale: string | null;
}) {
  const subject = `[Suporte · conta desativada] ${oneLine(input.name)}`;
  const text = [
    "Mensagem do formulário público de suporte (conta desativada).",
    `Nome: ${input.name}`,
    `E-mail informado: ${input.email}`,
    `Idioma: ${input.locale ?? "—"}`,
    `Protocolo: ${input.id}`,
    "",
    input.message,
    "",
    "Atenção: o e-mail acima foi digitado pela pessoa e não é verificado. Responda por um canal seu.",
  ].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5">
<p><strong>Mensagem do formulário público de suporte (conta desativada)</strong></p>
<p>Nome: ${escape(input.name)}<br>E-mail informado: ${escape(input.email)}<br>Idioma: ${escape(input.locale ?? "—")}<br>Protocolo: ${escape(input.id)}</p>
<pre style="white-space:pre-wrap;font-family:inherit;border-left:3px solid #ccc;padding-left:12px">${escape(input.message)}</pre>
<p style="color:#666">Atenção: o e-mail acima foi digitado pela pessoa e não é verificado. Responda por um canal seu.</p>
</div>`;
  return { subject, text, html };
}

export const sendAccountSupportMessage = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => accountSupportInput.parse(input))
  .handler(async ({ data }): Promise<AccountSupportResult> => {
    // A filled honeypot gets the same answer as a real message and nothing is stored or sent.
    if (data.website) return { ok: true };
    const { trustedClientIp } = await import("@/lib/account/clientIp.server");
    const ip = trustedClientIp(getRequest()?.headers)?.toLowerCase() ?? null;
    // Phase 3 — Turnstile, verified here (server-side). Fail policy for THIS form (documented):
    // missing / invalid / replayed / wrong host or action → refused; Cloudflare unreachable or
    // timed out → accepted, because the per-client (3/h), per-e-mail (5/day) and global (60/h)
    // database limits below still apply and a person locked out of their account must not lose
    // the only way to reach support.
    const { verifyTurnstileToken } = await import("@/lib/security/turnstile.server");
    const captcha = await verifyTurnstileToken({
      token: data.captchaToken,
      action: "account_support",
      remoteIp: ip,
    });
    if (!captcha.ok && captcha.reason !== "unavailable") return { ok: false, reason: "captcha" };
    const clientHash = ip
      ? Array.from(
          new Uint8Array(
            await crypto.subtle.digest(
              "SHA-256",
              new TextEncoder().encode(`cs2pro-ban:support-form:${ip}`),
            ),
          ),
        )
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("")
      : null;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabaseAdmin as any;
    const { data: id, error } = await db.rpc("public_support_message_record", {
      _name: data.name,
      _email: data.email,
      _message: data.message,
      _locale: data.locale ?? null,
      _client_hash: clientHash,
    });
    if (error)
      return {
        ok: false,
        reason: error.message?.includes("SUPPORT_RATE_LIMITED") ? "rate_limited" : "failed",
      };
    const mail = renderSupportEmail({
      id,
      name: data.name,
      email: data.email,
      message: data.message,
      locale: data.locale ?? null,
    });
    const { sendTransactionalEmail } = await import("@/lib/email/email.dispatch.server");
    const out = await sendTransactionalEmail({
      to: SUPPORT_INBOX,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      idempotencyKey: `account_support:${id}`,
      kind: "support_report",
      locale: "pt-BR",
    }).catch(() => ({ status: "failed" as const }));
    await db.from("public_support_messages").update({ email_status: out.status }).eq("id", id);
    return out.status === "failed" ? { ok: false, reason: "failed" } : { ok: true };
  });
