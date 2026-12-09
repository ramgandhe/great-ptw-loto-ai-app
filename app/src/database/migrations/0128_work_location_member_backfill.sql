DELETE FROM "work_location_members" m
USING "tenant_users" tu
WHERE tu."tenant_id" = m."tenant_id"
  AND tu."keycloak_user_id" = m."user_id"
  AND (
    tu."role" IN ('tenant-owner', 'tenant-admin', 'org-admin', 'platform-admin')
    OR tu."roles" && ARRAY['tenant-owner', 'tenant-admin', 'org-admin', 'platform-admin']::varchar[]
  );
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
  wl."id",
  tu."keycloak_user_id",
  tu."created_by",
  tu."updated_by"
FROM "tenant_users" tu
INNER JOIN "work_locations" wl
  ON wl."tenant_id" = tu."tenant_id"
 AND wl."status" <> 'archived'
 AND wl."status" = CASE
   WHEN EXISTS (
     SELECT 1
     FROM "work_locations" active
     WHERE active."tenant_id" = tu."tenant_id"
       AND active."status" = 'active'
   ) THEN 'active'
   ELSE wl."status"
 END
WHERE tu."status" <> 'archived'
  AND NOT (
    tu."role" IN ('tenant-owner', 'tenant-admin', 'org-admin', 'platform-admin')
    OR tu."roles" && ARRAY['tenant-owner', 'tenant-admin', 'org-admin', 'platform-admin']::varchar[]
  )
  AND NOT EXISTS (
    SELECT 1
    FROM "work_location_members" m
    WHERE m."tenant_id" = tu."tenant_id"
      AND m."user_id" = tu."keycloak_user_id"
  )
ON CONFLICT ("work_location_id", "user_id") DO NOTHING;
