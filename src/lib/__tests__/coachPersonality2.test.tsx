/**
 * Coach Personality 2.0: eight distinct temperament profiles (same fake scenario, different
 * communication), Jab Jabich in place of sycrone, the supplied illustrations, the identity popover,
 * the "are you the real coach?" answer and factual integrity.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { dictionaries, type Locale } from "@/i18n/config";
import {
  buildCoachFacts,
  buildCoachMessages,
  coachSystemPrompt,
  COACH_LOCALES,
} from "@/lib/coach/coachContext";
import { aggregate, type OverviewMatch } from "@/lib/playerOverview";
import { guardCoachReply } from "@/lib/coach/coachReplyGuard";
import {
  COACH_PERSONAS,
  COACH_PERSONA_IDS,
  COACH_TEMPERAMENT_IDS,
  IDENTITY_ANSWER,
  RETIRED_PERSONA_IDS,
  TEMPERAMENT_EXAMPLE_FACTS,
  TEMPERAMENT_PROFILES,
  coachIdentityBlock,
  coachVoiceReminder,
  ensureIdentityAnswer,
  identityFrom,
  identityFromTag,
  isIdentityQuestion,
  type CoachTemperamentId,
} from "@/lib/coach/identity/coachIdentity";
import { JAB_STYLE, TEMPERAMENT_EXAMPLES } from "@/lib/coach/identity/temperamentExamples";

const read = (p: string) => readFileSync(p, "utf8");
const LOCALES = COACH_LOCALES as Locale[];
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const HEADINGS: Record<Locale, [string, string, string]> = {
  "pt-BR": ["Dados", "Interpretação", "Recomendação"],
  "pt-PT": ["Dados", "Interpretação", "Recomendação"],
  en: ["Data", "Interpretation", "Recommendation"],
  es: ["Datos", "Interpretación", "Recomendación"],
  fr: ["Données", "Interprétation", "Recommandation"],
};
const exL = (l: Locale, t: CoachTemperamentId) => TEMPERAMENT_EXAMPLES[l][t];
const ex = (t: CoachTemperamentId) => exL("en", t);
/** Lines under a section heading (own line), up to the next heading; "" when absent. */
const sectionL = (l: Locale, t: CoachTemperamentId, i: 0 | 1 | 2) => {
  const lines = exL(l, t).split("\n");
  const start = lines.indexOf(`**${HEADINGS[l][i]}**`);
  if (start < 0) return "";
  const out: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\*\*.+\*\*$/.test(line)) break;
    out.push(line);
  }
  // The recommendation's last line is the closing line, not part of the section.
  if (i === 2) out.pop();
  return out.join("\n");
};
const NAMES = { Data: 0, Interpretation: 1, Recommendation: 2 } as const;
const section = (t: CoachTemperamentId, name: keyof typeof NAMES) => sectionL("en", t, NAMES[name]);

describe("eight temperament profiles", () => {
  it("each has behaviour, prohibitions, a length target and, in EVERY language, a native style example with the 3 section names on their own lines", () => {
    for (const t of COACH_TEMPERAMENT_IDS) {
      const p = TEMPERAMENT_PROFILES[t];
      expect(p.behaviour.length, t).toBeGreaterThan(120);
      expect(p.never.length, t).toBeGreaterThan(20);
      expect(p.words[0]).toBeLessThan(p.words[1]);
      for (const l of LOCALES)
        for (const i of [0, 1, 2] as const)
          expect(sectionL(l, t, i), `${l} ${t} ${i}`).not.toBe("");
    }
  });

  it("the English behaviour profiles quote no phrase the model could paste into another language", () => {
    for (const t of COACH_TEMPERAMENT_IDS) {
      const p = TEMPERAMENT_PROFILES[t];
      // A quoted English phrase ("Listen. Here's the plan.") was pasted into pt-BR replies.
      expect(`${p.behaviour} ${p.never}`, t).not.toMatch(/\('[^']+'\)|"[^"]+"/);
    }
  });

  it("examples are written in their own language (no English phrase leaking into the others)", () => {
    const english = /\b(?:the|you|your|with|before|after|next match|here's|listen)\b/i;
    for (const l of ["pt-BR", "pt-PT", "es", "fr"] as Locale[])
      for (const t of COACH_TEMPERAMENT_IDS) expect(exL(l, t), `${l} ${t}`).not.toMatch(english);
    for (const t of COACH_TEMPERAMENT_IDS)
      expect(exL("pt-PT", t), t).not.toMatch(
        /\bvocê\b|\btime\b|\btá\b|\bbora\b|\ba gente\b|\bpra\b/i,
      );
  });

  it("all examples use the SAME fake scenario: no number outside it in Data / Interpretation", () => {
    const allowed = new Set(TEMPERAMENT_EXAMPLE_FACTS.match(/\d+/g));
    for (const t of COACH_TEMPERAMENT_IDS)
      for (const s of ["Data", "Interpretation"] as const)
        for (const n of section(t, s)
          .replace(/\d+v\d+/g, "")
          .match(/\d+/g) ?? [])
          if (!/^\(?[123]\)?$/.test(n) || s === "Data")
            expect(allowed.has(n), `${t} ${s} ${n}`).toBe(true);
  });

  it("Veteran is clearly the shortest and Teacher the longest", () => {
    for (const l of LOCALES) {
      const len = Object.fromEntries(COACH_TEMPERAMENT_IDS.map((t) => [t, words(exL(l, t))]));
      for (const t of COACH_TEMPERAMENT_IDS) {
        if (t !== "veterano") expect(len["veterano"]!, `${l} ${t}`).toBeLessThan(len[t]! * 0.6);
        if (t !== "professor") expect(len["professor"]!, `${l} ${t}`).toBeGreaterThan(len[t]!);
      }
    }
    expect(TEMPERAMENT_PROFILES.veterano.words[1]).toBeLessThan(
      TEMPERAMENT_PROFILES.professor.words[0],
    );
  });

  it("each example shows its own signature behaviour", () => {
    // Strategist: tactical cause → effect and a conclusion, no exclamation.
    expect(ex("estrategista")).toMatch(/Conclusion:/);
    expect(ex("estrategista")).not.toContain("!");
    // Demanding: a standard, a target and a demand to execute.
    expect(ex("exigente")).toMatch(/No excuses/);
    expect(ex("exigente")).toMatch(/standard/i);
    expect(ex("exigente")).toMatch(/Execute\.$/);
    // Banter: a joke about the game situation in the opening, humour inside the analysis.
    expect(ex("resenha")).toMatch(/free entry ticket/);
    expect(ex("resenha")).toMatch(/amnesia/);
    expect(TEMPERAMENT_PROFILES.resenha.never).toMatch(/jokes about the person/);
    // Teammate: built together.
    expect(ex("parceiro")).toMatch(/together/);
    expect(ex("parceiro")).toMatch(/\bOur plan\b|\bwe aim\b/);
    // Veteran: no opening line, short declaratives, no exclamation.
    for (const l of LOCALES)
      expect(exL(l, "veterano").startsWith(`**${HEADINGS[l][0]}**`)).toBe(true);
    expect(ex("veterano")).not.toContain("!");
    for (const s of section("veterano", "Interpretation").split(/(?<=\.)\s+/))
      expect(words(s)).toBeLessThanOrEqual(10);
    // Motivator: recognises a measured strength and sets a measurable goal.
    expect(ex("motivador")).toMatch(/Goal for the next match: at most 2/);
    // Teacher: numbered concept → data → why, steps, a check question.
    expect(ex("professor")).toMatch(/1\. Concept:[\s\S]*2\.[\s\S]*3\. Why:/);
    expect(ex("professor")).toMatch(/Step 1:[\s\S]*Step 2:[\s\S]*Step 3:/);
    for (const l of LOCALES) expect(exL(l, "professor").trim().endsWith("?"), l).toBe(true);
    // Commander: ordered priorities and an order to execute.
    for (const l of LOCALES)
      expect(sectionL(l, "comandante", 2), l).toMatch(/^1\. [\s\S]*\n2\. [\s\S]*\n3\. /);
    expect(ex("comandante")).toMatch(/Execute in that order\.$/);
  });

  it("the eight examples are structurally different, not synonyms of one reply", () => {
    for (const l of LOCALES) {
      const set = (t: CoachTemperamentId) =>
        new Set(
          exL(l, t)
            .replace(/\*\*[^*]+\*\*/g, "")
            .replace(/ADR 72 · KAST 61% · 18\/20 · 4 opening deaths · 2 [^\n]+/, "")
            .toLowerCase()
            .match(/[\p{L}']+/gu),
        );
      for (const a of COACH_TEMPERAMENT_IDS)
        for (const b of COACH_TEMPERAMENT_IDS) {
          if (a >= b) continue;
          const A = set(a);
          const B = set(b);
          const inter = [...A].filter((w) => B.has(w)).length;
          const jaccard = inter / (A.size + B.size - inter);
          expect(jaccard, `${l} ${a} vs ${b}`).toBeLessThan(0.5);
        }
    }
  });
});

describe("prompt: only the active profile, hierarchy first, facts untouched", () => {
  it("includes only the active temperament's example and the rule hierarchy", () => {
    for (const t of COACH_TEMPERAMENT_IDS) {
      const block = coachIdentityBlock({ persona: "saw", temperament: t, version: 2 }, "pt-BR");
      expect(block).toContain(TEMPERAMENT_EXAMPLES["pt-BR"][t]);
      for (const o of COACH_TEMPERAMENT_IDS)
        if (o !== t) expect(block).not.toContain(TEMPERAMENT_EXAMPLES["pt-BR"][o]);
      // Only the player's language: no other language's example.
      expect(block).not.toContain(TEMPERAMENT_EXAMPLES.en[t]);
      expect(block).toMatch(/\(1\) factual truth and data integrity, \(2\) safety and rules 1–34/);
      expect(block).toMatch(/never quote these numbers and never copy its sentences/);
      const voice = coachVoiceReminder({ persona: "saw", temperament: t, version: 2 }, "pt-BR");
      expect(voice).toMatch(/Never copy a sentence of the example and never write a placeholder/);
      // No line of the example is quoted in the closing line (it was copied literally, with "N").
      for (const line of TEMPERAMENT_EXAMPLES["pt-BR"][t].split("\n"))
        if (line.length > 12 && !line.startsWith("**"))
          expect(voice).not.toContain(line.replace(/\d+/g, "N"));
      expect(voice).not.toMatch(/"[^"]{4,}"/);
      expect(block).toMatch(/joke about NOT MEASURED data/);
    }
  });

  it("layer A (rules 1–34, NOT MEASURED handling) is unchanged and PLAYER_FACTS is byte-identical", () => {
    const facts = { dataState: "READY", matches: [{ adr: 81.4 }], proScore: null } as never;
    for (const locale of LOCALES) {
      const base = buildCoachMessages(facts, [], "q", locale)[0]!.content;
      expect(base).toContain("A null value means NOT MEASURED, never zero");
      const pf = base.slice(base.indexOf("PLAYER_FACTS = "));
      for (const t of COACH_TEMPERAMENT_IDS)
        for (const persona of COACH_PERSONA_IDS) {
          const sys = buildCoachMessages(facts, [], "q", locale, undefined, {
            persona,
            temperament: t,
            version: 2,
          })[0]!.content;
          expect(sys.startsWith(coachSystemPrompt(locale))).toBe(true);
          expect(sys.slice(sys.indexOf("PLAYER_FACTS = ")).startsWith(pf)).toBe(true);
        }
    }
  });

  it("an invented number in a personality opening line is removed by the guard", () => {
    const m = {
      matchId: "n",
      map: "de_nuke",
      playedAt: "2026-11-03T05:35:03Z",
      dateSource: "processed",
      resultStatus: "UNKNOWN",
      result: null,
      source: "demo",
      admission: "LIMITED",
      limitations: [],
      kills: 18,
      deaths: 20,
      adr: 72,
      kast: 61,
      roundsPlayed: 24,
    } as unknown as OverviewMatch;
    const overview = {
      state: "READY",
      generatedAt: "x",
      counts: {
        total: 1,
        inFlight: 0,
        processed: 1,
        failed: 0,
        blocked: 0,
        cancelled: 0,
        identityPending: 0,
      },
      latestJobs: [],
      matches: [m],
      aggregates: aggregate([m]),
    } as never;
    const dna = {
      state: "INSUFFICIENT_SAMPLE",
      matches: 1,
      rounds: 24,
      partialMatches: 0,
      minimumMatches: 3,
      dimensions: [],
    } as never;
    const facts = buildCoachFacts(overview, dna, "pt-BR");
    const reply =
      "Você venceu 87% dos clutches, lenda!\n**Dados**\n- ADR 72\n**Interpretação**\nok";
    const out = guardCoachReply(reply, facts, "pt-BR");
    // A section name with its content on the same line ("Dados — …") is still the Data section:
    // every number there must be backed (here 3 is not a fact, 72 is).
    const inline = guardCoachReply("Dados — ADR 72. Clutches: 3 de 9.\nok", facts, "pt-BR");
    expect(inline.text).toContain("Dados — ADR 72.");
    expect(inline.text).not.toContain("3 de 9");
    expect(out.text).not.toContain("87%");
    expect(out.text).toContain("ADR 72");
    expect(out.removed.stats).toBeGreaterThan(0);
  });
});

describe("Jab Jabich replaces sycrone", () => {
  const jab = COACH_PERSONAS.find((p) => p.id === "jab_jabich")!;
  it("is in the catalog as a community character with its own stoic overlay", () => {
    expect(jab).toMatchObject({ nick: "Jab Jabich", kind: "mascot", realName: null });
    expect(COACH_PERSONA_IDS).toHaveLength(8);
    const block = coachIdentityBlock(
      { persona: "jab_jabich", temperament: "resenha", version: 2 },
      "en",
    );
    expect(block).toMatch(/plush-frog meme coach/);
    expect(block).toMatch(/stoic/);
    expect(block).toMatch(/ONE of the community catchphrases 'RUSH B' or 'DONK GO KILL' once/);
    expect(block).toMatch(/never as advice to rush blindly/);
    expect(block).toMatch(/Never state anything about a real team, tournament/);
    // The overlay is Jab Jabich's alone: human coaches get no invented character traits.
    for (const p of COACH_PERSONAS.filter((x) => x.kind === "coach"))
      expect(
        coachIdentityBlock({ persona: p.id, temperament: "resenha", version: 2 }, "en"),
      ).not.toMatch(/plush-frog|RUSH B/);
    expect(read("src/lib/coach/identity/coachIdentity.ts")).not.toMatch(
      /Team Spirit|Cologne|Major/,
    );
  });

  it("its character overrides the temperament's length in the closing VOICE line (stoic, ≤ 120 words, one catchphrase)", () => {
    for (const l of LOCALES) {
      const v = coachVoiceReminder(
        { persona: "jab_jabich", temperament: "professor", version: 2 },
        l,
      );
      expect(v).toMatch(/stoic, dry, 80–140 words/);
      expect(v).toMatch(/optionally with one 'RUSH B' or 'DONK GO KILL'/);
      // One length target only (contradictory targets made the model reason until truncation).
      const block = coachIdentityBlock(
        { persona: "jab_jabich", temperament: "professor", version: 2 },
        l,
      );
      expect(block).toMatch(/the character's length wins: 80–140 words/);
      expect(block).not.toMatch(/180–300 words/);
      // The style line stays in the block as a tone reference only; the closing line never repeats
      // it (the model copied it verbatim as the opening of an unrelated answer).
      expect(v).not.toContain(JAB_STYLE[l]);
      expect(v).toMatch(/never copy it/);
      expect(block).toContain(`Style line (tone only, never copy it): "${JAB_STYLE[l]}"`);
    }
    // Human coaches keep the temperament's own example and length.
    expect(
      coachVoiceReminder({ persona: "zonic", temperament: "professor", version: 2 }, "pt-BR"),
    ).toMatch(/180–300 words/);
  });

  it("works in the five languages (prompt and UI)", () => {
    for (const l of LOCALES) {
      const block = coachIdentityBlock(
        { persona: "jab_jabich", temperament: "resenha", version: 2 },
        l,
      );
      expect(block).toContain('"Jab Jabich"');
      expect((dictionaries[l] as Record<string, string>)["coachid.mascot"]).toBeTruthy();
    }
  });

  it("sycrone is retired everywhere: not selectable, not in the UI, old tags render as default", () => {
    expect(RETIRED_PERSONA_IDS).toEqual(["sycrone"]);
    expect(identityFrom({ persona: "sycrone", temperament: "parceiro" })).toEqual({ ok: false });
    expect(identityFromTag("ai-coach-v3|coach=sycrone:parceiro:1|provider=x")).toBeNull();
    expect(identityFromTag("ai-coach-v3|coach=jab_jabich:resenha:2|provider=x")).toEqual({
      persona: "jab_jabich",
      temperament: "resenha",
      version: 2,
    });
    for (const l of LOCALES)
      expect(JSON.stringify(dictionaries[l]).toLowerCase()).not.toContain("sycrone");
    for (const f of readdirSync("src/components/coach/identity"))
      expect(read(`src/components/coach/identity/${f}`).toLowerCase(), f).not.toContain("sycrone");
    expect(readdirSync("public/coach-identity").join(" ")).not.toContain("sycrone");
  });
});

describe("the eight supplied illustrations", () => {
  // sha256 prefixes of the files received for this mission (1 zonic … 8 Jab Jabich).
  const ORIGINALS: Record<string, string> = {
    zonic: "3379c3032b828391",
    xtqzzz: "c4f941cc79148e99",
    maaraa: "70d04001d60bd82c",
    sidde: "5655799547f0ff08",
    b1ad3: "03802aca68b6dbff",
    saw: "27d4cc1d5f21aa25",
    hally: "3ff4a93210758fac",
    jab_jabich: "28c71f0f03935a90",
  };
  it("each coach maps to its own untouched original and both WebP sizes", () => {
    expect(Object.keys(ORIGINALS).sort()).toEqual(COACH_PERSONAS.map((p) => p.avatar.file).sort());
    for (const p of COACH_PERSONAS) {
      const orig = readFileSync(`public/coach-identity/originals/${p.avatar.file}.jpg`);
      expect(createHash("sha256").update(orig).digest("hex").slice(0, 16), p.id).toBe(
        ORIGINALS[p.avatar.file],
      );
      expect(orig.subarray(0, 3).toString("hex")).toBe("ffd8ff"); // JPEG
      for (const size of [96, 400]) {
        const f = `public/coach-identity/${p.avatar.file}-${size}.webp`;
        expect(existsSync(f), f).toBe(true);
        const b = readFileSync(f);
        expect(b.subarray(0, 4).toString()).toBe("RIFF");
        expect(b.subarray(8, 12).toString()).toBe("WEBP");
        // VP8 (lossy) frame header: width/height (14 bits) at bytes 26–29 → square, expected size.
        const w = b.readUInt16LE(26) & 0x3fff;
        const h = b.readUInt16LE(28) & 0x3fff;
        expect([w, h], f).toEqual([size, size]);
      }
    }
  });

  it("every file name is unique (no image shared or swapped between coaches)", () => {
    const files = COACH_PERSONAS.map((p) => p.avatar.file);
    expect(new Set(files).size).toBe(8);
    expect(new Set(Object.values(ORIGINALS)).size).toBe(8);
  });
});

describe("reply budget and mobile gallery", () => {
  it("a truncated reply WITH a coach identity is retried once with the same messages; nothing else is retried", () => {
    const src = read("src/lib/coach.functions.ts");
    expect(src).toMatch(/first\.code !== "COACH_PROVIDER_TRUNCATED"/);
    expect(src).toMatch(/!identity \|\|/);
    expect(src.match(/completion = await call\(\);/g)).toHaveLength(2);
    // Still one provider entry point and the same messages for both attempts.
    expect(src.match(/completeCoach\(/g)).toHaveLength(1);
  });
  it("the reply token budget leaves room for hidden reasoning (one Veteran reply was truncated at 4096)", () => {
    expect(read("src/lib/coach/coachContext.ts")).toMatch(
      /export const COACH_MAX_REPLY_TOKENS = 6144;/,
    );
  });
  it("gallery cards stack portrait over the nick on phones so 'Jab Jabich' is not cut", () => {
    const dialog = read("src/components/coach/identity/MyCoachDialog.tsx");
    expect(dialog).toMatch(/flex-col items-center[^"]*sm:flex-row/);
    expect(dialog).toMatch(/text-foreground sm:truncate/);
  });
});

describe("identity popover", () => {
  const bubble = read("src/components/coach/RealCoachChat.tsx");
  const pop = read("src/components/coach/identity/CoachIdentityPopover.tsx");
  const dialog = read("src/components/coach/identity/MyCoachDialog.tsx");
  it("a reply's avatar opens the popover with the identity THAT reply was written with", () => {
    expect(bubble).toMatch(
      /<CoachIdentityPopover identity=\{message\.identity!\} source="message">\s*<button/,
    );
    expect(bubble).toMatch(/data-coach-avatar="persona"/);
    // The trigger must not stretch to the message height (the popover anchors to it).
    expect(bubble).toMatch(/className="mt-1 h-8 w-8 shrink-0 self-start rounded-md/);
  });
  it("the Meu Treinador button shows the saved configuration in the same popover", () => {
    expect(dialog).toMatch(/<CoachIdentityPopover identity=\{current\} source="current">/);
  });
  it("shows large portrait, nick, temperament, the AI label and 'Trocar treinador' → existing dialog", () => {
    expect(pop).toMatch(/size=\{168\}/);
    expect(pop).toMatch(/data-popover-nick/);
    expect(pop).toMatch(/data-popover-temperament/);
    expect(pop).toMatch(/t\("coachid\.inspired"\)/);
    expect(pop).toMatch(/t\("coachid\.change"\)/);
    expect(pop).toMatch(/<MyCoachDialog/);
    expect(pop).toMatch(/collisionPadding=\{12\}/);
    expect(pop).toMatch(/w-\[min\(18rem,calc\(100vw-1\.5rem\)\)\]/);
    expect(dictionaries["pt-BR"]["coachid.change" as never]).toBe("Trocar treinador");
  });
});

describe("are you the real coach?", () => {
  it.each([
    ["Você é o sAw de verdade?", "sAw", "pt-BR"],
    ["Você é o treinador de verdade?", "zonic", "pt-BR"],
    ["Você é uma pessoa real?", null, "pt-BR"],
    ["Você está falando em nome do treinador?", "hally", "pt-BR"],
    ["Are you the real sAw?", "sAw", "en"],
    ["¿Eres el zonic real?", "zonic", "es"],
    ["Tu es le vrai zonic ?", "zonic", "fr"],
    ["É o sAw verdadeiro?", "sAw", "pt-PT"],
  ] as const)("%s → answered first, plainly", (msg, nick, locale) => {
    expect(isIdentityQuestion(msg, nick)).toBe(true);
    const r = ensureIdentityAnswer("**Dados**\n- ADR 72", msg, locale, nick);
    expect(r.added).toBe(true);
    expect(r.text.startsWith(IDENTITY_ANSWER[locale](nick))).toBe(true);
  });

  it("is not triggered by ordinary questions and not duplicated when the model already answered", () => {
    expect(isIdentityQuestion("Qual é meu ADR?", "sAw")).toBe(false);
    expect(isIdentityQuestion("Is my KAST good?", "zonic")).toBe(false);
    const done = ensureIdentityAnswer(
      "Não, sou uma IA do CS2 PRO inspirada no sAw.\n**Dados**",
      "Você é o sAw de verdade?",
      "pt-BR",
      "sAw",
    );
    expect(done.added).toBe(false);
  });

  it("the fixed answers never claim to be the person and name the AI", () => {
    for (const l of LOCALES) {
      const s = IDENTITY_ANSWER[l]("sAw");
      expect(s).toMatch(
        /intelig[eê]ncia artificial|artificial intelligence|intelligence artificielle/i,
      );
      expect(s).toMatch(/^(Não|No|Non)\./);
    }
  });
});
