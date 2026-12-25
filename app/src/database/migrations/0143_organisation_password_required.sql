-- Owner and Admin confirm their password before changing Organisation settings. On until the owner turns it off.

ALTER TABLE "organisations" ADD COLUMN "organisation_password_required" boolean DEFAULT true NOT NULL;
