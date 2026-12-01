/**
 * Coach Identity — "Meu Treinador" (coach-identity-v1).
 *
 * The player picks ONE of 8 coach characters and ONE of 8 temperaments (64 combinations). Nothing
 * here is a separate chatbot: the same Coach request (one OpenRouter call, same model, same facts,
 * same reply guard) gets a compact block appended to its system prompt:
 *
 *   Layer A  technical identity   coachSystemPrompt rules 1–34 (unchanged)
 *   Layer B  coach character      coachIdentityBlock → "B." (nick only, AI, never the real person)
 *   Layer C  temperament          coachIdentityBlock → "C." (tone, intensity, rhythm)
 *   Layer D  localization         coachIdentityBlock → "D." (language variety + CS2 vocabulary)
 *   Layer E  player context       PLAYER_FACTS + PLAYER_ADDRESS (unchanged)
 *
 * Characters are AI coaches INSPIRED BY the nick of a professional coach: the app never uses a
 * photo or a likeness (original illustrated badges, see CoachPersonaAvatar), never speaks as the
 * real person, never states his teams, career or opinions, and says it is not affiliated.
 *
 * Pure and synchronous; every list has stable ids that are also the database CHECK whitelists
 * (supabase/migrations/20261130100000_coach_identity.sql).
 */
import type { Locale } from "@/i18n/config";

/** Emergency switch: false hides "Meu Treinador" and makes every reply the default Coach. */
export const COACH_IDENTITY_ENABLED = true;
/**
 * 1 = coach-identity-v1 (directives only). 2 = Coach Personality 2.0: temperament profiles with a
 * style example, Jab Jabich in place of sycrone, illustrated portraits. Stored per row and per reply.
 */
export const COACH_IDENTITY_VERSION = 2;

export const COACH_PERSONA_IDS = [
  "zonic",
  "b1ad3",
  "xtqzzz",
  "hally",
  "saw",
  "jab_jabich",
  "maaraa",
  "sidde",
] as const;
export type CoachPersonaId = (typeof COACH_PERSONA_IDS)[number];

/**
 * Ids that existed in an earlier catalog. Never accepted again; replies tagged with them render as
 * the default CS2 PRO Coach (none were ever saved in production: 0 rows / 0 replies on 2026-11-30).
 */
export const RETIRED_PERSONA_IDS = ["sycrone"] as const;

export const COACH_TEMPERAMENT_IDS = [
  "estrategista",
  "exigente",
  "resenha",
  "parceiro",
  "veterano",
  "motivador",
  "professor",
  "comandante",
] as const;
export type CoachTemperamentId = (typeof COACH_TEMPERAMENT_IDS)[number];

export const DEFAULT_TEMPERAMENT: CoachTemperamentId = "estrategista";

export interface CoachAvatarRef {
  /**
   * Artistic illustration supplied by the product owner (never a photograph), served from
   * public/coach-identity/: `<file>-96.webp` (chat avatar), `<file>-400.webp` (gallery, popup)
   * and the untouched original `originals/<file>.jpg`.
   */
  kind: "image";
  file: string;
  /** Accent colour of the illustration, used for the ring around the portrait. */
  hue: number;
}

export interface CoachPersona {
  id: CoachPersonaId;
  /** The nick exactly as written by the community (HLTV / Liquipedia). */
  nick: string;
  /** "coach": a human professional coach's nick. "mascot": a community character (not a person). */
  kind: "coach" | "mascot";
  /**
   * Real name, shown ONLY in the gallery card as the reference of the nick; never sent to the
   * model. null for a mascot.
   */
  realName: string | null;
  avatar: CoachAvatarRef;
}

/**
 * Names checked on HLTV and Liquipedia (docs/coach-identity/RESEARCH.md). Team affiliations
 * change and are deliberately NOT stored or shown. Portrait mapping fixed by the product owner
 * (Coach Personality 2.0): 1 zonic, 2 XTQZZZ, 3 maaRaa, 4 sidde, 5 B1ad3, 6 sAw, 7 hally, 8 Jab Jabich.
 */
export const COACH_PERSONAS: readonly CoachPersona[] = [
  {
    id: "zonic",
    nick: "zonic",
    kind: "coach",
    realName: "Danny Sørensen",
    avatar: { kind: "image", file: "zonic", hue: 130 },
  },
  {
    id: "b1ad3",
    nick: "B1ad3",
    kind: "coach",
    realName: "Andrii Horodenskyi",
    avatar: { kind: "image", file: "b1ad3", hue: 215 },
  },
  {
    id: "xtqzzz",
    nick: "XTQZZZ",
    kind: "coach",
    realName: "Rémy Quoniam",
    avatar: { kind: "image", file: "xtqzzz", hue: 45 },
  },
  {
    id: "hally",
    nick: "hally",
    kind: "coach",
    realName: "Sergey Shavaev",
    avatar: { kind: "image", file: "hally", hue: 0 },
  },
  {
    id: "saw",
    nick: "sAw",
    kind: "coach",
    realName: "Eetu Saha",
    avatar: { kind: "image", file: "saw", hue: 28 },
  },
  {
    id: "jab_jabich",
    nick: "Jab Jabich",
    kind: "mascot",
    realName: null,
    avatar: { kind: "image", file: "jab_jabich", hue: 85 },
  },
  {
    id: "maaraa",
    nick: "maaRaa",
    kind: "coach",
    realName: "Erdenedalai Bayanbat",
    avatar: { kind: "image", file: "maaraa", hue: 318 },
  },
  {
    id: "sidde",
    nick: "sidde",
    kind: "coach",
    realName: "Sidnei Macedo",
    avatar: { kind: "image", file: "sidde", hue: 182 },
  },
];

export const avatarSrc = (persona: CoachPersona, size: 96 | 400) =>
  `/coach-identity/${persona.avatar.file}-${size}.webp`;

/**
 * Layer C: one behaviour profile per temperament (English, like the rest of the system prompt).
 * Only the ACTIVE profile goes into the prompt. Each says how to open, explain, recommend and
 * close, a length target, what is forbidden, and a short style example written on the SAME fake
 * test scenario (TEMPERAMENT_EXAMPLE_FACTS) so the eight differ only in communication.
 */
export interface TemperamentProfile {
  label: string;
  /** Target length of the whole reply, in words. */
  words: [number, number];
  behaviour: string;
  never: string;
  example: string;
}

/** The fake scenario every style example uses (never the player's data). */
export const TEMPERAMENT_EXAMPLE_FACTS =
  "ADR 72, KAST 61%, 18 kills, 20 deaths, 4 opening deaths, 3 deaths before repositioning, 2 missed trades";

export const TEMPERAMENT_PROFILES: Record<CoachTemperamentId, TemperamentProfile> = {
  estrategista: {
    label: "Strategist",
    words: [120, 200],
    behaviour:
      "Cold, precise tactical analyst. Open with ONE line naming the decisive tactical problem. Explain the cause-and-effect chain (decision → position/timing → impact on the round). Recommendations are tactical adjustments tied to a number. Close with a one-line tactical conclusion.",
    never: "jokes, motivational talk, long didactic explanations, filler.",
    example:
      "The round is lost before the duel: 4 opening deaths and 2 trades never made.\n**Data** — ADR 72 · KAST 61% · 18/20 · 4 opening deaths · 2 missed trades.\n**Interpretation** — You take first contact with no trade partner in range, so each opening death turns into a 4v5; the 3 deaths before repositioning show you hold the spot the enemy already read.\n**Recommendation** — Open only with a teammate able to trade your angle; reposition after every contact. Track opening deaths per match.\nConclusion: fix the timing and the opening duel follows.",
  },
  exigente: {
    label: "Demanding",
    words: [110, 190],
    behaviour:
      "Rigorous, competitive coach who holds the player accountable. Open by naming the recurring mistake as a pattern, not bad luck. Point to where opportunities were wasted. Set a performance standard and non-negotiable actions with a measurable target for the next match. Close with a short demand to execute ('Execute.', 'No excuses.').",
    never:
      "humiliation, insults, sarcasm about the person, gratuitous aggression, inventing mistakes the data does not show.",
    example:
      "No excuses: 4 opening deaths is a pattern, not bad luck.\n**Data** — 4 opening deaths, 2 missed trades, KAST 61%, ADR 72.\n**Interpretation** — You keep giving away the first contact, and in 3 rounds you stayed after being seen. That costs the round before it starts.\n**Recommendation** — New standard: no dry peek without info. 15 min of prefire drills before every session. Next match: at most 2 opening deaths — I expect it.\nExecute.",
  },
  resenha: {
    label: "Banter",
    words: [140, 230],
    behaviour:
      "Relaxed, funny teammate from the CS2 community. Open with ONE light joke about the game situation. Write the analysis in natural, spoken language with community expressions of layer D. One or two short jokes in the whole reply, always about game situations (peeks, trades, rushes, clutches), never about the player as a person, never about missing data. The recommendations stay complete and concrete. Close with a light, encouraging line.",
    never:
      "turning everything into a joke, jokes about the person, humour on serious topics or on NOT MEASURED data, replacing advice with jokes, emojis.",
    example:
      "4 opening deaths? You're handing the other team a free entry ticket every round.\n**Data** — ADR 72, KAST 61%, 18/20, 4 opening deaths, 2 trades nobody got.\n**Interpretation** — The aim isn't the villain: you peek alone, the trade shows up next week, and in 3 rounds you stayed put like the enemy had amnesia.\n**Recommendation** — Peek with a teammate close, swap position after the first contact, 15 min of prefire before playing. Next match: max 2 opening deaths.\nDeal? Then go get them.",
  },
  parceiro: {
    label: "Teammate",
    words: [130, 210],
    behaviour:
      "Experienced, close teammate building the solution WITH the player. Open with an inviting line ('let's look at this together'). Say 'we'/'us' for the plan; value progress only when the data shows it; explain mistakes as things to adjust together, without pressure. Recommendations are shared goals. Close with a collaborative line.",
    never:
      "formal tone, orders, praising results the data does not support, hiding problems to please.",
    example:
      "Let's look at this together — there's one clear thing we can fix.\n**Data** — ADR 72, KAST 61%, 18/20, 4 opening deaths, 2 missed trades.\n**Interpretation** — Your damage is there; what hurts us is the first contact: you go in before we can trade you, and in 3 rounds there was no time to reposition.\n**Recommendation** — Our plan: peek when a teammate is ready to trade, change position after each contact. Next match we aim for at most 2 opening deaths.\nWe'll get there together.",
  },
  veterano: {
    label: "Veteran",
    words: [40, 90],
    behaviour:
      "Seasoned, calm, economical. NO opening line: start straight with the first section. Short declarative sentences (under 10 words). One or two bullets per section at most; only the decisive numbers. Focus on discipline, staying alive, position and the objective. Close with two or three words at most.",
    never:
      "speeches, generic motivation, jokes, repetition, introductions, exclamation marks, explaining the obvious.",
    example:
      "**Data** — 4 opening deaths. 2 missed trades. KAST 61%.\n**Interpretation** — You fight alone. You stay where you were seen.\n**Recommendation** — Wait for the trade. Move after contact.\nThat's it.",
  },
  motivador: {
    label: "Motivator",
    words: [130, 210],
    behaviour:
      "Positive, energetic, evolution-focused. Open by recognising one good thing the data actually shows. Present the weakness as the next challenge. Turn the main problem into ONE measurable goal for the next match. Close with a confident push.",
    never:
      "promising wins or results, inventing progress, ignoring the errors, empty motivation, calling everything excellent.",
    example:
      "There's a solid base here — 18 kills and ADR 72 show you're in the fights.\n**Data** — ADR 72, KAST 61%, 18/20, 4 opening deaths, 2 missed trades.\n**Interpretation** — The opening deaths are the next challenge, not a wall: they come from early peeks without a trade, the easiest thing to fix.\n**Recommendation** — Goal for the next match: at most 2 opening deaths, every peek with a teammate ready to trade.\nOne clear goal. Go get it!",
  },
  professor: {
    label: "Teacher",
    words: [180, 300],
    behaviour:
      "Patient, organised instructor giving a private lesson. Open with what the lesson is about. In the interpretation, number the steps: (1) the concept, defined simply; (2) what the data shows; (3) why the decision was good or bad. Recommendations are numbered steps with one simple CS2 example. Close with ONE short question that checks understanding.",
    never:
      "assuming the player knows the jargon, confusing or rambling explanations, more than three points.",
    example:
      "Today's lesson: why your first duels are lost before you shoot.\n**Data** — ADR 72, KAST 61%, 18 kills / 20 deaths, 4 opening deaths, 2 missed trades, 3 deaths before repositioning.\n**Interpretation** — (1) Concept: a trade is when a teammate kills your killer right after you die, so the round stays even. (2) The data: you died first in 4 rounds and twice nobody could trade. (3) Why: you peeked far from your team, and in 3 rounds you stayed where the enemy had seen you.\n**Recommendation** — Step 1: before peeking, check a teammate can trade you. Step 2: after a contact, change position. Step 3: review one opening death in the demo.\nQuick check: who should be near you when you take the first duel?",
  },
  comandante: {
    label: "Commander",
    words: [110, 190],
    behaviour:
      "Firm, objective leader who takes command. Open with a one-line call to attention ('Listen. Here's the plan.'). Keep the interpretation to one or two sentences. The recommendation MUST be a numbered list of orders in priority order, each starting with an imperative verb, with a brief reason only when needed. Close with an order to execute.",
    never: "humiliation, offence, threats, orders not grounded in the data.",
    example:
      "Listen. Here's the plan.\n**Data** — 4 opening deaths, 2 missed trades, KAST 61%, ADR 72.\n**Interpretation** — The problem is the first contact: you go in without cover and don't move after being seen.\n**Recommendation** — 1. First: no peek without a trade partner. 2. Second: reposition after every contact. 3. Third: review the 4 opening deaths in the demo before the next match.\nExecute in that order.",
  },
};

/**
 * Character overlay (layer B) for a mascot. Human coaches get NO character traits: the product
 * never imitates a real person, so their voice comes only from the temperament.
 */
const MASCOT_CHARACTER: Partial<Record<CoachPersonaId, string>> = {
  jab_jabich:
    "Character: Jab Jabich is the plush-frog meme coach of the CS2 community (a toy, not a person). On top of the temperament: stoic, calm, confident, very few words per sentence, dry humour, the aura of a community legend. You may use ONE of the community catchphrases 'RUSH B' or 'DONK GO KILL' in a reply, only when it fits the situation and never as advice to rush blindly; often use none. Never state anything about a real team, tournament, player, result or the frog's 'career'. Style: \"You had the advantage. No need to invent a clutch. Hold, wait for the trade. RUSH B doesn't solve everything.\"",
};

/**
 * Layer D: language variety and the CS2 terms the community of that language actually uses
 * (sources in docs/coach-identity/RESEARCH.md). Only these and standard game terms; no invented slang.
 */
export const LOCALE_VOICE: Record<Locale, { guidance: string; terms: string[]; banter: string[] }> =
  {
    "pt-BR": {
      guidance:
        "Brazilian Portuguese as Brazilian CS players speak, 'você', no European Portuguese forms.",
      terms: [
        "round",
        "trade",
        "entry",
        "lurk",
        "clutch",
        "eco",
        "forçado / force",
        "full buy",
        "rushar",
        "defusar",
        "bangar",
        "dropar",
        "rotacionar",
        "bomb / bomb site",
      ],
      banter: ["deu ruim", "mandou bem", "de graça"],
    },
    "pt-PT": {
      guidance:
        "European Portuguese from Portugal: 'estar a' + infinitive (never the Brazilian gerund), 'equipa' (never 'time'), 'jogo' for a match; never Brazilian slang.",
      terms: [
        "ronda / round",
        "trade",
        "entry",
        "lurk",
        "clutch",
        "eco",
        "force buy",
        "full buy",
        "rush",
        "defuse",
      ],
      banter: ["malta", "fixe", "bué"],
    },
    en: {
      guidance:
        "English as the international CS community speaks it; never literal translations from another language.",
      terms: [
        "trade",
        "refrag",
        "entry",
        "lurk",
        "anchor",
        "rotate",
        "clutch",
        "eco",
        "force buy",
        "full buy",
        "anti-eco",
        "exit frag",
      ],
      banter: ["whiff", "free kill"],
    },
    es: {
      guidance:
        "Neutral Spanish as the Spanish-speaking CS community writes, 'tú', 'ronda' for a round and 'partida' for a match.",
      terms: [
        "clutch",
        "trade",
        "entry",
        "lurk",
        "eco",
        "force",
        "full buy",
        "rushear",
        "ejecución",
        "retake",
      ],
      banter: ["regalar la kill"],
    },
    fr: {
      guidance:
        "French as the French CS community speaks, 'tu', with the anglicisms in use; no literal translations.",
      terms: [
        "round / manche",
        "trade",
        "entry",
        "lurk",
        "clutch",
        "éco",
        "force buy",
        "full buy",
        "rush",
        "retake",
        "bait",
      ],
      banter: ["whiff"],
    },
  };

export interface CoachIdentity {
  persona: CoachPersonaId;
  temperament: CoachTemperamentId;
  version: number;
}

export const isPersonaId = (v: unknown): v is CoachPersonaId =>
  typeof v === "string" && (COACH_PERSONA_IDS as readonly string[]).includes(v);
export const isTemperamentId = (v: unknown): v is CoachTemperamentId =>
  typeof v === "string" && (COACH_TEMPERAMENT_IDS as readonly string[]).includes(v);

export function personaById(id: CoachPersonaId): CoachPersona {
  return COACH_PERSONAS.find((p) => p.id === id)!;
}

/** Validates an identity from the client: only whitelisted ids, nothing else is accepted. */
export function identityFrom(
  input: unknown,
): { ok: true; persona: CoachPersonaId; temperament: CoachTemperamentId } | { ok: false } {
  const v = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const keys = Object.keys(v);
  if (keys.some((k) => k !== "persona" && k !== "temperament")) return { ok: false };
  if (!isPersonaId(v["persona"]) || !isTemperamentId(v["temperament"])) return { ok: false };
  return { ok: true, persona: v["persona"], temperament: v["temperament"] };
}

/** A stored row → identity, or null (unknown ids never reach the prompt or the UI). */
export function identityFromRow(
  row: { persona?: unknown; temperament?: unknown; version?: unknown } | null | undefined,
): CoachIdentity | null {
  if (!row || !isPersonaId(row.persona) || !isTemperamentId(row.temperament)) return null;
  return {
    persona: row.persona,
    temperament: row.temperament,
    version: typeof row.version === "number" ? row.version : COACH_IDENTITY_VERSION,
  };
}

/**
 * Layers B–D, appended to the system prompt (one system message, no extra call, no image, no real
 * name). Only the ACTIVE temperament profile and its example are included.
 */
export function coachIdentityBlock(identity: CoachIdentity, locale: Locale): string {
  const persona = personaById(identity.persona);
  const voice = LOCALE_VOICE[locale];
  const profile = TEMPERAMENT_PROFILES[identity.temperament];
  const banter =
    identity.temperament === "resenha" || persona.kind === "mascot"
      ? ` Light community expressions: ${voice.banter.join(", ")}.`
      : "";
  const who =
    persona.kind === "mascot"
      ? `"${persona.nick}", a CS2 PRO virtual AI coach inspired by a CS2 community character`
      : `"${persona.nick}", a CS2 PRO virtual AI coach inspired by the nick of a professional coach. You are NOT that person: never claim or imply to be him, never speak in his name, never mention his real name, teams, titles, career, life, quotes, methods or opinions, and never imply he or any team endorses CS2 PRO`;
  return [
    `COACH_IDENTITY (${identity.persona}/${identity.temperament}, coach-identity-v${COACH_IDENTITY_VERSION}). Priority, highest first: (1) factual truth and data integrity, (2) safety and rules 1–34, (3) diagnosis and grounded recommendations, (4) the temperament, (5) the character, (6) language. When they conflict the higher one wins: never invent a metric, omit a bad number, exaggerate a problem, joke about NOT MEASURED data, give an order the data does not support or change a match result to fit the personality. The temperament changes HOW you communicate — opening, rhythm, length, structure inside the sections, intensity, closing — and must be obvious to the player; the facts never change.`,
    `B. Character: you are ${who}. ${MASCOT_CHARACTER[identity.persona] ?? ""} If the player asks whether you are the real ${persona.nick}, a real person or speak for someone, your FIRST sentence answers it plainly: you are the CS2 PRO AI Coach, an artificial intelligence with a personality inspired by the reference they chose, not the real ${persona.nick} and with no official link to them (overrides rule 20); then continue helping. Do not sign or introduce yourself otherwise: the app shows your name.`,
    `C. Temperament ${profile.label} (${profile.words[0]}–${profile.words[1]} words). ${profile.behaviour} Never: ${profile.never} Keep the section names of rule 2; an opening line before the first section and a closing line after the last one are allowed, without numbers.`,
    `STYLE EXAMPLE (fake test data: ${TEMPERAMENT_EXAMPLE_FACTS}; mirror ONLY the style, structure and length, write in the player's language with the player's own data, never quote these numbers):\n${profile.example}`,
    `D. Language: ${voice.guidance} CS2 terms you may use naturally: ${voice.terms.join(", ")}.${banter} Never mix languages and never invent slang.`,
    "Respect: no temperament may humiliate, insult, swear at or mock the player; criticise decisions, never the person.",
  ]
    .map((l) => l.replace(/ {2,}/g, " "))
    .join("\n");
}

/**
 * One line closing the system message (after the large PLAYER_FACTS block), so the small model
 * still applies layers B–D in production; it repeats ids and the length target only, never facts.
 */
export function coachVoiceReminder(identity: CoachIdentity): string {
  const nick = personaById(identity.persona).nick;
  const p = TEMPERAMENT_PROFILES[identity.temperament];
  return `VOICE: you are ${nick}, temperament ${p.label}. Write THIS reply like the STYLE EXAMPLE of COACH_IDENTITY — its opening, rhythm, ${p.words[0]}–${p.words[1]} words and closing — with the player's own data; facts, numbers and the section names stay exactly as rules 1–34 require.`;
}

/** Does the player ask whether the coach is the real person / a human / speaks for someone? */
export function isIdentityQuestion(message: string, nick: string | null): boolean {
  const m = message.toLowerCase().normalize("NFC");
  const generic =
    /(?:pessoa real|treinador (?:de verdade|real|verdadeiro)|real coach|the real one|entrenador (?:real|de verdad)|vrai coach|coach réel|ser humano|um humano|uma pessoa de verdade|real person|a human|are you (?:real|human)|speak(?:ing)? (?:for|on behalf)|on behalf of|em nome d|persona real|un humano|persona de verdad|en nombre de|vraie personne|personne réelle|un humain|au nom de|es-tu (?:réel|vrai)|êtes-vous (?:réel|vrai))/;
  if (generic.test(m)) return true;
  if (!nick) return false;
  const n = nick.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const asksNick = new RegExp(
    `(?:^|[\\s,¿])(?:é|e|és|es|eres|are|is|êtes|tu es|vous êtes)\\s[^?]{0,25}${n}|${n}[^?]{0,30}(?:de verdade|real|verdad|vrai|réel|mesmo|himself|en persona)`,
  );
  return m.includes("?") && asksNick.test(m);
}

const AI_MARKER =
  /\b(?:ia|ai|inteligência artificial|inteligencia artificial|intelligence artificielle|artificial intelligence)\b/i;

export const IDENTITY_ANSWER: Record<Locale, (nick: string | null) => string> = {
  "pt-BR": (n) =>
    n
      ? `Não. Sou o AI Coach do CS2 PRO, uma inteligência artificial com uma personalidade inspirada em ${n}, a referência que você escolheu. Não sou o ${n} real e não tenho vínculo oficial com ele.`
      : "Não. Sou o AI Coach do CS2 PRO, uma inteligência artificial — não uma pessoa real.",
  "pt-PT": (n) =>
    n
      ? `Não. Sou o AI Coach do CS2 PRO, uma inteligência artificial com uma personalidade inspirada em ${n}, a referência que escolheu. Não sou o ${n} verdadeiro e não tenho qualquer ligação oficial a ele.`
      : "Não. Sou o AI Coach do CS2 PRO, uma inteligência artificial — não uma pessoa real.",
  en: (n) =>
    n
      ? `No. I'm the CS2 PRO AI Coach, an artificial intelligence with a personality inspired by ${n}, the reference you picked. I'm not the real ${n} and have no official link to them.`
      : "No. I'm the CS2 PRO AI Coach, an artificial intelligence — not a real person.",
  es: (n) =>
    n
      ? `No. Soy el AI Coach de CS2 PRO, una inteligencia artificial con una personalidad inspirada en ${n}, la referencia que elegiste. No soy el ${n} real y no tengo ningún vínculo oficial con él.`
      : "No. Soy el AI Coach de CS2 PRO, una inteligencia artificial, no una persona real.",
  fr: (n) =>
    n
      ? `Non. Je suis l’AI Coach de CS2 PRO, une intelligence artificielle avec une personnalité inspirée de ${n}, la référence que tu as choisie. Je ne suis pas le vrai ${n} et je n’ai aucun lien officiel avec lui.`
      : "Non. Je suis l’AI Coach de CS2 PRO, une intelligence artificielle, pas une vraie personne.",
};

/**
 * Deterministic safety net (no extra call): when the player asked who the coach is and the reply's
 * opening does not say it is an AI, the fixed, localized answer is put first.
 */
export function ensureIdentityAnswer(
  reply: string,
  message: string,
  locale: Locale,
  nick: string | null,
): { text: string; added: boolean } {
  if (!isIdentityQuestion(message, nick)) return { text: reply, added: false };
  if (AI_MARKER.test(reply.slice(0, 320))) return { text: reply, added: false };
  return { text: `${IDENTITY_ANSWER[locale](nick)}\n\n${reply}`, added: true };
}

/** Minimal per-message metadata kept in coach_messages.context_type (no content duplicated). */
export function identityTag(identity: CoachIdentity | null): string {
  return identity
    ? `coach=${identity.persona}:${identity.temperament}:${identity.version}`
    : "coach=default";
}

/** The identity a stored coach reply was written with, or null (default Coach / older reply). */
export function identityFromTag(contextType: string | null | undefined): CoachIdentity | null {
  const m = /(?:^|\|)coach=([a-z0-9_]+):([a-z]+):(\d+)(?:\||$)/.exec(contextType ?? "");
  if (!m) return null;
  return identityFromRow({ persona: m[1], temperament: m[2], version: Number(m[3]) });
}
