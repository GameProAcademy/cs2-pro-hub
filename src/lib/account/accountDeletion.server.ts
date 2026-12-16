/**
 * Missão 3 (F2) — runs one permanent-deletion job (SERVER ONLY). Idempotent: every step can
 * be repeated; the job row says where it is.
 *   1. database (account_deletion_prepare): re-checks the blockers, keeps other players'
 *      matches (owner anonymized), removes the account's personal rows;
 *   2. Storage: the account's demos and avatar (and, in erase mode, its RAW evidence chunks);
 *   3. auth: erase → the auth user is deleted (cascade); anonymize → the e-mail is replaced by
 *      a non-routable placeholder and the auth user is banned (immutable forensic ledgers keep
 *      the pseudonymous job rows: see docs/mission3/DATA_RETENTION_AND_DELETION.md);
 *   4. account_deletion_finish: minimized record + audit, or retry later (max 5 attempts).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

async function removePrefix(db: Db, bucket: string, prefix: string): Promise<number> {
  // W3: on the Worker the account's objects live in R2 (same layout).
  const { compatRemovePrefixR2 } = await import("@/lib/storage/storageCompat.server");
  const r2Removed = await compatRemovePrefixR2(bucket, prefix);
  if (r2Removed !== null) return r2Removed;
  let removed = 0;
  // list recursively (folders come back as entries without metadata)
  const walk = async (path: string): Promise<string[]> => {
    const out: string[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await db.storage.from(bucket).list(path, { limit: 1000, offset });
      if (error) throw new Error(`STORAGE_LIST:${bucket}`);
      const rows = (data ?? []) as Array<{ name: string; id: string | null }>;
      for (const r of rows) {
        const full = path ? `${path}/${r.name}` : r.name;
        if (r.id === null) out.push(...(await walk(full)));
        else out.push(full);
      }
      if (rows.length < 1000) break;
    }
    return out;
  };
  const files = await walk(prefix);
  for (let i = 0; i < files.length; i += 100) {
    const batch = files.slice(i, i + 100);
    const { error } = await db.storage.from(bucket).remove(batch);
    if (error) throw new Error(`STORAGE_REMOVE:${bucket}`);
    removed += batch.length;
  }
  return removed;
}

export async function runAccountDeletionJob(
  jobId: string,
): Promise<"done" | "retry" | "skip" | "failed"> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as Db;
  const { data: prep, error } = await db.rpc("account_deletion_prepare", { _job_id: jobId });
  if (error) return "retry";
  const p = prep as {
    skip?: boolean;
    failed?: boolean;
    userId?: string;
    mode?: string;
    uploads?: string[];
  };
  if (p.skip) return "skip";
  if (p.failed) return "failed";
  const userId = p.userId!;
  try {
    await removePrefix(db, "demos", userId);
    await removePrefix(db, "avatars", userId).catch(() => 0);
    if (p.mode === "erase") {
      await removePrefix(db, "cs2-raw-evidence", userId);
      const { error: delError } = await db.auth.admin.deleteUser(userId);
      if (delError && !/not.?found/i.test(String(delError.message ?? "")))
        throw new Error("AUTH_DELETE");
    } else {
      const placeholder = `deleted-${jobId.slice(0, 8)}@deleted.invalid`;
      const { error: updError } = await db.auth.admin.updateUserById(userId, {
        email: placeholder,
        email_confirm: true,
        ban_duration: "876000h",
        user_metadata: {},
      });
      if (updError) throw new Error("AUTH_ANONYMIZE");
      await db.from("profiles").update({ email: placeholder }).eq("id", userId);
    }
    await db.rpc("account_deletion_finish", { _job_id: jobId, _ok: true, _error: null });
    return "done";
  } catch (e) {
    await db.rpc("account_deletion_finish", {
      _job_id: jobId,
      _ok: false,
      _error: (e instanceof Error ? e.message : "ERROR").slice(0, 200),
    });
    return "retry";
  }
}
