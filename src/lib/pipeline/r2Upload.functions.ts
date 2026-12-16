/**
 * W3 — server functions of the chunked R2 demo upload. Every call re-checks: active upload access,
 * the caller owns `{uid}/{upload_id}.dem`, the `uploads` row is the caller's and still `pending`.
 * The `.dem` bytes go straight from the request into R2 (never into the database).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireUploadAccess } from "@/lib/security/requireActiveAccount";

const mpu = z
  .string()
  .min(8)
  .max(512)
  .regex(/^[A-Za-z0-9._~+/=-]+$/);
const pathSchema = z.string().min(10).max(120);

async function context(storagePath: string, userId: string) {
  const { objectBackend, r2Bucket } = await import("@/lib/storage/bindings.server");
  if (objectBackend() !== "r2") return null;
  const { parseOwnedPath, assertPendingRow } = await import("@/lib/pipeline/r2Upload.server");
  const { uploadId } = parseOwnedPath(storagePath, userId);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("uploads")
    .select("id, user_id, storage_path, file_size, status")
    .eq("id", uploadId)
    .maybeSingle();
  const fileSize = assertPendingRow(data as never, userId, storagePath);
  return { bucket: r2Bucket("DEMOS")!, fileSize };
}

async function errorCode(e: unknown): Promise<string> {
  const { uploadErrorCode } = await import("@/lib/pipeline/r2Upload.server");
  return uploadErrorCode(e);
}

export const getDemoTransport = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ transport: "r2-multipart" | "supabase-tus"; partSize: number }> => {
    const { objectBackend } = await import("@/lib/storage/bindings.server");
    const { DEMO_PART_SIZE } = await import("@/lib/pipeline/r2Upload.server");
    return {
      transport: objectBackend() === "r2" ? "r2-multipart" : "supabase-tus",
      partSize: DEMO_PART_SIZE,
    };
  },
);

export const demoUploadStart = createServerFn({ method: "POST" })
  .middleware([requireUploadAccess])
  .inputValidator((input: unknown) => z.object({ storagePath: pathSchema }).strict().parse(input))
  .handler(async ({ context: ctx, data }) => {
    try {
      const c = await context(data.storagePath, ctx.userId);
      if (!c) return { ok: false as const, error: "STORAGE_ERROR" };
      const { startMultipart } = await import("@/lib/pipeline/r2Upload.server");
      return {
        ok: true as const,
        ...(await startMultipart(c.bucket, data.storagePath, c.fileSize)),
      };
    } catch (e) {
      return { ok: false as const, error: await errorCode(e) };
    }
  });

export const demoUploadPart = createServerFn({ method: "POST" })
  .middleware([requireUploadAccess])
  .inputValidator((input: unknown) => {
    if (!(input instanceof FormData)) throw new Error("FORM_DATA_REQUIRED");
    const chunk = input.get("chunk");
    if (!(chunk instanceof Blob)) throw new Error("CHUNK_REQUIRED");
    return {
      ...z
        .object({
          storagePath: pathSchema,
          mpuId: mpu,
          partNumber: z.coerce.number().int().min(1).max(10000),
        })
        .strict()
        .parse({
          storagePath: input.get("storagePath"),
          mpuId: input.get("mpuId"),
          partNumber: input.get("partNumber"),
        }),
      chunk,
    };
  })
  .handler(async ({ context: ctx, data }) => {
    try {
      const c = await context(data.storagePath, ctx.userId);
      if (!c) return { ok: false as const, error: "STORAGE_ERROR" };
      const { uploadPart } = await import("@/lib/pipeline/r2Upload.server");
      const bytes = new Uint8Array(await data.chunk.arrayBuffer());
      const part = await uploadPart(
        c.bucket,
        data.storagePath,
        data.mpuId,
        c.fileSize,
        data.partNumber,
        bytes,
      );
      return { ok: true as const, partNumber: part.partNumber, etag: part.etag };
    } catch (e) {
      return { ok: false as const, error: await errorCode(e) };
    }
  });

export const demoUploadComplete = createServerFn({ method: "POST" })
  .middleware([requireUploadAccess])
  .inputValidator((input: unknown) =>
    z
      .object({
        storagePath: pathSchema,
        mpuId: mpu,
        parts: z
          .array(
            z
              .object({
                partNumber: z.number().int().min(1).max(10000),
                etag: z.string().min(1).max(200),
              })
              .strict(),
          )
          .min(1)
          .max(10000),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ context: ctx, data }) => {
    try {
      const c = await context(data.storagePath, ctx.userId);
      if (!c) return { ok: false as const, error: "STORAGE_ERROR" };
      const { completeMultipart } = await import("@/lib/pipeline/r2Upload.server");
      const done = await completeMultipart(
        c.bucket,
        data.storagePath,
        data.mpuId,
        c.fileSize,
        data.parts,
      );
      return { ok: true as const, size: done.size };
    } catch (e) {
      return { ok: false as const, error: await errorCode(e) };
    }
  });

export const demoUploadAbort = createServerFn({ method: "POST" })
  .middleware([requireUploadAccess])
  .inputValidator((input: unknown) =>
    z.object({ storagePath: pathSchema, mpuId: mpu }).strict().parse(input),
  )
  .handler(async ({ context: ctx, data }) => {
    try {
      const c = await context(data.storagePath, ctx.userId);
      if (!c) return { ok: false as const };
      const { abortMultipart } = await import("@/lib/pipeline/r2Upload.server");
      await abortMultipart(c.bucket, data.storagePath, data.mpuId);
      return { ok: true as const };
    } catch {
      return { ok: false as const };
    }
  });
