ALTER TABLE "work_locations" ADD COLUMN "lototo_required" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "lototo_required" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE TABLE "work_location_lototo_procedures" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_by" uuid,
  "updated_by" uuid,
  "tenant_id" uuid NOT NULL,
  "work_location_id" uuid NOT NULL,
  "lototo_procedure_id" uuid NOT NULL
);--> statement-breakpoint
ALTER TABLE "work_location_lototo_procedures" ADD CONSTRAINT "work_location_lototo_procedures_work_location_id_work_locations_id_fk" FOREIGN KEY ("work_location_id") REFERENCES "public"."work_locations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_location_lototo_procedures" ADD CONSTRAINT "work_location_lototo_procedures_lototo_procedure_id_lototo_procedures_id_fk" FOREIGN KEY ("lototo_procedure_id") REFERENCES "public"."lototo_procedures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "work_location_lototo_procedures_pair_unique" ON "work_location_lototo_procedures" USING btree ("work_location_id","lototo_procedure_id");--> statement-breakpoint
CREATE INDEX "work_location_lototo_procedures_tenant_id_idx" ON "work_location_lototo_procedures" USING btree ("tenant_id");--> statement-breakpoint
CREATE TABLE "asset_lototo_procedures" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_by" uuid,
  "updated_by" uuid,
  "tenant_id" uuid NOT NULL,
  "asset_id" uuid NOT NULL,
  "lototo_procedure_id" uuid NOT NULL
);--> statement-breakpoint
ALTER TABLE "asset_lototo_procedures" ADD CONSTRAINT "asset_lototo_procedures_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_lototo_procedures" ADD CONSTRAINT "asset_lototo_procedures_lototo_procedure_id_lototo_procedures_id_fk" FOREIGN KEY ("lototo_procedure_id") REFERENCES "public"."lototo_procedures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "asset_lototo_procedures_pair_unique" ON "asset_lototo_procedures" USING btree ("asset_id","lototo_procedure_id");--> statement-breakpoint
CREATE INDEX "asset_lototo_procedures_tenant_id_idx" ON "asset_lototo_procedures" USING btree ("tenant_id");
