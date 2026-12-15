-- Prepara o banco descartável para gerar o que vai para o alvo.
\set ON_ERROR_STOP 1
-- 1. O papel interno do Lovable não pode ser dono de nada; DROP OWNED aqui só revoga os GRANTs.
do $$ begin
  if exists (select 1 from pg_class c join pg_roles r on r.oid = c.relowner where r.rolname = 'sandbox_exec')
     or exists (select 1 from pg_proc p join pg_roles r on r.oid = p.proowner where r.rolname = 'sandbox_exec') then
    raise exception 'SANDBOX_EXEC_OWNS_OBJECTS';
  end if;
end $$;
drop owned by sandbox_exec;
-- 2. Tabelas de passagem para os usuários do Auth (o alvo só aceita INSERT em auth.* pelo postgres).
create table private.mig_auth_users as select * from auth.users;
create table private.mig_auth_identities as select * from auth.identities;
revoke all on private.mig_auth_users, private.mig_auth_identities from public, anon, authenticated, service_role;
alter table private.mig_auth_users enable row level security;
alter table private.mig_auth_identities enable row level security;
select json_build_object('auth_users', (select count(*) from private.mig_auth_users),
  'auth_identities', (select count(*) from private.mig_auth_identities),
  'sandbox_exec_grants_left', (select count(*) from information_schema.role_table_grants where grantee = 'sandbox_exec')
    + (select count(*) from information_schema.role_routine_grants where grantee = 'sandbox_exec'))::text;
