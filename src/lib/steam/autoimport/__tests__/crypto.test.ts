import { describe, expect, it } from "vitest";

import {
  authCodeHint,
  CURRENT_KEY_VERSION,
  decryptAuthCode,
  encryptAuthCode,
  encryptionKeyReady,
  encryptionKeyStatus,
  parseKeyMaterial,
  SteamHistoryCryptoError,
} from "../crypto.server";

const HEX_KEY = "11".repeat(32);
const env = (value: string | undefined) => (name: string) =>
  name === `STEAM_HISTORY_ENC_KEY_V${CURRENT_KEY_VERSION}` ? value : undefined;
const binding = { userId: "00000000-0000-4000-8000-000000000001", steamId64: "76561198000000001" };
const CODE = "AB12-CD34E-FG56";

describe("Steam history crypto (AES-256-GCM, key version, AAD binding)", () => {
  it("round-trips and never stores the plaintext", async () => {
    const sealed = await encryptAuthCode(CODE, binding, env(HEX_KEY));
    expect(sealed.keyVersion).toBe(1);
    expect(sealed.ciphertext).not.toContain(CODE);
    expect(atob(sealed.ciphertext)).not.toContain(CODE);
    expect(await decryptAuthCode(sealed, binding, env(HEX_KEY))).toBe(CODE);
  });

  it("uses a fresh IV per encryption", async () => {
    const a = await encryptAuthCode(CODE, binding, env(HEX_KEY));
    const b = await encryptAuthCode(CODE, binding, env(HEX_KEY));
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it("refuses a ciphertext moved to another user or Steam account", async () => {
    const sealed = await encryptAuthCode(CODE, binding, env(HEX_KEY));
    await expect(
      decryptAuthCode(
        sealed,
        { ...binding, userId: "00000000-0000-4000-8000-000000000002" },
        env(HEX_KEY),
      ),
    ).rejects.toMatchObject({ code: "DECRYPT_FAILED" });
    await expect(
      decryptAuthCode(sealed, { ...binding, steamId64: "76561198000000002" }, env(HEX_KEY)),
    ).rejects.toMatchObject({ code: "DECRYPT_FAILED" });
  });

  it("refuses tampered ciphertext and the wrong key", async () => {
    const sealed = await encryptAuthCode(CODE, binding, env(HEX_KEY));
    const bytes = Uint8Array.from(atob(sealed.ciphertext), (c) => c.charCodeAt(0));
    bytes[0] = bytes[0]! ^ 1;
    const tampered = { ...sealed, ciphertext: btoa(String.fromCharCode(...bytes)) };
    await expect(decryptAuthCode(tampered, binding, env(HEX_KEY))).rejects.toBeInstanceOf(
      SteamHistoryCryptoError,
    );
    await expect(decryptAuthCode(sealed, binding, env("22".repeat(32)))).rejects.toMatchObject({
      code: "DECRYPT_FAILED",
    });
  });

  it("fails closed without a valid key (never falls back to clear text)", async () => {
    await expect(encryptAuthCode(CODE, binding, env(undefined))).rejects.toMatchObject({
      code: "KEY_UNAVAILABLE",
    });
    await expect(encryptAuthCode(CODE, binding, env("short"))).rejects.toMatchObject({
      code: "KEY_UNAVAILABLE",
    });
    expect(encryptionKeyReady(env(undefined))).toBe(false);
    expect(encryptionKeyReady(env(HEX_KEY))).toBe(true);
  });

  it("accepts 32-byte keys as hex, base64 and base64url only", () => {
    expect(parseKeyMaterial(HEX_KEY)?.length).toBe(32);
    const b64 = btoa(String.fromCharCode(...new Uint8Array(32).fill(250)));
    expect(parseKeyMaterial(b64)?.length).toBe(32);
    expect(
      parseKeyMaterial(b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""))?.length,
    ).toBe(32);
    expect(parseKeyMaterial(btoa("too short"))).toBeNull();
    expect(parseKeyMaterial("")).toBeNull();
  });

  it("diagnostics say missing / malformed / ok without exposing the key", () => {
    expect(encryptionKeyStatus(env(undefined))).toBe("missing");
    expect(encryptionKeyStatus(env("   "))).toBe("missing");
    expect(encryptionKeyStatus(env("not-a-32-byte-key"))).toBe("malformed");
    expect(encryptionKeyStatus(env(HEX_KEY))).toBe("ok");
  });

  it("the hint reveals only 2 + 2 characters", () => {
    expect(authCodeHint(CODE)).toBe("AB…56");
  });
});
