-- Security Hardening 1.0 — storage ownership, avatar path, role / board / nickname disclosure,
-- campaign reads, e-mail invitation limits (pgTAP). Positive and negative case for every rule.
\set ON_ERROR_STOP on
\set A '''aaaaaaaa-0000-4000-8000-00000000000a'''
\set SA '''5e55a000-0000-4000-8000-00000000000a'''
\set B '''bbbbbbbb-0000-4000-8000-00000000000b'''
\set SB '''5e55b000-0000-4000-8000-00000000000b'''
\set M '''cccccccc-0000-4000-8000-00000000000c'''
\set SM '''5e55c000-0000-4000-8000-00000000000c'''
\set S '''dddddddd-0000-4000-8000-00000000000d'''
\set SS '''5e55d000-0000-4000-8000-00000000000d'''
\set T1 '''7ea70000-0000-4000-8000-000000000001'''
\set BOARD '''b0a40000-0000-4000-8000-000000000001'''

BEGIN;
SELECT plan(31);

-- ── avatars storage (A = caller) ──
SELECT public.test_as(:A, :SA);
SELECT lives_ok($$ INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('avatars', 'aaaaaaaa-0000-4000-8000-00000000000a/avatar.webp', 'aaaaaaaa-0000-4000-8000-00000000000a') $$,
  'A uploads its own avatar');
SELECT throws_ok($$ INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('avatars', 'bbbbbbbb-0000-4000-8000-00000000000b/avatar.webp', 'aaaaaaaa-0000-4000-8000-00000000000a') $$,
  '42501', NULL, 'A cannot upload into B''s avatar path');
SELECT throws_ok($$ INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('avatars', 'aaaaaaaa-0000-4000-8000-00000000000a/avatar.webp.bak', 'aaaaaaaa-0000-4000-8000-00000000000a') $$,
  '42501', NULL, 'A cannot create any other file name in its folder');
SELECT throws_ok($$ INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('avatars', 'aaaaaaaa-0000-4000-8000-00000000000a/x/avatar.webp', 'bbbbbbbb-0000-4000-8000-00000000000b') $$,
  '42501', NULL, 'A cannot upload a file owned by B');
RESET ROLE;
INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('avatars', 'bbbbbbbb-0000-4000-8000-00000000000b/avatar.webp', 'bbbbbbbb-0000-4000-8000-00000000000b');
SELECT public.test_as(:A, :SA);
SELECT is((SELECT count(*)::int FROM storage.objects WHERE bucket_id = 'avatars'), 1, 'A sees only its own avatar object');
UPDATE storage.objects SET metadata = '{"mimetype":"image/png"}' WHERE name = 'bbbbbbbb-0000-4000-8000-00000000000b/avatar.webp';
DELETE FROM storage.objects WHERE name = 'bbbbbbbb-0000-4000-8000-00000000000b/avatar.webp';
RESET ROLE;
SELECT is((SELECT metadata FROM storage.objects WHERE name = 'bbbbbbbb-0000-4000-8000-00000000000b/avatar.webp'), NULL::jsonb,
  'A''s UPDATE on B''s avatar changed nothing');
SELECT is((SELECT count(*)::int FROM storage.objects WHERE name = 'bbbbbbbb-0000-4000-8000-00000000000b/avatar.webp'), 1,
  'A''s DELETE on B''s avatar removed nothing');
SELECT public.test_as(:B, :SB);
SELECT lives_ok($$ UPDATE storage.objects SET metadata = '{"mimetype":"image/png"}' WHERE name = 'bbbbbbbb-0000-4000-8000-00000000000b/avatar.webp' $$,
  'B replaces its own avatar');
SELECT throws_ok($$ UPDATE storage.objects SET name = 'aaaaaaaa-0000-4000-8000-00000000000a/avatar.webp' WHERE name = 'bbbbbbbb-0000-4000-8000-00000000000b/avatar.webp' $$,
  '42501', NULL, 'B cannot move its avatar into A''s path');
RESET ROLE;

-- ── profiles.avatar_url ──
SELECT public.test_as(:A, :SA);
SELECT lives_ok($$ UPDATE public.profiles SET avatar_url = 'aaaaaaaa-0000-4000-8000-00000000000a/avatar.webp' WHERE id = 'aaaaaaaa-0000-4000-8000-00000000000a' $$,
  'A points its avatar_url to its own file');
SELECT throws_ok($$ UPDATE public.profiles SET avatar_url = 'bbbbbbbb-0000-4000-8000-00000000000b/avatar.webp' WHERE id = 'aaaaaaaa-0000-4000-8000-00000000000a' $$,
  '23514', NULL, 'A cannot point avatar_url to B''s file');
SELECT throws_ok($$ UPDATE public.profiles SET avatar_url = 'https://evil.example/pixel.png' WHERE id = 'aaaaaaaa-0000-4000-8000-00000000000a' $$,
  '23514', NULL, 'avatar_url cannot be an external URL');
SELECT lives_ok($$ UPDATE public.profiles SET avatar_url = NULL WHERE id = 'aaaaaaaa-0000-4000-8000-00000000000a' $$,
  'A removes its avatar');
RESET ROLE;

-- ── role checks ──
SELECT public.test_as(:A, :SA);
SELECT is(public.is_staff(:M), false, 'player cannot learn that someone else is staff');
SELECT is(public.is_admin_master(:M), false, 'player cannot learn who is the master administrator');
SELECT is(public.has_role(:M::uuid, 'admin_master'::public.app_role), false, 'player cannot test another account''s role');
SELECT is(public.has_role(:A::uuid, 'player'::public.app_role), true, 'player can check its own role');
SELECT is(public.is_staff(:A), false, 'own check stays truthful');
RESET ROLE;
SELECT public.test_as(:M, :SM);
SELECT is(public.is_staff(:M), true, 'master: own staff check');
SELECT is(public.is_staff(:S), true, 'staff may check another account (administration)');
RESET ROLE;
SELECT is(public.is_admin_master(:M), true, 'internal call (no JWT, e.g. triggers/cron) keeps working');
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);
SELECT is(public.is_staff(:S), true, 'service role keeps working');
SELECT set_config('request.jwt.claims', '', true);

-- ── private boards ──
SELECT public.test_as(:A, :SA);
SELECT is(public.team_board_team(:BOARD), NULL::uuid, 'non-member cannot learn a board''s team');
RESET ROLE;
SELECT public.test_as(:B, :SB);
SELECT is(public.team_board_team(:BOARD), :T1::uuid, 'member still gets the board''s team');
RESET ROLE;

-- ── nickname lookup (B is private, A is public) ──
SELECT public.test_as(:A, :SA);
SELECT is((SELECT count(*)::int FROM public.team_lookup_player('PUBB0002')), 0, 'non-inviter cannot read a private nickname');
RESET ROLE;
SELECT public.test_as(:B, :SB);
SELECT is((SELECT nickname FROM public.team_lookup_player('PUBA0001')), 'alpha', 'public profile nickname is returned');
SELECT is((SELECT count(*)::int FROM public.team_lookup_player('PUBB0002')), 1, 'an inviter of an active team can look up a code');
RESET ROLE;

-- ── campaigns: master administrator only ──
SELECT public.test_as(:S, :SS);
SELECT is((SELECT count(*)::int FROM public.notification_campaigns), 0, 'an ''admin'' (not master) cannot read campaigns');
RESET ROLE;
SELECT public.test_as(:M, :SM);
SELECT is((SELECT count(*)::int FROM public.notification_campaigns), 1, 'the master administrator reads campaigns');
RESET ROLE;

-- ── e-mail invitation limits (B owns T1) ──
SELECT public.test_as(:B, :SB);
SELECT lives_ok($$ SELECT public.create_team_invite_token('7ea70000-0000-4000-8000-000000000001', 'email', 'h0', 'e0', 'player') $$,
  'owner sends an e-mail invitation');
SELECT throws_ok($$ SELECT public.create_team_invite_token(t, 'email', 'h'||g, 'e'||g, 'player')
                      FROM (SELECT '7ea70000-0000-4000-8000-000000000001'::uuid t) x, generate_series(1, 10) g $$,
  'P0001', 'TEAM_INVITE_RATE_LIMITED', 'the 11th e-mail invitation in an hour is refused');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
