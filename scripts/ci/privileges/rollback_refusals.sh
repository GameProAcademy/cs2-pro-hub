#!/usr/bin/env bash
# The rollback must stop, and change nothing, when the database is not as the migration left it.
# Needs a DISPOSABLE local database with the migration applied. Each case changes it on purpose, runs the real file,
# compares every right and policy before and after, and undoes the change.
# usage: rollback_refusals.sh <url of postgres> <url of a superuser>     output: one table row per case
set -uo pipefail
cd "$(dirname "$0")/../../.."
DB=$1; ADMIN=$2; R=docs/database/api-role-privileges/rollback.sql; bad=0; n=0
case "$DB$ADMIN" in *@127.0.0.1:*@127.0.0.1:*|*host=/tmp/*host=/tmp/*) ;; *) echo "local database only"; exit 2 ;; esac
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
admin() { psql "$ADMIN" -X -q -At -v ON_ERROR_STOP=1 "$@"; }
# rights are sorted: giving a right back changes only the order in which PostgreSQL stores them
acl() { echo "(select string_agg(a.grantor||'>'||a.grantee||':'||a.privilege_type||a.is_grantable,',' order by a.grantee,a.privilege_type) from aclexplode($1) a)"; }
state() { admin -c "select 'rel',c.oid::regclass,c.relowner,c.relrowsecurity,c.relforcerowsecurity,$(acl c.relacl) from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p','v','m','f','S') and n.nspname !~ '^pg_' order by 2" \
  -c "select 'col',attrelid::regclass,attname,atttypid::regtype,$(acl attacl) from pg_attribute where attrelid in (select oid from pg_class where relnamespace='public'::regnamespace and relkind='r') and attnum>0 and not attisdropped order by 2,3" \
  -c "select 'default',defaclrole,defaclnamespace,defaclobjtype,$(acl defaclacl) from pg_default_acl order by 2,3,4" \
  -c "select 'policy',polrelid::regclass,polname,pg_get_expr(polqual,polrelid),pg_get_expr(polwithcheck,polrelid) from pg_policy order by 2,3" \
  -c "select 'trigger',evtname from pg_event_trigger order by 2"; }
row() { echo "| $1 | $2 | $3 |"; n=$((n + 1)); [ "$2" = PASS ] || bad=$((bad + 1)); }
# name, expected text, change, undo, [url]
refuse() {
  local s=PASS
  admin -c "$3" > "$T/make" 2>&1 || { row "$1" FAIL "could not create the case: $(tail -1 "$T/make")"; return; }
  state > "$T/a"; [ -n "$3" ] && cmp -s "$T/start" "$T/a" && s=FAIL   # the case must be a real change
  psql "${5:-$DB}" -X -q -v ON_ERROR_STOP=1 -f $R > "$T/out" 2>&1 && s=FAIL
  grep -qF "$2" "$T/out" || s=FAIL
  state > "$T/b"; cmp -s "$T/a" "$T/b" || s=FAIL
  [ -z "$4" ] || admin -c "$4" > "$T/undo" 2>&1 || s=FAIL
  state > "$T/c"; cmp -s "$T/start" "$T/c" || { s=FAIL; echo "the case was not undone" >> "$T/out"; }
  row "$1" $s "\`$(grep -m1 ERROR "$T/out" | sed -E 's/.*(ROLLBACK_[A-Z]+: )(nothing was changed\. The database is not as the migration left it: )?/\1/; s/^psql[^ ]* //; s/\|/;/g' | cut -c1-190)\`"
}
state > "$T/start"
RF=ROLLBACK_REFUSED; P=public; E=$P.gamepro_entitlements
refuse "A table no longer exists" "death_feedback does not exist" "alter table $P.death_feedback rename to death_feedback_old" "alter table $P.death_feedback_old rename to death_feedback"
refuse "A column was added" "match_trajectories has other columns" "alter table $P.match_trajectories add column zz int" "alter table $P.match_trajectories drop column zz"
refuse "A column changed type" "match_trajectories has other columns" "alter table $P.match_trajectories alter column step_ticks type bigint" "alter table $P.match_trajectories alter column step_ticks type integer"
refuse "RLS is off" "gamepro_entitlements: RLS is not as expected" "alter table $E disable row level security" "alter table $E enable row level security"
refuse "RLS was made stricter (FORCE)" "gamepro_entitlements: RLS is not as expected" "alter table $E force row level security" "alter table $E no force row level security"
refuse "Another owner" "player_goal_notes belongs to supabase_admin" "alter table $P.player_goal_notes owner to supabase_admin" "alter table $P.player_goal_notes owner to postgres"
G="set role postgres;"
refuse "A later change gave a right to a user role" "match_trajectories authenticated has [INSERT,SELECT], expected [SELECT]" "$G grant insert on $P.match_trajectories to authenticated" "$G revoke insert on $P.match_trajectories from authenticated"
refuse "A later change took a right away" "gamepro_entitlements anon has [nothing], expected [SELECT]" "$G revoke select on $E from anon" "$G grant select on $E to anon"
refuse "Everybody received a right" "death_feedback PUBLIC has [SELECT], expected [nothing]" "$G grant select on $P.death_feedback to public" "$G revoke select on $P.death_feedback from public"
refuse "Another role received a right" "round_trajectories pg_monitor has [SELECT], expected [nothing]" "$G grant select on $P.round_trajectories to pg_monitor" "$G revoke select on $P.round_trajectories from pg_monitor"
refuse "service_role lost a right" "gamepro_entitlements service_role has" "$G revoke delete on $E from service_role" "$G grant delete on $E to service_role"
refuse "A right that can be passed on" "SELECT WITH GRANT OPTION" "$G grant select on $P.match_trajectories to authenticated with grant option" "$G revoke grant option for select on $P.match_trajectories from authenticated"
refuse "A right on a single column" "player_goal_notes has rights on single columns: note" "$G grant select (note) on $P.player_goal_notes to anon" "$G revoke select (note) on $P.player_goal_notes from anon"
refuse "One of the removed rights is already back" "player_goal_notes authenticated has [DELETE,INSERT,SELECT,TRUNCATE,UPDATE]" "$G grant truncate on $P.player_goal_notes to authenticated" "$G revoke truncate on $P.player_goal_notes from authenticated"
D="alter default privileges for role postgres in schema public"
refuse "New tables got their own default rights" "default rights on new tables are [authenticated: SELECT;" "$D grant select on tables to authenticated" "$D revoke select on tables from authenticated"
refuse "service_role lost a default right" "default rights on new tables are" "$D revoke truncate on tables from service_role" "$D grant truncate on tables to service_role"
refuse "A default right for every schema" "in every schema" "alter default privileges for role postgres grant select on tables to authenticated" "alter default privileges for role postgres revoke select on tables from authenticated"
refuse "Run by another role" "run as postgres, not supabase_admin" "" "" "$ADMIN"

# somebody else is changing the same table and has not finished
W() { # name, end of the other transaction, expected text
  local s=PASS
  { echo "set role postgres; begin; grant insert on public.death_feedback to anon;"; sleep "$4"; echo "$2;"; } | admin > /dev/null 2>&1 & local w=$!
  sleep 1; psql "$DB" -X -q -v ON_ERROR_STOP=1 -f $R > "$T/out" 2>&1 && s=FAIL; wait $w
  grep -qE "$3" "$T/out" || s=FAIL
  admin -c "set role postgres; revoke insert on public.death_feedback from anon"
  state > "$T/c"; cmp -s "$T/start" "$T/c" || s=FAIL
  row "$1" $s "\`$(grep -m1 ERROR "$T/out" | sed -E 's/^psql[^ ]* //' | cut -c1-190)\`"; }
W "Another session changes the same table and takes long" rollback "lock timeout" 6
W "Another session changes the same table and commits first" commit "tuple concurrently updated|ROLLBACK_(REFUSED|UNDONE)" 2

# failures after the grants already ran inside the transaction
trigger() { echo "create function public.zz_t() returns event_trigger language plpgsql security definer as \$t\$ begin $1 end \$t\$; create event trigger zz_t on ddl_command_end when tag in ('ALTER DEFAULT PRIVILEGES') execute function public.zz_t()"; }
U="drop event trigger zz_t; drop function public.zz_t()"
refuse "Failure in the last command: the grants are undone" "forced failure" "$(trigger "raise exception 'forced failure';")" "$U"
refuse "Something else changes at the same time" "ROLLBACK_UNDONE: something else changed" "$(trigger "alter table public.matches force row level security;")" "$U"
refuse "The result is not the state before the migration" "ROLLBACK_UNDONE: unexpected rights" "$(trigger "revoke select on public.gamepro_entitlements from anon;")" "$U"

# it goes ahead once, and only once
s=PASS; psql "$DB" -X -q -v ON_ERROR_STOP=1 -f $R > "$T/out" 2>&1 || s=FAIL; state > "$T/open"
row "From the expected state it goes ahead" $s "$(diff "$T/start" "$T/open" | grep -c '^>') objects opened again"
s=PASS; psql "$DB" -X -q -v ON_ERROR_STOP=1 -f $R > "$T/out" 2>&1 && s=FAIL; grep -q $RF "$T/out" || s=FAIL; state > "$T/b"; cmp -s "$T/open" "$T/b" || s=FAIL
row "A second time, or without the migration, it refuses" $s "\`$RF\`"
psql "$DB" -X -q -v ON_ERROR_STOP=1 -f supabase/migrations/20261224200000_api_roles_least_privilege.sql > "$T/out" 2>&1; state > "$T/c"
row "Migration applied again: same state as at the start" "$(cmp -s "$T/start" "$T/c" && echo PASS || echo FAIL)" ""
echo "$n cases, $bad failed" >&2; [ "$bad" = 0 ]
