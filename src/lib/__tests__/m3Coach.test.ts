import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { dictionaries } from "@/i18n/config";

const read = (p: string) => readFileSync(p, "utf8");
const CHAT = read("src/components/coach/RealCoachChat.tsx");
const KIT = read("src/components/coach/ChatKit.tsx");
const CARD = read("src/components/coach/identity/CoachDetailCard.tsx");
const ASSIST = read("src/components/team/TeamAssistant.tsx");
const FNS = read("src/lib/team/coach/teamCoach.functions.ts");
const MIG = read("supabase/migrations/20261209080000_team_assistant.sql");
const LOCALES = ["pt-BR", "pt-PT", "en", "es", "fr"] as const;
const tr = (loc: (typeof LOCALES)[number], k: string) =>
  (dictionaries[loc] as Record<string, string>)[k];

describe("Missão 3 · 1.1 — the Coach opens on the latest conversation at the last reply", () => {
  it("default selection is the latest conversation (undefined), an explicit pick is kept", () => {
    expect(CHAT).toMatch(/useState<string \| null \| undefined>\(initialConversationId\)/);
    expect(CHAT).toMatch(/const openId = selected === undefined \? latestId : selected;/);
  });
  it("scrolls once per opened conversation, after its messages load, to the last coach reply", () => {
    expect(CHAT).toMatch(/openedRef\.current === openId/);
    expect(CHAT).toMatch(/find\(\(m\) => m\.role === "coach"\)/);
    expect(CHAT).toMatch(/Array\.isArray\(openMessages\)/);
  });
  it("no timers, only the thread scrolls, pinned while content settles, stops on interaction", () => {
    const effect = CHAT.slice(
      CHAT.indexOf("const openedRef"),
      CHAT.indexOf("if (state.isPending)"),
    );
    expect(effect).not.toMatch(/setTimeout|setInterval|requestAnimationFrame|scrollIntoView/);
    expect(effect).toContain("return openAtMessage(root,");
    const kit = read("src/components/coach/openAtMessage.ts");
    expect(kit).toContain("new ResizeObserver(");
    expect(kit).toContain('"wheel", "touchstart", "pointerdown", "keydown"');
    expect(kit).toContain("root.scrollTo(");
    expect(kit).not.toMatch(/setTimeout|setInterval|scrollIntoView/);
    expect(ASSIST).toContain("return openAtMessage(root,");
  });
});

describe("Missão 3 · 1.2 — the detail card opens only from the reply avatar", () => {
  it("card shows portrait, name, temperament + description and personality", () => {
    expect(CARD).toMatch(/CoachPersonaAvatar/);
    expect(CARD).toMatch(/data-coach-detail-name/);
    expect(CARD).toMatch(/coachid\.temp\.\$\{identity\.temperament\}\.desc/);
    expect(CARD).toMatch(/coachid\.temp\.\$\{identity\.temperament\}\.traits/);
  });
  it("only the two reply avatars are triggers", () => {
    expect((CHAT.match(/<CoachDetailCard /g) ?? []).length).toBe(2);
    expect(read("src/components/coach/identity/MyCoachDialog.tsx")).not.toMatch(/CoachDetailCard/);
    expect(read("src/components/coach/CoachControls.tsx")).not.toMatch(/CoachDetailCard/);
  });
});

describe("Missão 3 · 1.4 — Assistente Técnico", () => {
  it("named in the five locales", () => {
    const want = {
      "pt-BR": "Assistente Técnico",
      "pt-PT": "Assistente Técnico",
      en: "Team Assistant",
      es: "Asistente Técnico",
      fr: "Assistant d'équipe",
    };
    for (const loc of LOCALES) {
      expect(tr(loc, "team.coach.title")).toBe(want[loc]);
      expect(tr(loc, "team.nav.coach")).toBe(want[loc]);
      for (const k of ["team.coach.scope", "team.err.TEAM_COACH_UNAVAILABLE"])
        expect(tr(loc, k)).not.toMatch(/Team Coach/);
      expect(tr(loc, "team.err.TEAM_ASSISTANT_BUSY")).toBeTruthy();
      expect(tr(loc, "m3.assistant.thinking")).toBeTruthy();
    }
    expect(tr("pt-BR", "m3.assistant.thinking")).toBe("Pensando...");
  });
  it("reuses the Coach chat kit (no divergent copy) and has no temperaments", () => {
    for (const part of ["ChatComposer", "ChatPending", "ChatReplyCard", "ChatUserMessage"]) {
      expect(ASSIST).toContain(part);
      expect(CHAT).toContain(part);
    }
    expect(KIT).toContain("data-coach-thinking");
    expect(ASSIST).not.toMatch(/temperament|persona|CoachIdentity/i);
    expect(FNS).not.toMatch(/temperament|coachPersona/);
  });
  it("client guard: ref lock, request id kept on timeout/busy, client timeout", () => {
    expect(ASSIST).toMatch(/if \(question\.length < 3 \|\| sending\.current\) return;/);
    expect(ASSIST).toMatch(/withClientTimeout\(/);
    expect(ASSIST).toMatch(/prior && prior\.question === question \? prior\.id/);
    expect(KIT).toMatch(/if \(ready && !e\.repeat\) onSend\(\);/);
  });
  it("server owns history, lock and idempotency (never trusts client history)", () => {
    expect(FNS).toMatch(/requestId: z\.string\(\)\.uuid\(\)/);
    const ask = FNS.slice(FNS.indexOf("export const askTeamAssistant"));
    expect(ask).not.toMatch(/history: z\./);
    expect(ask).toContain("team_assistant_begin");
    expect(ask).toContain('error: "TEAM_ASSISTANT_BUSY"');
    expect(ask).toContain('AI_FALLBACK_PROVIDER: "none"');
    expect(FNS).toMatch(/\.eq\("user_id", context\.userId\)/);
  });
  it("migration: service-only table, advisory lock, replay, stale release, purge on leave", () => {
    expect(MIG).toContain(
      "REVOKE ALL ON public.team_assistant_messages FROM PUBLIC, anon, authenticated",
    );
    expect(MIG).toContain("pg_advisory_xact_lock(hashtext('team-assistant:'");
    expect(MIG).toContain("'state', 'replay'");
    expect(MIG).toContain("interval '3 minutes'");
    expect(MIG).toContain("AFTER UPDATE OF left_at ON public.team_members");
    expect(MIG).toMatch(/SECURITY DEFINER SET search_path = ''/);
  });
});
