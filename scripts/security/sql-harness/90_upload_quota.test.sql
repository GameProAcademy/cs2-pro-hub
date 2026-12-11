-- Phase 6 (G1) — per-player upload reservation limits (pgTAP). Rolled back.
\set ON_ERROR_STOP on
\set A '''aaaaaaaa-0000-4000-8000-00000000000a'''
\set B '''bbbbbbbb-0000-4000-8000-00000000000b'''

BEGIN;
SELECT plan(8);
DELETE FROM public.uploads;

-- 5 open uploads are fine, the 6th is refused
INSERT INTO public.uploads (user_id) SELECT :A FROM generate_series(1, 5);
SELECT throws_ok($$ INSERT INTO public.uploads (user_id) VALUES ('aaaaaaaa-0000-4000-8000-00000000000a') $$, 'P0001', 'UPLOAD_CONCURRENCY_LIMIT', 'a 6th open upload is refused');
SELECT lives_ok($$ INSERT INTO public.uploads (user_id) VALUES ('bbbbbbbb-0000-4000-8000-00000000000b') $$, 'another player is not affected');
-- finished uploads do not count as open; abandoned pending ones (> 6 h) neither
UPDATE public.uploads SET status = 'processed' WHERE user_id = :A;
SELECT lives_ok($$ INSERT INTO public.uploads (user_id) VALUES ('aaaaaaaa-0000-4000-8000-00000000000a') $$, 'after processing, new uploads are accepted');
UPDATE public.uploads SET created_at = now() - interval '7 hours' WHERE user_id = :A AND status = 'pending';
INSERT INTO public.uploads (user_id, status, created_at) SELECT :A, 'pending', now() - interval '7 hours' FROM generate_series(1, 4);
SELECT lives_ok($$ INSERT INTO public.uploads (user_id) VALUES ('aaaaaaaa-0000-4000-8000-00000000000a') $$, 'abandoned pending uploads stop counting after 6 h');

-- 20 per hour
DELETE FROM public.uploads WHERE user_id = :A;
INSERT INTO public.uploads (user_id, status, created_at) SELECT :A, 'processed', now() - interval '10 minutes' FROM generate_series(1, 20);
SELECT throws_ok($$ INSERT INTO public.uploads (user_id) VALUES ('aaaaaaaa-0000-4000-8000-00000000000a') $$, 'P0001', 'UPLOAD_RATE_LIMITED', '21st reservation in an hour refused');
-- 60 per day
DELETE FROM public.uploads WHERE user_id = :A;
INSERT INTO public.uploads (user_id, status, created_at) SELECT :A, 'processed', now() - interval '3 hours' FROM generate_series(1, 60);
SELECT throws_ok($$ INSERT INTO public.uploads (user_id) VALUES ('aaaaaaaa-0000-4000-8000-00000000000a') $$, 'P0001', 'UPLOAD_RATE_LIMITED', '61st reservation in a day refused');
DELETE FROM public.uploads WHERE user_id = :A;
INSERT INTO public.uploads (user_id, status, created_at) SELECT :A, 'processed', now() - interval '25 hours' FROM generate_series(1, 60);
SELECT lives_ok($$ INSERT INTO public.uploads (user_id) VALUES ('aaaaaaaa-0000-4000-8000-00000000000a') $$, 'older than a day does not count');
-- the player cannot drop the trigger or call the guard
SELECT public.test_as(:A, '5e55a000-0000-4000-8000-00000000000a');
SELECT throws_ok($$ SELECT public.uploads_quota_guard() $$, NULL, NULL, 'the guard is not callable');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
