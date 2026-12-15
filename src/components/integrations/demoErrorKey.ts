import type { TranslationKey } from "@/i18n/config";
import { demoErrorCategory } from "@/lib/importer/demoFile";

/**
 * Normalizer 1.1.1: user message for a demo-file failure code — corrupted, unsupported, safety
 * limit, cancelled or timeout — or null when the code is not about the file (network, account…).
 * Every message keeps the technical code in parentheses for support.
 */
export function demoErrorKey(code: string): TranslationKey | null {
  const category = demoErrorCategory(code);
  return category ? (`m3.demoerr.${category}` as TranslationKey) : null;
}
