ALTER TABLE "lototo_tenant_options"
  ADD COLUMN "execution_mode" varchar(16) DEFAULT 'standard' NOT NULL;

ALTER TABLE "isolation_certificates"
  ADD COLUMN "execution_mode" varchar(16);

ALTER TABLE "isolation_certificate_points"
  ADD COLUMN "restore_note" text;
