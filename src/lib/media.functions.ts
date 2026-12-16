/**
 * W3 — avatar operations when the app runs on the Worker (objects in R2). In Lovable the client keeps
 * its original Supabase Storage calls (`getMediaBackend()` answers "supabase"), so nothing changes
 * there until the cutover.
 *
 * Same rules as the Storage policies on `avatars` (avatars_*_own): active account; the only object a
 * user writes or deletes is `{uid}/avatar.webp`; a real WebP of at most 200 KB; reading is allowed to
 * the owner or the master admin.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";
import { ownAvatarPath } from "@/lib/security/avatarPath";

export const AVATAR_R2_MAX_BYTES = 200 * 1024;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export const getMediaBackend = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ backend: "r2" | "supabase" }> => {
    const { objectBackend } = await import("@/lib/storage/bindings.server");
    return { backend: objectBackend() };
  },
);

function decodeBase64(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4 !== 0) return null;
  const bin = atob(value);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export const uploadMyAvatar = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        dataBase64: z
          .string()
          .min(16)
          .max(Math.ceil((AVATAR_R2_MAX_BYTES * 4) / 3) + 8),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<{ ok: boolean; path?: string; error?: string }> => {
    const { objectBackend } = await import("@/lib/storage/bindings.server");
    if (objectBackend() !== "r2") return { ok: false, error: "AVATAR_FAILED" };
    const bytes = decodeBase64(data.dataBase64);
    if (!bytes) return { ok: false, error: "AVATAR_FAILED" };
    if (bytes.length > AVATAR_R2_MAX_BYTES) return { ok: false, error: "AVATAR_TOO_LARGE" };
    const { putMedia } = await import("@/lib/storage/media.server");
    const path = ownAvatarPath(context.userId);
    try {
      await putMedia("avatars", path, bytes, "image/webp", AVATAR_R2_MAX_BYTES);
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error && e.message === "MEDIA_TYPE" ? "AVATAR_TYPE" : "AVATAR_FAILED",
      };
    }
    const { error } = await (context.supabase as Db)
      .from("profiles")
      .update({ avatar_url: path })
      .eq("id", context.userId);
    if (error) return { ok: false, error: "AVATAR_FAILED" };
    return { ok: true, path };
  });

export const removeMyAvatar = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<{ ok: boolean }> => {
    const { objectBackend } = await import("@/lib/storage/bindings.server");
    if (objectBackend() !== "r2") return { ok: false };
    const { removeMedia } = await import("@/lib/storage/media.server");
    await removeMedia("avatars", [ownAvatarPath(context.userId)]);
    const { error } = await (context.supabase as Db)
      .from("profiles")
      .update({ avatar_url: null })
      .eq("id", context.userId);
    return { ok: !error };
  });

export const signAvatarUrl = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({ path: z.string().min(1).max(200) })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<{ url: string | null }> => {
    const { objectBackend } = await import("@/lib/storage/bindings.server");
    if (objectBackend() !== "r2") return { url: null };
    const db = context.supabase as Db;
    let allowed = data.path === ownAvatarPath(context.userId);
    if (!allowed && /^[0-9a-f-]{36}\/avatar\.webp$/.test(data.path)) {
      const { data: isMaster } = await db.rpc("is_admin_master", { _user_id: context.userId });
      allowed = isMaster === true;
    }
    if (!allowed) return { url: null };
    const { signedMediaUrl } = await import("@/lib/storage/media.server");
    return { url: await signedMediaUrl("avatars", data.path, 60 * 15) };
  });
