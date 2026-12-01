/**
 * STEAM AUTO-IMPORT — authenticated encryption of the Game Authentication Code.
 *
 * AES-256-GCM (WebCrypto), 96-bit random IV per encryption, 128-bit tag, with Additional
 * Authenticated Data binding the ciphertext to `user_id|steam_id64|v<version>`: a ciphertext
 * copied to another row (another user or another Steam account) fails to decrypt.
 *
 * The key is the server secret STEAM_HISTORY_ENC_KEY_V<n> (32 bytes, base64 or hex). It is never
 * logged, never stored in the database and never returned. Missing or malformed key → the
 * feature fails closed (`KEY_UNAVAILABLE`); nothing is ever stored in clear text as a fallback.
 */

export const CURRENT_KEY_VERSION = 1;

export type CryptoErrorCode = "KEY_UNAVAILABLE" | "DECRYPT_FAILED";

export class SteamHistoryCryptoError extends Error {
  constructor(readonly code: CryptoErrorCode) {
    super(code);
    this.name = "SteamHistoryCryptoError";
  }
}

export interface EncryptedSecret {
  ciphertext: string;
  iv: string;
  keyVersion: number;
}

type EnvReader = (name: string) => string | undefined;
const defaultEnv: EnvReader = (name) => process.env[name];

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const bin = atob(value);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/** Parses a 32-byte key given as 64 hex chars or base64 (standard or url-safe). */
export function parseKeyMaterial(raw: string | undefined): Uint8Array<ArrayBuffer> | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  if (/^[0-9a-fA-F]{64}$/.test(value)) {
    const out = new Uint8Array(32);
    for (let i = 0; i < 32; i += 1) out[i] = parseInt(value.slice(i * 2, i * 2 + 2), 16);
    return out;
  }
  try {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const bytes = fromBase64(padded);
    return bytes.length === 32 ? bytes : null;
  } catch {
    return null;
  }
}

/** Presence/shape of the CURRENT key, for admin diagnostics. Never exposes any part of the value. */
export function encryptionKeyStatus(env: EnvReader = defaultEnv): "missing" | "malformed" | "ok" {
  const raw = (env(`STEAM_HISTORY_ENC_KEY_V${CURRENT_KEY_VERSION}`) ?? "").trim();
  if (!raw) return "missing";
  return parseKeyMaterial(raw) ? "ok" : "malformed";
}

/** True when the CURRENT key version is configured and well formed (no value is exposed). */
export function encryptionKeyReady(env: EnvReader = defaultEnv): boolean {
  return parseKeyMaterial(env(`STEAM_HISTORY_ENC_KEY_V${CURRENT_KEY_VERSION}`)) !== null;
}

async function importKey(version: number, env: EnvReader): Promise<CryptoKey> {
  const material = parseKeyMaterial(env(`STEAM_HISTORY_ENC_KEY_V${version}`));
  if (!material) throw new SteamHistoryCryptoError("KEY_UNAVAILABLE");
  return crypto.subtle.importKey("raw", material, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

function aad(userId: string, steamId64: string, version: number): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(`${userId}|${steamId64}|v${version}`);
}

export async function encryptAuthCode(
  plaintext: string,
  binding: { userId: string; steamId64: string },
  env: EnvReader = defaultEnv,
): Promise<EncryptedSecret> {
  const keyVersion = CURRENT_KEY_VERSION;
  const key = await importKey(keyVersion, env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad(binding.userId, binding.steamId64, keyVersion) },
    key,
    new TextEncoder().encode(plaintext),
  );
  return { ciphertext: toBase64(new Uint8Array(sealed)), iv: toBase64(iv), keyVersion };
}

export async function decryptAuthCode(
  secret: EncryptedSecret,
  binding: { userId: string; steamId64: string },
  env: EnvReader = defaultEnv,
): Promise<string> {
  const key = await importKey(secret.keyVersion, env);
  try {
    const opened = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: fromBase64(secret.iv),
        additionalData: aad(binding.userId, binding.steamId64, secret.keyVersion),
      },
      key,
      fromBase64(secret.ciphertext),
    );
    return new TextDecoder().decode(opened);
  } catch {
    throw new SteamHistoryCryptoError("DECRYPT_FAILED");
  }
}

/** "AB…34" — enough for the owner to recognise the code, useless to anyone else. */
export function authCodeHint(code: string): string {
  const compact = code.replace(/-/g, "");
  return `${compact.slice(0, 2)}…${compact.slice(-2)}`;
}
