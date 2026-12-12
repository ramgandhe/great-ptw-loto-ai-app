-- A template can name several assets at its work location. A single asset already stored moves onto that list.

CREATE TABLE "permit_template_assets" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_by" uuid,
  "updated_by" uuid,
  "template_id" uuid NOT NULL REFERENCES "permit_templates"("id") ON DELETE CASCADE,
  "asset_id" uuid NOT NULL REFERENCES "assets"("id") ON DELETE CASCADE,
  "sort_order" integer DEFAULT 0 NOT NULL
);
CREATE UNIQUE INDEX "permit_template_assets_unique" ON "permit_template_assets" ("template_id", "asset_id");
CREATE INDEX "permit_template_assets_template_id_idx" ON "permit_template_assets" ("template_id");

INSERT INTO "permit_template_assets" ("template_id", "asset_id", "sort_order")
SELECT "id", "asset_id", 0 FROM "permit_templates" WHERE "asset_id" IS NOT NULL;

ALTER TABLE "permit_templates" DROP COLUMN "asset_id";
