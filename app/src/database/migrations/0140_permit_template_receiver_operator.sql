-- A template must name a work location. The receiver may take the operator job. A new isolation name is chosen on the permit, not stored here.

ALTER TABLE "permit_templates" ADD COLUMN "allow_receiver_as_operator" boolean DEFAULT false NOT NULL;

ALTER TABLE "permit_template_lototo" DROP COLUMN "isolation_title";
