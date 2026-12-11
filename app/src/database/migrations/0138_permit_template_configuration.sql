-- A template stores the same hazard, PPE, LOTOTO and gas choices as a permit.

ALTER TABLE "permit_template_hazards" ALTER COLUMN "hazard_id" DROP NOT NULL;
ALTER TABLE "permit_template_hazards" ADD COLUMN "custom_key" uuid;
ALTER TABLE "permit_template_hazards" ADD COLUMN "custom_name" varchar(255);
ALTER TABLE "permit_template_hazards" ADD COLUMN "custom_description" text;
ALTER TABLE "permit_template_hazards" ADD COLUMN "extra_consequences" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "permit_template_hazards" ADD COLUMN "extra_risks" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "permit_template_hazards" ADD COLUMN "extra_controls" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "permit_template_hazards" ADD COLUMN "omitted_consequences" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "permit_template_hazards" ADD COLUMN "omitted_risks" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "permit_template_hazards" ADD COLUMN "omitted_controls" jsonb DEFAULT '[]'::jsonb NOT NULL;
DROP INDEX "permit_template_hazards_unique";
CREATE UNIQUE INDEX "permit_template_hazards_unique" ON "permit_template_hazards" ("template_id", "hazard_id") WHERE "hazard_id" IS NOT NULL;
CREATE UNIQUE INDEX "permit_template_hazards_custom_key_unique" ON "permit_template_hazards" ("template_id", "custom_key") WHERE "custom_key" IS NOT NULL;
ALTER TABLE "permit_template_hazards" ADD CONSTRAINT "permit_template_hazards_item_check" CHECK ("hazard_id" IS NOT NULL OR "custom_name" IS NOT NULL);

ALTER TABLE "permit_template_ppe" ADD COLUMN "quantity" integer DEFAULT 1 NOT NULL;

ALTER TABLE "permit_template_lototo" ADD COLUMN "certificate_id" uuid;
ALTER TABLE "permit_template_lototo" ADD COLUMN "isolation_title" varchar(255);
ALTER TABLE "permit_template_lototo" ADD CONSTRAINT "permit_template_lototo_certificate_id_fk" FOREIGN KEY ("certificate_id") REFERENCES "isolation_certificates"("id") ON DELETE SET NULL;
ALTER TABLE "permit_template_lototo" ADD COLUMN "crew_user_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;

ALTER TABLE "permit_template_gas_tests" ALTER COLUMN "catalogue_id" DROP NOT NULL;
ALTER TABLE "permit_template_gas_tests" ADD COLUMN "parameter" varchar(255);
ALTER TABLE "permit_template_gas_tests" ADD COLUMN "unit" varchar(32);
ALTER TABLE "permit_template_gas_tests" ADD COLUMN "minimum" double precision;
ALTER TABLE "permit_template_gas_tests" ADD COLUMN "maximum" double precision;
ALTER TABLE "permit_template_gas_tests" ADD COLUMN "removed_reason" text;
DROP INDEX "permit_template_gas_tests_unique";
CREATE UNIQUE INDEX "permit_template_gas_tests_unique" ON "permit_template_gas_tests" ("template_id", "catalogue_id") WHERE "catalogue_id" IS NOT NULL;
ALTER TABLE "permit_template_gas_tests" ADD CONSTRAINT "permit_template_gas_tests_item_check" CHECK (
  "catalogue_id" IS NOT NULL OR ("parameter" IS NOT NULL AND "unit" IS NOT NULL AND "minimum" IS NOT NULL AND "maximum" IS NOT NULL)
);
