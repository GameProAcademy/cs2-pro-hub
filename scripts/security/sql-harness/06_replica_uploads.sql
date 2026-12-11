-- Columns of public.uploads read by the upload quota trigger (20261211150000).
DO $$ BEGIN
  CREATE TYPE public.upload_status AS ENUM ('pending', 'processing', 'processed', 'failed', 'cancel_requested', 'cancelled', 'blocked_raw_audit');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE public.uploads ADD COLUMN IF NOT EXISTS status public.upload_status NOT NULL DEFAULT 'pending';
ALTER TABLE public.uploads ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
