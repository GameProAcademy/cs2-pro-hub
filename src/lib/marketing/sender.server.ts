/**
 * Missão 3 (F4) — Sender (sender.net) adapter, API v2 (SERVER ONLY). Endpoints used, as
 * documented at api.sender.net (checked 2026-12-09):
 *   POST   /v2/subscribers                     create/update a subscriber (+ groups)
 *   PATCH  /v2/subscribers/{email}             subscriber_status ACTIVE / UNSUBSCRIBED
 *   DELETE /v2/subscribers/groups/{groupId}    remove from a group
 *   DELETE /v2/subscribers                     delete (erasure)
 *   GET    /v2/groups, POST /v2/groups         list / create groups
 * The token (SENDER_API_TOKEN) is read from the server environment per call, never logged or
 * returned. trigger_automation is always false: syncing a contact never sends an e-mail.
 */
import { stagingSenderAllowed } from "@/lib/security/stagingOutbound";
import {
  MARKETING_GROUP_TITLES,
  MARKETING_LOCALES,
  notConfiguredProvider,
  type MarketingLocale,
  type MarketingProvider,
  type SyncOutcome,
} from "@/lib/marketing/provider";

const BASE = "https://api.sender.net/v2";

type Fetch = typeof fetch;

export function createSenderProvider(
  token: string | undefined,
  f: Fetch = fetch,
): MarketingProvider {
  if (!token || !token.trim()) return notConfiguredProvider;
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await f(`${BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token.trim()}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: body === undefined ? null : JSON.stringify(body),
    });
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    return { status: res.status, json };
  };
  const outcome = (status: number, what: string): SyncOutcome =>
    status >= 200 && status < 300
      ? { ok: true }
      : { ok: false, retryable: status === 429 || status >= 500, error: `${what}_HTTP_${status}` };

  let cache: Partial<Record<MarketingLocale, string>> | null = null;
  let lastGroupsStatus = 0;
  const groups = async () => {
    if (cache) return cache;
    let r: { status: number; json: unknown };
    try {
      r = await call("GET", "/groups?limit=100");
    } catch {
      lastGroupsStatus = 0; // network failure
      return null;
    }
    lastGroupsStatus = r.status;
    if (r.status !== 200) return null;
    const rows = ((r.json as { data?: Array<{ id: string; title: string }> })?.data ??
      []) as Array<{
      id: string;
      title: string;
    }>;
    const out: Partial<Record<MarketingLocale, string>> = {};
    for (const l of MARKETING_LOCALES) {
      const g = rows.find((x) => x.title === MARKETING_GROUP_TITLES[l]);
      if (g) out[l] = g.id;
    }
    cache = out;
    return out;
  };

  return {
    name: "sender",
    state: "ok",
    groups,
    async health() {
      const g = await groups();
      if (g) return "ok";
      return lastGroupsStatus === 401 || lastGroupsStatus === 403 ? "invalid_token" : "unreachable";
    },
    async ensureGroups() {
      const listed = await groups();
      // Without a reliable list of the existing groups, creating could duplicate them.
      if (!listed) return null;
      const have = { ...listed };
      for (const l of MARKETING_LOCALES) {
        if (have[l]) continue;
        const r = await call("POST", "/groups", { title: MARKETING_GROUP_TITLES[l] });
        const id = (r.json as { data?: { id?: string } })?.data?.id;
        if (r.status >= 200 && r.status < 300 && id) have[l] = id;
      }
      cache = have;
      return have;
    },
    async subscribe(contact) {
      const g = await groups();
      const groupId = g?.[contact.locale];
      if (!groupId) return { ok: false, retryable: true, error: "GROUP_MISSING" };
      const r = await call("POST", "/subscribers", {
        email: contact.email,
        ...(contact.firstName ? { firstname: contact.firstName } : {}),
        groups: [groupId],
        trigger_automation: false,
      });
      if (!(r.status >= 200 && r.status < 300)) return outcome(r.status, "SUBSCRIBE");
      const st = await call("PATCH", `/subscribers/${encodeURIComponent(contact.email)}`, {
        subscriber_status: "ACTIVE",
        trigger_automation: false,
      });
      if (!(st.status >= 200 && st.status < 300)) return outcome(st.status, "STATUS");
      // only the language group: leave the other language groups
      for (const l of MARKETING_LOCALES) {
        const other = g?.[l];
        if (!other || other === groupId) continue;
        await call("DELETE", `/subscribers/groups/${other}`, {
          subscribers: [contact.email],
          trigger_automation: false,
        });
      }
      return { ok: true };
    },
    async unsubscribe(email) {
      const r = await call("PATCH", `/subscribers/${encodeURIComponent(email)}`, {
        subscriber_status: "UNSUBSCRIBED",
        trigger_automation: false,
      });
      return r.status === 404 ? { ok: true } : outcome(r.status, "UNSUBSCRIBE");
    },
    async erase(email) {
      const r = await call("DELETE", "/subscribers", { subscribers: [email] });
      return r.status === 404 ? { ok: true } : outcome(r.status, "ERASE");
    },
  };
}

export function getMarketingProvider(): MarketingProvider {
  // W6: Sender is off in a staging runtime unless explicitly enabled (STAGING_SENDER_ENABLED=1).
  if (!stagingSenderAllowed(process.env)) return createSenderProvider(undefined);
  return createSenderProvider(process.env["SENDER_API_TOKEN"]);
}
