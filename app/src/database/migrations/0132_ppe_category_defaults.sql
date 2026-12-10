INSERT INTO "ppe_categories" ("tenant_id", "name")
SELECT tenants.tenant_id, names.name
FROM (SELECT DISTINCT "tenant_id" FROM "organisations") AS tenants
CROSS JOIN (
  SELECT DISTINCT btrim("name") AS name
  FROM "default_ppe_categories"
  WHERE btrim("name") <> ''
  UNION
  SELECT 'Others'
) AS names
WHERE NOT EXISTS (
  SELECT 1
  FROM "ppe_categories" AS existing
  WHERE existing.tenant_id = tenants.tenant_id
    AND lower(existing.name) = lower(names.name)
);
--> statement-breakpoint
INSERT INTO "ppe_categories" ("tenant_id", "name")
SELECT DISTINCT items.tenant_id, btrim(items.category)
FROM "ppe_catalogue" AS items
WHERE btrim(items.category) <> ''
  AND NOT EXISTS (
    SELECT 1
    FROM "ppe_categories" AS existing
    WHERE existing.tenant_id = items.tenant_id
      AND lower(existing.name) = lower(btrim(items.category))
  );
