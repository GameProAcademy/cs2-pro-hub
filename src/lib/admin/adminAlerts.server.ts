/**
 * Missão 3 (Frente 3) — e-mail alerts to the administrators (SERVER ONLY).
 *
 * One alert per occurrence: `admin_alert_claim` inserts the occurrence's dedupe key and returns
 * the configured recipient only for the FIRST claim (and only when alerts are enabled), so a
 * retry or a concurrent call never sends twice. The e-mail carries the same key as idempotency
 * key in the delivery log. Failures never break the user's action; the status is recorded.
 * The content is operational and minimal: no user e-mail, no ids, no SteamIDs.
 */
import { sendTransactionalEmail } from "@/lib/email/email.dispatch.server";

export const ADMIN_APP_ORIGIN = "https://gamepro.network";

export type AdminAlertKind = "team_request" | "team_request_updated" | "security_incident";

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

const COPY: Record<AdminAlertKind, { subject: string; lead: string }> = {
  team_request: {
    subject: "CS2 INSIGHTS · Novo pedido de time aguardando aprovação",
    lead: "Um jogador pediu a criação de um time. O pedido aguarda a decisão de um admin master.",
  },
  team_request_updated: {
    subject: "CS2 INSIGHTS · Pedido de time reenviado com alterações",
    lead: "Um pedido de time foi atualizado e voltou para a fila de aprovação.",
  },
  // Security Program Phase 9: at most one per event type per hour (dedupe key).
  security_incident: {
    subject: "CS2 INSIGHTS · Alerta de segurança",
    lead: "Um evento de segurança crítico foi registrado. Detalhes no log de eventos de segurança.",
  },
};

export function renderAdminAlert(kind: AdminAlertKind, detail: string, path: string) {
  const c = COPY[kind];
  const link = `${ADMIN_APP_ORIGIN}${path}`;
  return {
    subject: c.subject,
    text: `${c.lead}\n\n${detail}\n\nAbrir: ${link}\n\n— CS2 INSIGHTS Command Center`,
    html: `<p>${esc(c.lead)}</p><p><strong>${esc(detail)}</strong></p><p><a href="${esc(link)}">Abrir no Command Center</a></p><p style="color:#888">CS2 INSIGHTS Command Center</p>`,
  };
}

export async function sendAdminAlert(input: {
  kind: AdminAlertKind;
  dedupeKey: string;
  detail: string;
  path: string;
}): Promise<string> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as {
      rpc: (
        fn: string,
        args: Record<string, unknown>,
      ) => PromiseLike<{ data: unknown; error: unknown }>;
    };
    const key = `admin:${input.kind}:${input.dedupeKey}`.slice(0, 200);
    const { data: recipient, error } = await db.rpc("admin_alert_claim", {
      _kind: input.kind,
      _dedupe: key,
    });
    if (error) return "claim_failed";
    if (typeof recipient !== "string" || !recipient) return "skipped";
    const rendered = renderAdminAlert(input.kind, input.detail, input.path);
    const outcome = await sendTransactionalEmail({
      to: recipient,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      idempotencyKey: key,
      kind: "admin_alert",
      locale: "pt-BR",
    });
    const status = outcome.status === "failed" ? `failed:${outcome.reason}` : outcome.status;
    await db.rpc("admin_alert_mark", { _dedupe: key, _status: status });
    return status;
  } catch {
    return "error";
  }
}
