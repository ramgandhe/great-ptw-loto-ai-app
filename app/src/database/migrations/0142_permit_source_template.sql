-- A permit remembers the template it was started from. Later edits to that template do not change the permit.

ALTER TABLE "permits" ADD COLUMN "source_permit_template_id" uuid;

ALTER TABLE "permits" ADD COLUMN "template_safety_officer_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;
