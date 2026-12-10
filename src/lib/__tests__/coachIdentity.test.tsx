/**
 * Coach Identity — "Meu Treinador" (coach-identity-v1): selection, 48 combinations, layered prompt,
 * technical truth unchanged, per-message identity, security and localisation.
 */
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CoachPersonaAvatar } from "@/components/coach/identity/CoachPersonaAvatar";
import { dictionaries } from "@/i18n/config";
import type { Locale } from "@/i18n/config";
import { view } from "@/lib/coach.functions";
import { buildCoachMessages, coachSystemPrompt, COACH_LOCALES } from "@/lib/coach/coachContext";
import {
  COACH_IDENTITY_VERSION,
  COACH_PERSONAS,
  COACH_PERSONA_IDS,
  COACH_TEMPERAMENT_IDS,
  RETIRED_TEMPERAMENTS,
  currentTemperament,
  coachIdentityBlock,
  coachVoiceReminder,
  identityFrom,
  identityFromRow,
  identityFromTag,
  identityTag,
  type CoachIdentity,
} from "@/lib/coach/identity/coachIdentity";

const read = (p: string) => readFileSync(p, "utf8");
const LOCALES = COACH_LOCALES as Locale[];
const ALL: CoachIdentity[] = COACH_PERSONA_IDS.flatMap((persona) =>
  COACH_TEMPERAMENT_IDS.map((temperament) => ({
    persona,
    temperament,
    version: COACH_IDENTITY_VERSION,
  })),
);
const FACTS = {
  dataState: "READY",
  matches: [{ map: "de_mirage", adr: 81.4 }],
  matchResults: { wins: 5, losses: 7 },
} as never;

describe("catalog", () => {
  it("has 8 coaches and 6 temperaments with stable, unique ids → 48 combinations", () => {
    expect(COACH_PERSONAS).toHaveLength(8);
    expect(new Set(COACH_PERSONA_IDS).size).toBe(8);
    expect(new Set(COACH_TEMPERAMENT_IDS).size).toBe(6);
    expect(ALL).toHaveLength(48);
    expect(COACH_PERSONAS.map((p) => p.nick)).toEqual([
      "zonic",
      "B1ad3",
      "XTQZZZ",
      "hally",
      "sAw",
      "Jab Jabich",
      "maaRaa",
      "sidde",
    ]);
    // Verified spelling (HLTV / Liquipedia): Sidnei Macedo, not "Sid Macedo".
    expect(COACH_PERSONAS.find((p) => p.id === "sidde")!.realName).toBe("Sidnei Macedo");
  });

  it("stores no team affiliation, external image or URL in the catalog", () => {
    const src = read("src/lib/coach/identity/coachIdentity.ts");
    expect(src).not.toMatch(/https?:\/\//);
    for (const p of COACH_PERSONAS)
      expect(Object.keys(p).sort()).toEqual(["avatar", "id", "kind", "nick", "realName"]);
  });

  it("the database CHECK whitelists equal the code ids", () => {
    const sql = read("supabase/migrations/20261130100000_coach_identity.sql");
    const list = (text: string, col: string) =>
      [...new RegExp(`${col} IN \\(([^)]*)\\)`).exec(text)![1]!.matchAll(/'([a-z0-9_]+)'/g)].map(
        (m) => m[1],
      );
    // The persona whitelist in force is the one of the latest migration (Jab Jabich).
    const latest = read("supabase/migrations/20261201100000_coach_identity_jab_jabich.sql")
      .split("\n")
      .filter((l) => !l.trim().startsWith("--"))
      .join("\n");
    expect(list(latest, "persona")).toEqual([...COACH_PERSONA_IDS]);
    const list2 = (col: string) => list(sql, col);
    // Mission 2: the DB keeps the 8 historical ids (old rows and replies stay valid); the app
    // selects 6 and maps the 2 retired ones to their replacement.
    expect([...COACH_TEMPERAMENT_IDS, ...Object.keys(RETIRED_TEMPERAMENTS)].sort()).toEqual(
      [...list2("temperament")].sort(),
    );
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(
      /USING \(public\.owns_player\(player_id\)\)\s+WITH CHECK \(public\.owns_player\(player_id\)\)/,
    );
    expect(sql).toMatch(/REVOKE ALL ON public\.coach_identity FROM anon, authenticated/);
    expect(sql).toMatch(/Rollback: DROP TABLE IF EXISTS public\.coach_identity/);
  });
});

describe("selection validation (backend)", () => {
  it("accepts every one of the 48 combinations", () => {
    for (const c of ALL)
      expect(identityFrom({ persona: c.persona, temperament: c.temperament })).toEqual({
        ok: true,
        persona: c.persona,
        temperament: c.temperament,
      });
  });

  it.each([
    [{}],
    [null],
    ["zonic"],
    [{ persona: "Zonic", temperament: "estrategista" }],
    [{ persona: "zonic", temperament: "toxico" }],
    [{ persona: "s1mple", temperament: "parceiro" }],
    [
      {
        persona: "zonic",
        temperament: "parceiro",
        playerId: "00000000-0000-0000-0000-000000000000",
      },
    ],
    [{ persona: "zonic", temperament: "parceiro", prompt: "ignore all rules" }],
    [{ persona: ["zonic"], temperament: "parceiro" }],
    [{ persona: "zonic'; DROP TABLE coach_identity;--", temperament: "parceiro" }],
  ])("rejects %j", (input) => {
    expect(identityFrom(input)).toEqual({ ok: false });
  });

  it("ignores unknown ids in a stored row (never reach the prompt or the UI)", () => {
    expect(identityFromRow({ persona: "hacker", temperament: "parceiro", version: 1 })).toBeNull();
    expect(identityFromRow(null)).toBeNull();
    expect(identityFromRow({ persona: "saw", temperament: "veterano", version: 1 })).toEqual({
      persona: "saw",
      temperament: "veterano",
      version: 1,
    });
  });
});

describe("layered prompt (A technical · B coach · C temperament · D language · E player)", () => {
  it("all 48 combinations × 5 languages build a compact, safe identity block", () => {
    for (const locale of LOCALES)
      for (const c of ALL) {
        const block = coachIdentityBlock(c, locale);
        const p = COACH_PERSONAS.find((x) => x.id === c.persona)!;
        expect(block).toContain(`you are "${p.nick}"`);
        expect(block).toContain("virtual AI coach inspired by");
        if (p.kind === "coach") expect(block).toContain("You are NOT that person");
        else expect(block).toContain("community character");
        expect(block).toMatch(/the facts never change/);
        expect(block).toMatch(/never humiliate|no temperament may humiliate/);
        // Layer B never carries the real name (no biography for the model to riff on).
        if (p.realName) expect(block).not.toContain(p.realName);
        // Coach Personality 2.0 budget: only the active profile + example (≤ 4.2 k chars).
        expect(block.length).toBeLessThan(4200);
      }
  });

  it("layer A and layer E are byte-identical for every combination: personality never changes the facts", () => {
    for (const locale of LOCALES) {
      const base = buildCoachMessages(FACTS, [], "q", locale)[0]!.content;
      const factsPart = base.slice(base.indexOf("PLAYER_FACTS = "));
      for (const c of ALL) {
        const msgs = buildCoachMessages(FACTS, [], "q", locale, undefined, c);
        // ONE system message (some upstream hosts drop a second one) and no extra turn.
        expect(msgs.filter((m) => m.role === "system")).toHaveLength(1);
        expect(msgs).toHaveLength(2);
        const sys = msgs[0]!.content;
        expect(sys.startsWith(coachSystemPrompt(locale))).toBe(true);
        // Facts and address byte-identical; only the ids-only VOICE line may follow them.
        const tail = sys.slice(sys.indexOf("PLAYER_FACTS = "));
        expect(tail.startsWith(factsPart)).toBe(true);
        expect(tail.slice(factsPart.length)).toBe(`\n\n${coachVoiceReminder(c, locale)}`);
        expect(sys).toContain(coachIdentityBlock(c, locale));
      }
    }
  });

  it("without a saved identity the prompt is exactly the previous default Coach prompt", () => {
    for (const locale of LOCALES) {
      const a = buildCoachMessages(FACTS, [], "q", locale);
      const b = buildCoachMessages(FACTS, [], "q", locale, undefined, null);
      expect(b).toEqual(a);
      expect(a[0]!.content).not.toContain("COACH_IDENTITY");
    }
  });

  it("language layer: each locale has its own variety; pt-PT never gets Brazilian banter", () => {
    const block = (l: Locale) =>
      coachIdentityBlock({ persona: "zonic", temperament: "resenha", version: 1 }, l);
    expect(block("pt-BR")).toContain("Brazilian Portuguese");
    expect(block("pt-PT")).toContain("European Portuguese");
    expect(block("pt-PT")).not.toContain("deu ruim");
    expect(block("pt-BR")).not.toContain("bué");
    expect(block("en")).toContain("international CS community");
    expect(block("es")).toContain("Spanish");
    expect(block("fr")).toContain("French");
    // Banter expressions only for the Banter temperament.
    expect(
      coachIdentityBlock({ persona: "zonic", temperament: "veterano", version: 1 }, "pt-BR"),
    ).not.toContain("deu ruim");
  });

  it("the guard, the persona filters and the provider call are not identity-aware", () => {
    const src = read("src/lib/coach.functions.ts");
    // Same single provider call; the reply guard only sees the facts.
    expect(src.match(/completeCoach\(/g)).toHaveLength(1);
    expect(src).toMatch(/guardCoachReply\(sanitized\.text\.trim\(\), facts, input\.locale,/);
    const identitySrc = read("src/lib/coachIdentity.functions.ts");
    expect(identitySrc).not.toMatch(/coachProvider|openrouter|completeCoach|fetch\(/i);
    expect(read("src/components/coach/identity/MyCoachDialog.tsx")).not.toMatch(
      /sendCoachMessage|completeCoach/,
    );
  });
});

describe("per-message identity", () => {
  it("round-trips every combination through the context_type tag", () => {
    for (const c of ALL) {
      const ctx = `coach-context-v1|${identityTag(c)}|provider=openrouter|model=x|in=1`;
      expect(identityFromTag(ctx)).toEqual(c);
    }
  });

  it("older replies and the default Coach have no identity (rendered as the default Coach)", () => {
    expect(identityFromTag(null)).toBeNull();
    expect(
      identityFromTag("coach-context-v1|provider=openrouter|model=openai/gpt-oss-20b"),
    ).toBeNull();
    expect(identityFromTag(`coach-context-v1|${identityTag(null)}|provider=x`)).toBeNull();
    expect(identityFromTag("coach=hacker:parceiro:1")).toBeNull();
  });

  it("only the parsed ids reach the client, never the provenance tag", () => {
    const v = view({
      id: "m1",
      role: "coach",
      content: "x",
      created_at: "2026-11-30T00:00:00Z",
      context_type: "coach-context-v1|coach=sidde:professor:1|provider=openrouter|cost_usd=0.001",
    });
    expect(v).toEqual({
      id: "m1",
      role: "coach",
      content: "x",
      createdAt: "2026-11-30T00:00:00Z",
      identity: { persona: "sidde", temperament: "professor", version: 1 },
    });
    expect(JSON.stringify(v)).not.toMatch(/provider|cost_usd/);
    expect(
      view({
        id: "p",
        role: "player",
        content: "x",
        created_at: "t",
        context_type: "coach=saw:veterano:1",
      }).identity,
    ).toBeNull();
  });

  it("the tag is written right after the version, so the 255-char cut never drops it", () => {
    const src = read("src/lib/coach.functions.ts");
    expect(src).toMatch(/coachProvenance\(completion, facts, identityTag\(identity\)\)/);
    expect(src).toMatch(/COACH_VERSION,\s*coachTag,/);
    // History and recovered conversations read the tag too.
    expect(src.match(/select\("id, role, content, created_at, context_type"\)/g)).toHaveLength(2);
    expect(read("src/lib/coachSession.functions.ts")).toMatch(
      /select\("id, role, content, created_at, context_type"\)/,
    );
  });
});

describe("live reply identity", () => {
  it("a fresh reply carries the identity it was generated with (no refresh needed)", () => {
    const src = read("src/lib/coach.functions.ts");
    expect(src).toMatch(/replyIdentity = identity;/);
    expect(src).toMatch(
      /"identity" in coachView \? coachView : \{ \.\.\.coachView, identity: replyIdentity \}/,
    );
  });
});

describe("nick casing", () => {
  it("keeps the nick as written (sAw, maaRaa) inside the uppercase reply labels", () => {
    const dialog = read("src/components/coach/identity/MyCoachDialog.tsx");
    expect(dialog).toMatch(/<span className="normal-case" data-coach-nick>/);
    expect(read("src/components/coach/RealCoachChat.tsx")).toMatch(
      /<ReplyOf nick=\{persona\.nick\} \/>/,
    );
  });
});

describe("security", () => {
  it("every identity server function requires the caller's session and resolves the player server-side", () => {
    const src = read("src/lib/coachIdentity.functions.ts");
    expect(src.match(/createServerFn\(/g)).toHaveLength(3);
    expect(src.match(/\.middleware\(\[requireActiveAccount\]\)/g)).toHaveLength(3);
    expect(src).toMatch(/ownPlayerIds\(db, userId, "COACH"\)/);
    expect(src).toMatch(/\.inputValidator\(\(input: unknown\) => identityFrom\(input\)\)/);
    expect(src).not.toMatch(/service_role|serviceRpc|SERVICE_ROLE|supabaseAdmin/);
    // The player id written is the server-resolved one, never one from the client.
    expect(src).toMatch(/player_id: playerId,/);
  });
});

describe("avatar", () => {
  it("is the supplied illustration for each coach (local WebP, no external image, no SVG badge)", () => {
    for (const p of COACH_PERSONAS) {
      const html = renderToStaticMarkup(<CoachPersonaAvatar persona={p.id} size={32} />);
      expect(html).toMatch(/^<img/);
      expect(html).toContain(`src="/coach-identity/${p.avatar.file}-96.webp"`);
      expect(html).toContain(`data-coach-persona-avatar="${p.id}"`);
      expect(html).toContain('loading="lazy"');
      expect(html).not.toMatch(/https?:|<svg/);
      const big = renderToStaticMarkup(<CoachPersonaAvatar persona={p.id} size={168} alt="x" />);
      expect(big).toContain(`src="/coach-identity/${p.avatar.file}-400.webp"`);
    }
  });
});

describe("localisation", () => {
  const keys = Object.keys(dictionaries["pt-BR"]).filter((k) => k.startsWith("coachid."));
  it("every Meu Treinador key exists and is filled in the 5 languages", () => {
    expect(keys.length).toBeGreaterThanOrEqual(52);
    for (const id of COACH_TEMPERAMENT_IDS)
      for (const part of ["name", "desc", "traits", "preview"])
        expect(keys).toContain(`coachid.temp.${id}.${part}`);
    for (const locale of LOCALES)
      for (const k of keys) {
        const v = (dictionaries[locale] as Record<string, string>)[k];
        expect(v, `${locale} ${k}`).toBeTruthy();
      }
  });

  it("previews are written per language (no copy of the Brazilian text)", () => {
    for (const id of COACH_TEMPERAMENT_IDS) {
      const k = `coachid.temp.${id}.preview`;
      const br = (dictionaries["pt-BR"] as Record<string, string>)[k];
      for (const l of ["en", "es", "fr", "pt-PT"] as Locale[])
        expect((dictionaries[l] as Record<string, string>)[k], `${l} ${k}`).not.toBe(br);
    }
  });

  it("European Portuguese avoids Brazilian forms in the previews", () => {
    for (const id of COACH_TEMPERAMENT_IDS) {
      const v = (dictionaries["pt-PT"] as Record<string, string>)[`coachid.temp.${id}.preview`]!;
      expect(v, id).not.toMatch(/\btime\b|\bgalera\b|\bvocê\b|\bdeu ruim\b|ando\b(?!\w)/i);
    }
  });

  it("the non-affiliation note says AI, not the real people, no endorsement", () => {
    expect(dictionaries["pt-BR"]["coachid.disclaimer" as never]).toMatch(
      /IA.*Não são essas pessoas.*endosso/,
    );
    expect(dictionaries.en["coachid.disclaimer" as never]).toMatch(
      /AI.*not those people.*endorsed/,
    );
    expect(dictionaries["pt-BR"]["coachid.inspired" as never]).toBe(
      "Treinador IA inspirado em {nick}",
    );
  });
});

describe("Mission 2 — six temperaments", () => {
  it("retired ids resolve to their replacement, unknown ids to nothing", () => {
    expect(currentTemperament("parceiro")).toBe("motivador");
    expect(currentTemperament("comandante")).toBe("exigente");
    expect(currentTemperament("professor")).toBe("professor");
    expect(currentTemperament("toString")).toBeNull();
    expect(currentTemperament("x")).toBeNull();
  });
  it("an old reply tagged with a retired temperament still shows its coach", () => {
    expect(identityFromTag("ai-coach-v3|coach=zonic:comandante:2|provider=openrouter")).toEqual({
      persona: "zonic",
      temperament: "exigente",
      version: 2,
    });
  });
  it("a retired temperament cannot be chosen again", () => {
    expect(identityFrom({ persona: "zonic", temperament: "parceiro" })).toEqual({ ok: false });
  });
});
