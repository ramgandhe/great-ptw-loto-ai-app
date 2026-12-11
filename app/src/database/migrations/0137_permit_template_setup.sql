-- Checklist forms are not a saved permit setup. Answers already stored on permits stay in permits.form_responses.
DELETE FROM "permit_templates";

ALTER TABLE "permit_templates" DROP COLUMN "config";
ALTER TABLE "permit_templates" DROP COLUMN "permit_type_ids";
ALTER TABLE "permit_templates" DROP COLUMN "applies_to_all_types";

ALTER TABLE "permit_templates" ADD COLUMN "permit_type_id" uuid REFERENCES "permit_types"("id") ON DELETE RESTRICT;
ALTER TABLE "permit_templates" ADD COLUMN "work_location_id" uuid REFERENCES "work_locations"("id") ON DELETE SET NULL;
ALTER TABLE "permit_templates" ADD COLUMN "asset_id" uuid REFERENCES "assets"("id") ON DELETE SET NULL;
ALTER TABLE "permit_templates" ADD COLUMN "operator_user_id" varchar(128) REFERENCES "tenant_users"("keycloak_user_id") ON DELETE SET NULL;
ALTER TABLE "permit_templates" ALTER COLUMN "code" SET NOT NULL;

CREATE INDEX "permit_templates_permit_type_id_idx" ON "permit_templates" ("permit_type_id");

CREATE TABLE "permit_template_hazards" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_by" uuid,
  "updated_by" uuid,
  "template_id" uuid NOT NULL REFERENCES "permit_templates"("id") ON DELETE CASCADE,
  "hazard_id" uuid NOT NULL REFERENCES "hazard_categories"("id") ON DELETE RESTRICT,
  "sort_order" integer DEFAULT 0 NOT NULL
);
CREATE UNIQUE INDEX "permit_template_hazards_unique" ON "permit_template_hazards" ("template_id", "hazard_id");
CREATE INDEX "permit_template_hazards_template_id_idx" ON "permit_template_hazards" ("template_id");

CREATE TABLE "permit_template_ppe" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_by" uuid,
  "updated_by" uuid,
  "template_id" uuid NOT NULL REFERENCES "permit_templates"("id") ON DELETE CASCADE,
  "ppe_id" uuid NOT NULL REFERENCES "ppe_catalogue"("id") ON DELETE RESTRICT,
  "sort_order" integer DEFAULT 0 NOT NULL
);
CREATE UNIQUE INDEX "permit_template_ppe_unique" ON "permit_template_ppe" ("template_id", "ppe_id");
CREATE INDEX "permit_template_ppe_template_id_idx" ON "permit_template_ppe" ("template_id");

CREATE TABLE "permit_template_lototo" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_by" uuid,
  "updated_by" uuid,
  "template_id" uuid NOT NULL REFERENCES "permit_templates"("id") ON DELETE CASCADE,
  "procedure_id" uuid NOT NULL REFERENCES "lototo_procedures"("id") ON DELETE RESTRICT,
  "sort_order" integer DEFAULT 0 NOT NULL
);
CREATE UNIQUE INDEX "permit_template_lototo_unique" ON "permit_template_lototo" ("template_id", "procedure_id");
CREATE INDEX "permit_template_lototo_template_id_idx" ON "permit_template_lototo" ("template_id");

CREATE TABLE "permit_template_gas_tests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_by" uuid,
  "updated_by" uuid,
  "template_id" uuid NOT NULL REFERENCES "permit_templates"("id") ON DELETE CASCADE,
  "catalogue_id" uuid NOT NULL REFERENCES "gas_testing_catalogue"("id") ON DELETE RESTRICT,
  "sort_order" integer DEFAULT 0 NOT NULL
);
CREATE UNIQUE INDEX "permit_template_gas_tests_unique" ON "permit_template_gas_tests" ("template_id", "catalogue_id");
CREATE INDEX "permit_template_gas_tests_template_id_idx" ON "permit_template_gas_tests" ("template_id");

CREATE TABLE "permit_template_safety_officers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_by" uuid,
  "updated_by" uuid,
  "template_id" uuid NOT NULL REFERENCES "permit_templates"("id") ON DELETE CASCADE,
  "user_id" varchar(128) NOT NULL REFERENCES "tenant_users"("keycloak_user_id") ON DELETE CASCADE,
  "sort_order" integer DEFAULT 0 NOT NULL
);
CREATE UNIQUE INDEX "permit_template_safety_officers_unique" ON "permit_template_safety_officers" ("template_id", "user_id");
CREATE INDEX "permit_template_safety_officers_template_id_idx" ON "permit_template_safety_officers" ("template_id");

CREATE TABLE "permit_template_crew" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_by" uuid,
  "updated_by" uuid,
  "template_id" uuid NOT NULL REFERENCES "permit_templates"("id") ON DELETE CASCADE,
  "user_id" varchar(128) REFERENCES "tenant_users"("keycloak_user_id") ON DELETE CASCADE,
  "name" varchar(255),
  "phone" varchar(32),
  "sort_order" integer DEFAULT 0 NOT NULL,
  CONSTRAINT "permit_template_crew_person_check" CHECK (
    ("user_id" IS NOT NULL AND "name" IS NULL AND "phone" IS NULL)
    OR ("user_id" IS NULL AND "name" IS NOT NULL AND "phone" IS NOT NULL)
  )
);
CREATE INDEX "permit_template_crew_template_id_idx" ON "permit_template_crew" ("template_id");
