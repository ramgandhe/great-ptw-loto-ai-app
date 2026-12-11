ALTER TABLE "permits" ADD COLUMN "emergency_contact_name" varchar(255);
ALTER TABLE "permits" ADD COLUMN "pending_operator_name" varchar(255);
ALTER TABLE "permits" ADD COLUMN "pending_operator_email" varchar(255);

ALTER TABLE "lototo_tenant_options" ADD COLUMN "safety_officer_required" boolean DEFAULT false NOT NULL;

CREATE TABLE "permit_recorded_crew" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_by" uuid,
  "updated_by" uuid,
  "permit_id" uuid NOT NULL REFERENCES "permits"("id") ON DELETE cascade,
  "name" varchar(255) NOT NULL,
  "phone" varchar(32) NOT NULL
);

CREATE INDEX "permit_recorded_crew_permit_id_idx" ON "permit_recorded_crew" ("permit_id");
