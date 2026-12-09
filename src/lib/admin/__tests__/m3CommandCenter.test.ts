import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { pendingActions } from "@/components/admin/CommandCenterTeams";
import { renderAdminAlert } from "@/lib/admin/adminAlerts.server";

const read = (p: string) => readFileSync(p, "utf8");
const MIG = read("supabase/migrations/20261209100000_admin_alerts.sql");
const label = (k: string, n: number) => `${k}:${n}`;

describe("Missão 3 · F3 — pending actions banner", () => {
  it("only items that are actually waiting, each with the screen that resolves it", () => {
    expect(pendingActions({ pendingRequests: 0, problemReports24h: 0 }, label)).toEqual([]);
    expect(pendingActions(null, label)).toEqual([]);
    expect(pendingActions({ pendingRequests: 2, problemReports24h: 0 }, label)).toEqual([
      { id: "team-requests", count: 2, label: "m3.cc.pending.teamRequests:2", to: "/admin/teams" },
    ]);
    expect(pendingActions({ pendingRequests: 0, problemReports24h: 3 }, label)[0]!.to).toBe(
      "/admin/support",
    );
  });
  it("the banner renders nothing when there is nothing pending", () => {
    expect(read("src/components/admin/CommandCenterTeams.tsx")).toContain(
      "if (!items.length) return null;",
    );
    expect(read("src/routes/_authenticated/admin/index.tsx")).toContain("<PendingActionsBanner />");
  });
});

describe("Missão 3 · F3 — administrator e-mail alerts", () => {
  it("recipient seeded with ia@gamepro.academy and configurable by an admin master (audited)", () => {
    expect(MIG).toContain("VALUES (true, 'ia@gamepro.academy', true)");
    expect(MIG).toContain(
      "IF NOT public.is_admin_master(auth.uid()) THEN RAISE EXCEPTION 'ADMIN_FORBIDDEN'",
    );
    expect(MIG).toContain("'admin_alert_settings_updated'");
  });
  it("deduplicated: one claim per occurrence key, nothing when disabled", () => {
    expect(MIG).toContain("dedupe_key text NOT NULL UNIQUE");
    expect(MIG).toContain("ON CONFLICT (dedupe_key) DO NOTHING RETURNING id INTO _id");
    expect(MIG).toContain("IF NOT FOUND OR NOT _s.enabled THEN RETURN NULL; END IF;");
    const srv = read("src/lib/admin/adminAlerts.server.ts");
    expect(srv).toContain("idempotencyKey: key");
    expect(srv).toContain('db.rpc("admin_alert_claim"');
  });
  it("sent when a team request arrives or is resubmitted", () => {
    const core = read("src/lib/team/teamCore.functions.ts");
    expect(core).toContain('kind: "team_request",');
    expect(core).toContain('kind: "team_request_updated",');
  });
  it("content is minimal and escaped (no e-mail, ids or SteamIDs)", () => {
    const r = renderAdminAlert("team_request", "<Zabumba> [ZBM]", "/admin/teams");
    expect(r.html).toContain("&lt;Zabumba&gt;");
    expect(r.text).toContain("https://gamepro.network/admin/teams");
    expect(r.text).not.toMatch(/@|7656119/);
  });
});
