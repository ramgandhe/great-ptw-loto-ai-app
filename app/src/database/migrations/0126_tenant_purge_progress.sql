ALTER TABLE "organisations"
  ADD COLUMN IF NOT EXISTS "purge_progress" jsonb;
