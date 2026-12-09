CREATE TABLE IF NOT EXISTS "work_location_members" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  "created_by" uuid,
  "updated_by" uuid,
  "tenant_id" uuid NOT NULL,
  "work_location_id" uuid NOT NULL REFERENCES "work_locations"("id") ON DELETE cascade,
  "user_id" varchar(128) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "work_location_members_location_user_unique"
  ON "work_location_members" ("work_location_id", "user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_location_members_tenant_id_idx"
  ON "work_location_members" ("tenant_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_location_members_user_id_idx"
  ON "work_location_members" ("user_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "work_location_safety_officers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  "created_by" uuid,
  "updated_by" uuid,
  "tenant_id" uuid NOT NULL,
  "work_location_id" uuid NOT NULL REFERENCES "work_locations"("id") ON DELETE cascade,
  "user_id" varchar(128) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "work_location_safety_officers_location_user_unique"
  ON "work_location_safety_officers" ("work_location_id", "user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_location_safety_officers_tenant_id_idx"
  ON "work_location_safety_officers" ("tenant_id");
--> statement-breakpoint

INSERT INTO "work_location_members" (
  "tenant_id",
  "work_location_id",
  "user_id",
  "created_by",
  "updated_by"
)
SELECT
  tu."tenant_id",
  tu."work_location_id",
  tu."keycloak_user_id",
  tu."created_by",
  tu."updated_by"
FROM "tenant_users" tu
WHERE tu."work_location_id" IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM "work_locations" w
    WHERE w."id" = tu."work_location_id"
  )
ON CONFLICT ("work_location_id", "user_id") DO NOTHING;
--> statement-breakpoint

INSERT INTO "work_location_members" (
  "tenant_id",
  "work_location_id",
  "user_id",
  "created_by",
  "updated_by"
)
SELECT
  a."tenant_id",
  a."work_location_id",
  a."user_id",
  a."created_by",
  a."updated_by"
FROM "work_location_approvers" a
ON CONFLICT ("work_location_id", "user_id") DO NOTHING;
