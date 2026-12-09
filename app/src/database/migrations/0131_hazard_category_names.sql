CREATE TABLE IF NOT EXISTS "hazard_category_names" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  "created_by" uuid,
  "updated_by" uuid,
  "tenant_id" uuid NOT NULL,
  "name" varchar(255) NOT NULL,
  "status" varchar(32) DEFAULT 'active' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "hazard_category_names_tenant_name_unique"
  ON "hazard_category_names" ("tenant_id", lower("name"));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "hazard_category_names_tenant_id_idx"
  ON "hazard_category_names" ("tenant_id");
--> statement-breakpoint
INSERT INTO "hazard_category_names" ("tenant_id", "name")
SELECT tenants.tenant_id, names.name
FROM (SELECT DISTINCT "tenant_id" FROM "organisations") AS tenants
CROSS JOIN (
  SELECT DISTINCT btrim("category") AS name
  FROM "default_hazards"
  WHERE btrim("category") <> ''
  UNION
  SELECT 'Others'
) AS names
WHERE NOT EXISTS (
  SELECT 1
  FROM "hazard_category_names" AS existing
  WHERE existing.tenant_id = tenants.tenant_id
    AND lower(existing.name) = lower(names.name)
);
--> statement-breakpoint
INSERT INTO "hazard_category_names" ("tenant_id", "name")
SELECT DISTINCT hazards.tenant_id, btrim(hazards.category)
FROM "hazard_categories" AS hazards
WHERE btrim(hazards.category) <> ''
  AND NOT EXISTS (
    SELECT 1
    FROM "hazard_category_names" AS existing
    WHERE existing.tenant_id = hazards.tenant_id
      AND lower(existing.name) = lower(btrim(hazards.category))
  );
