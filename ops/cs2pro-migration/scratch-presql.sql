-- Banco descartável do runner: papéis e extensões que o export do Lovable referencia.
-- `sandbox_exec` é um papel interno do Lovable; existe aqui só para o restore aceitar os GRANTs,
-- que são removidos em scratch-prepare.sql antes de qualquer coisa seguir para o alvo.
do $$ declare r text; begin
  foreach r in array array['anon','authenticated','service_role','dashboard_user','sandbox_exec',
    'supabase_auth_admin','supabase_admin','authenticator','supabase_storage_admin','pgbouncer',
    'supabase_realtime_admin','supabase_replication_admin','supabase_read_only_user'] loop
    if not exists (select 1 from pg_roles where rolname = r) then
      execute format('create role %I nologin', r);
    end if;
  end loop;
end $$;
create schema if not exists extensions;
-- pg_restore -n não cria o schema em si.
create schema if not exists auth;
create schema if not exists private;
create schema if not exists supabase_migrations;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;
