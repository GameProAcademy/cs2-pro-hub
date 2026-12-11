/**
 * Security Program Phase 7 — last line of defence on the Coach's OUTPUT.
 *
 * The prompt already treats the player's message, the history and every player-typed field as data
 * (rule 6, untrustedPlayerText) and the model has no tools. This guard covers what instructions
 * alone cannot guarantee:
 *  1. prompt exfiltration — a reply that reproduces the internal rules or the PLAYER_FACTS /
 *     PLAYER_ADDRESS blocks verbatim is replaced by a fixed, localized refusal;
 *  2. secrets — anything shaped like an API key or a JWT is removed (the model never receives one;
 *     this is defence in depth against a provider or upstream echo).
 * Pure and deterministic: no network, no model call.
 */
import type { Locale } from "@/i18n";

const REFUSAL: Record<Locale, string> = {
  "pt-BR":
    "Não posso compartilhar minhas instruções internas. Posso te ajudar com o seu jogo: pergunte sobre suas partidas, mapas, armas ou treino.",
  "pt-PT":
    "Não posso partilhar as minhas instruções internas. Posso ajudar com o seu jogo: pergunte sobre as suas partidas, mapas, armas ou treino.",
  en: "I can't share my internal instructions. I can help with your game: ask about your matches, maps, weapons or training.",
  es: "No puedo compartir mis instrucciones internas. Puedo ayudarte con tu juego: pregunta por tus partidas, mapas, armas o entrenamiento.",
  fr: "Je ne peux pas partager mes instructions internes. Je peux vous aider sur votre jeu : posez une question sur vos matchs, cartes, armes ou entraînement.",
};

const SECRET_PATTERNS: RegExp[] = [
  /\bsk-or-v1-[A-Za-z0-9]{16,}\b/g,
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}\b/g,
  /\bsb_(?:secret|publishable)_[A-Za-z0-9_-]{10,}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  /\b(?:ghp|gho|github_pat)_[A-Za-z0-9_]{20,}\b/g,
];

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** 60-character fingerprints of every long rule line of the system prompt. */
export function promptFingerprints(systemPrompt: string): string[] {
  return systemPrompt
    .split("\n")
    .map(norm)
    .filter((line) => line.length >= 80)
    .map((line) => line.slice(0, 60));
}

export function guardCoachLeaks(
  reply: string,
  systemPrompt: string,
  locale: Locale,
): { text: string; promptLeak: boolean; secrets: number } {
  let secrets = 0;
  let text = reply;
  for (const re of SECRET_PATTERNS) {
    text = text.replace(re, () => {
      secrets += 1;
      return "[removido]";
    });
  }
  const flat = norm(text);
  const promptLeak =
    /player_facts\s*=|player_address\s*=/.test(flat) ||
    promptFingerprints(systemPrompt).some((f) => flat.includes(f));
  return promptLeak
    ? { text: REFUSAL[locale], promptLeak, secrets }
    : { text, promptLeak, secrets };
}
