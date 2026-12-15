#!/usr/bin/env bash
# Migração CS2 PRO: Lovable Cloud -> Supabase próprio `cs2pro` (missão de 15/12/2026).
# Etapas (todas nesta execução, com saída != 0 em qualquer falha):
#   1. hand-off: lê o documento mais recente em R2 backups `migration/handoff/` (gerado pela rota
#      /api/public/storage-transfer-r2 do app; contém uma URL assinada de 15 min do export);
#   2. baixa o export, confere o tamanho declarado e calcula o SHA-256; a URL nunca é logada;
#   3. arquiva o export CIFRADO (age) em R2 `migration/lovable-export/<ts>/` com manifesto;
#   4. restaura num PostgreSQL 17 descartável (scratch) os schemas public/private/auth/
#      supabase_migrations, remove os GRANTs ao papel interno do Lovable (`sandbox_exec`) e copia
#      auth.users/auth.identities para tabelas de passagem em `private`;
#   5. restaura no ALVO (papel temporário `gp_migrator`) public/private/supabase_migrations, sem as
#      FKs para auth (o papel não tem REFERENCES em auth.*; criadas depois pelo `postgres`);
#   6. confere a contagem exata de linhas de cada tabela (scratch x alvo, leitura com o papel
#      `gp_backup_ro`, que ignora RLS) e a quantidade de funções, triggers, policies e índices.
# Proteções: o alvo tem de ser o projeto CONFIRM_TARGET_REF e não pode ter tabelas em `public`.
set -euo pipefail
cd "$(dirname "$0")"
. ./lib.sh

require_env R2GW_URL R2GW_TOKEN AGE_RECIPIENT TARGET_URL COUNT_URL CONFIRM_TARGET_REF

SCHEMAS_SCRATCH=(public private auth supabase_migrations)
SCHEMAS_TARGET="public,private,supabase_migrations"
WORK="$(mktemp -d)"
SCRATCH="$(mktemp -d)"
trap 'pg_ctl -D "$SCRATCH/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK" "$SCRATCH"' EXIT

fail() { # fail <evento> [json]
  log error "$1" "${2:-{\}}"
  exit 1
}

# --- guarda do alvo -----------------------------------------------------------------------------
case "$TARGET_URL" in *"db.${CONFIRM_TARGET_REF}.supabase.co"*) ;; *) fail target_ref_mismatch ;; esac
case "$COUNT_URL" in *"db.${CONFIRM_TARGET_REF}.supabase.co"*) ;; *) fail count_ref_mismatch ;; esac
existing="$(psql -X -At -v ON_ERROR_STOP=1 "$TARGET_URL" -c "select count(*) from pg_tables where schemaname in ('public','private','supabase_migrations')" 2>"$WORK/t.err")" ||
  fail target_unreachable "$(jq -cn --arg e "$(head -c 300 "$WORK/t.err")" '{error:$e}')"
[ "$existing" = 0 ] || fail target_not_empty "$(jq -cn --argjson n "$existing" '{tables:$n}')"

# --- 1-2. hand-off e download -------------------------------------------------------------------
list="$(gw_list "migration/handoff/")" || fail handoff_list_failed
hkey="$(jq -r '[.objects[].key | select(endswith(".json"))] | sort | last // empty' <<<"$list")"
[ -n "$hkey" ] || fail handoff_missing
gw_get "$hkey" "$WORK/handoff.json" || fail handoff_get_failed
jq -e '.format == "gamepro-export-handoff/v1"' "$WORK/handoff.json" >/dev/null || fail handoff_bad_format
exp_at="$(jq -r .expires_at "$WORK/handoff.json")"
[ "$(date -u +%s)" -lt "$(date -u -d "$exp_at" +%s)" ] || fail handoff_expired "$(jq -cn --arg k "$hkey" '{key:$k}')"
want_bytes="$(jq -r .source_bytes "$WORK/handoff.json")"
src_name="$(jq -r .name "$WORK/handoff.json")"
src_bucket="$(jq -r .bucket "$WORK/handoff.json")"
# A URL assinada vai num arquivo de config do curl (fora da linha de comando e dos logs).
umask 077
jq -r '"url = \"" + .signed_url + "\""' "$WORK/handoff.json" >"$WORK/curl.cfg"
code="$(curl -sS -o "$WORK/export.backup" -w '%{http_code}' --retry 3 --retry-all-errors \
  --config "$WORK/curl.cfg" 2>/dev/null)" || code="curl_error"
rm -f "$WORK/curl.cfg"
rm -f "$WORK/handoff.json"
[ "$code" = 200 ] || fail export_download_failed "$(jq -cn --arg c "$code" '{http:$c}')"
got_bytes="$(stat -c %s "$WORK/export.backup")"
[ "$got_bytes" = "$want_bytes" ] || fail export_size_mismatch \
  "$(jq -cn --argjson w "$want_bytes" --argjson g "$got_bytes" '{declared:$w,downloaded:$g}')"
plain_sha="$(sha256sum "$WORK/export.backup" | cut -d' ' -f1)"
pg_restore --list "$WORK/export.backup" >"$WORK/export.toc" || fail export_not_a_dump
src_version="$(sed -n 's/^;[[:space:]]*Dumped from database version:[[:space:]]*//p' "$WORK/export.toc")"
log info export_downloaded "$(jq -cn --arg b "$src_bucket" --arg n "$src_name" --argjson s "$got_bytes" \
  --arg sha "$plain_sha" --arg v "$src_version" '{bucket:$b,name:$n,bytes:$s,sha256:$sha,source_version:$v}')"

# --- 3. arquivo cifrado -------------------------------------------------------------------------
ts="$(date -u +%Y%m%dT%H%M%SZ)"
age -r "$AGE_RECIPIENT" -o "$WORK/export.age" "$WORK/export.backup" || fail encrypt_failed
enc_sha="$(sha256sum "$WORK/export.age" | cut -d' ' -f1)"
split -b "$PART_BYTES" -d -a 3 "$WORK/export.age" "$WORK/part."
parts='[]'
i=0
for p in "$WORK"/part.*; do
  key="migration/lovable-export/$ts/export.backup.age.part$(printf '%03d' "$i")"
  psha="$(gw_put "$p" "$key")" || fail archive_put_failed
  parts="$(jq -c --arg k "$key" --arg s "$psha" '. + [{key:$k,sha256:$s}]' <<<"$parts")"
  i=$((i + 1))
done
rm -f "$WORK"/part.* "$WORK/export.age"
jq -n --arg ts "$ts" --arg b "$src_bucket" --arg n "$src_name" --argjson bytes "$got_bytes" \
  --arg psha "$plain_sha" --arg esha "$enc_sha" --arg v "$src_version" --argjson parts "$parts" \
  '{format:"gamepro-lovable-export-archive/v1", created_at:$ts, source:{bucket:$b,name:$n,bytes:$bytes,
    sha256:$psha, server_version:$v}, encryption:"age X25519", encrypted_sha256:$esha, parts:$parts}' \
  >"$WORK/archive.json"
gw_put "$WORK/archive.json" "migration/lovable-export/$ts/manifest.json" >/dev/null || fail archive_manifest_failed
log info export_archived "$(jq -cn --arg ts "$ts" --argjson n "$i" '{prefix:("migration/lovable-export/"+$ts),parts:$n}')"

# --- 4. scratch ---------------------------------------------------------------------------------
initdb -D "$SCRATCH/data" -U postgres --auth=trust >/dev/null
pg_ctl -D "$SCRATCH/data" -l "$SCRATCH/log" -w \
  -o "-k $SCRATCH -p 55440 -c listen_addresses='' -c fsync=off -c max_locks_per_transaction=1024" start >/dev/null
S=(psql -X -q -At -v ON_ERROR_STOP=1 -h "$SCRATCH" -p 55440 -U postgres)
"${S[@]}" -d postgres -c 'create database scratch' >/dev/null
"${S[@]}" -d scratch -f ./scratch-presql.sql >/dev/null 2>"$WORK/presql.err" ||
  fail scratch_presql_failed "$(jq -cn --arg e "$(head -c 300 "$WORK/presql.err")" '{error:$e}')"
nargs=()
for s in "${SCHEMAS_SCRATCH[@]}"; do nargs+=(-n "$s"); done
pg_restore --no-owner --exit-on-error "${nargs[@]}" -h "$SCRATCH" -p 55440 -U postgres -d scratch \
  "$WORK/export.backup" 2>"$WORK/scratch.err" ||
  fail scratch_restore_failed "$(jq -cn --arg e "$(head -c 800 "$WORK/scratch.err")" '{error:$e}')"
rm -f "$WORK/export.backup"
"${S[@]}" -d scratch -f ./scratch-prepare.sql >"$WORK/prepare.out" 2>"$WORK/prepare.err" ||
  fail scratch_prepare_failed "$(jq -cn --arg e "$(head -c 500 "$WORK/prepare.err")" '{error:$e}')"
log info scratch_ready "$(tail -1 "$WORK/prepare.out")"

# --- 5. alvo ------------------------------------------------------------------------------------
pg_dump -Fc -h "$SCRATCH" -p 55440 -U postgres -n public -n private -n supabase_migrations \
  -f "$WORK/mid.dump" scratch || fail mid_dump_failed
pg_restore --list "$WORK/mid.dump" >"$WORK/mid.toc"
"${S[@]}" -d scratch -c "select n.nspname || ' ' || c.relname || ' ' || k.conname
  from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace
  where k.contype = 'f' and n.nspname in ('public','private','supabase_migrations')
    and k.confrelid::regclass::text like 'auth.%' order by 1" >"$WORK/auth_fks.txt"
# Linha do TOC: "<id>; <oid> <oid> FK CONSTRAINT <schema> <tabela> <constraint> <dono>"
awk 'NR==FNR { key[$1 " " $2 " " $3] = 1; next }
     / FK CONSTRAINT / { if (($6 " " $7 " " $8) in key) { dropped++; next } }
     / SCHEMA - public / { next }
     / COMMENT - SCHEMA public / { next }
     / DEFAULT ACL / { next }   # padrões do papel postgres: o Supabase já os define; conferidos depois
     { print }
     END { print dropped + 0 > "/dev/stderr" }' "$WORK/auth_fks.txt" "$WORK/mid.toc" \
  >"$WORK/target.list" 2>"$WORK/dropped.txt"
want_fks="$(wc -l <"$WORK/auth_fks.txt")"
[ "$(cat "$WORK/dropped.txt")" = "$want_fks" ] || fail auth_fk_filter_mismatch \
  "$(jq -cn --argjson w "$want_fks" --argjson d "$(cat "$WORK/dropped.txt")" '{expected:$w,dropped:$d}')"
if ! pg_restore --no-owner --exit-on-error -L "$WORK/target.list" -d "$TARGET_URL" "$WORK/mid.dump" \
  2>"$WORK/target.err"; then
  fail target_restore_failed "$(jq -cn --arg e "$(grep -v 'no privileges were granted' "$WORK/target.err" | head -c 800)" '{error:$e}')"
fi
log info target_restored "$(jq -cn --argjson f "$want_fks" '{auth_fks_deferred:$f}')"

# --- 6. conferência -----------------------------------------------------------------------------
counts() { # counts <psql args...>
  printf '\\set schemas %s\n%s\n' "$SCHEMAS_TARGET" "$COUNTS_SQL" | "$@"
}
OBJ_SQL="select json_build_object(
  'functions', (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private')),
  'triggers', (select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('public','private')),
  'policies', (select count(*) from pg_policies where schemaname in ('public','private')),
  'indexes', (select count(*) from pg_indexes where schemaname in ('public','private','supabase_migrations')),
  'rls_tables', (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind='r' and c.relrowsecurity and n.nspname in ('public','private')),
  'fks_without_auth', (select count(*) from pg_constraint where contype='f' and connamespace::regnamespace::text in ('public','private') and confrelid::regclass::text not like 'auth.%'))::text"
src_counts="$(counts "${S[@]}" -d scratch)"
dst_counts="$(counts psql -X -q -At -v ON_ERROR_STOP=1 "$COUNT_URL")" || fail target_count_failed
src_obj="$("${S[@]}" -d scratch -c "$OBJ_SQL")"
dst_obj="$(psql -X -q -At -v ON_ERROR_STOP=1 "$COUNT_URL" -c "$OBJ_SQL")" || fail target_objects_failed
diff="$(jq -cn --argjson a "$src_counts" --argjson b "$dst_counts" \
  '[($a + $b | keys[]) as $k | select($a[$k] != $b[$k]) | {table:$k, source:$a[$k], target:$b[$k]}]')"
odiff="$(jq -cn --argjson a "$src_obj" --argjson b "$dst_obj" \
  '[($a | keys[]) as $k | select($a[$k] != $b[$k]) | {object:$k, source:$a[$k], target:$b[$k]}]')"
summary="$(jq -cn --argjson c "$src_counts" --argjson o "$dst_obj" --argjson d "$diff" --argjson od "$odiff" \
  '{tables:($c|length), rows:([$c[]]|add), objects:$o, count_diff:$d, object_diff:$od}')"
if [ "$diff" != "[]" ] || [ "$odiff" != "[]" ]; then
  fail verification_failed "$summary"
fi
log info migration_verified "$summary"
