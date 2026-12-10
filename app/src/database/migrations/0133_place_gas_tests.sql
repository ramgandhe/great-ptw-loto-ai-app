CREATE TABLE IF NOT EXISTS "place_gas_tests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  "created_by" uuid,
  "updated_by" uuid,
  "tenant_id" uuid NOT NULL,
  "work_location_id" uuid REFERENCES "work_locations"("id") ON DELETE CASCADE,
  "asset_id" uuid REFERENCES "assets"("id") ON DELETE CASCADE,
  "catalogue_id" uuid NOT NULL REFERENCES "gas_testing_catalogue"("id") ON DELETE RESTRICT,
  "parameter" varchar(255) NOT NULL,
  "minimum" double precision,
  "maximum" double precision,
  "removed" boolean DEFAULT false NOT NULL,
  CONSTRAINT "place_gas_tests_one_place_check" CHECK (
    ("work_location_id" IS NOT NULL AND "asset_id" IS NULL)
    OR ("work_location_id" IS NULL AND "asset_id" IS NOT NULL)
  ),
  CONSTRAINT "place_gas_tests_range_pair_check" CHECK (
    ("minimum" IS NULL AND "maximum" IS NULL)
    OR ("minimum" IS NOT NULL AND "maximum" IS NOT NULL)
  ),
  CONSTRAINT "place_gas_tests_removed_check" CHECK (
    "removed" = false OR ("minimum" IS NULL AND "maximum" IS NULL)
  )
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "place_gas_tests_location_parameter_unique"
  ON "place_gas_tests" ("tenant_id", "work_location_id", lower("parameter"))
  WHERE "work_location_id" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "place_gas_tests_asset_parameter_unique"
  ON "place_gas_tests" ("tenant_id", "asset_id", lower("parameter"))
  WHERE "asset_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "place_gas_tests_location_idx" ON "place_gas_tests" ("work_location_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "place_gas_tests_asset_idx" ON "place_gas_tests" ("asset_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "place_gas_tests_catalogue_idx" ON "place_gas_tests" ("catalogue_id");
--> statement-breakpoint
INSERT INTO "place_gas_tests" ("tenant_id", "work_location_id", "catalogue_id", "parameter", "created_by", "updated_by")
SELECT "tenant_id", "work_location_id", "id", "parameter", "created_by", "updated_by"
FROM "gas_testing_catalogue"
WHERE "work_location_id" IS NOT NULL;
--> statement-breakpoint
INSERT INTO "place_gas_tests" ("tenant_id", "asset_id", "catalogue_id", "parameter", "created_by", "updated_by")
SELECT "tenant_id", "asset_id", "id", "parameter", "created_by", "updated_by"
FROM "gas_testing_catalogue"
WHERE "asset_id" IS NOT NULL AND "work_location_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "gas_testing_catalogue" DROP CONSTRAINT IF EXISTS "gas_testing_catalogue_target_check";
--> statement-breakpoint
DROP INDEX IF EXISTS "gas_testing_catalogue_tenant_ws_parameter_unique";
--> statement-breakpoint
DROP INDEX IF EXISTS "gas_testing_catalogue_tenant_location_parameter_unique";
--> statement-breakpoint
DROP INDEX IF EXISTS "gas_testing_catalogue_tenant_asset_parameter_unique";
--> statement-breakpoint
DROP INDEX IF EXISTS "gas_testing_catalogue_workstation_id_idx";
--> statement-breakpoint
DROP INDEX IF EXISTS "gas_testing_catalogue_work_location_id_idx";
--> statement-breakpoint
DROP INDEX IF EXISTS "gas_testing_catalogue_asset_id_idx";
--> statement-breakpoint
ALTER TABLE "gas_testing_catalogue" DROP COLUMN IF EXISTS "workstation_id";
--> statement-breakpoint
ALTER TABLE "gas_testing_catalogue" DROP COLUMN IF EXISTS "work_location_id";
--> statement-breakpoint
ALTER TABLE "gas_testing_catalogue" DROP COLUMN IF EXISTS "asset_id";
