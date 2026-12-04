ALTER TABLE "password_reset_tokens"
  ADD COLUMN IF NOT EXISTS "invite_token" varchar(128);
