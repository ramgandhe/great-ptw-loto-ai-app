import { sql } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { auditColumns } from './base';
import { locations } from './organisation';
import { lototoProcedures } from './lototo-procedure';
import { assets, workLocations } from './place';

export const CHECKLIST_STATUSES = ['draft', 'published'] as const;
export type ChecklistStatus = (typeof CHECKLIST_STATUSES)[number];

export const IMPORT_JOB_STATUSES = [
  'pending',
  'validating',
  'processing',
  'completed',
  'failed',
] as const;
export type ImportJobStatus = (typeof IMPORT_JOB_STATUSES)[number];

export const permitTypes = pgTable(
  'permit_types',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    code: varchar('code', { length: 64 }).notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    description: text('description'),
    color: varchar('color', { length: 7 }),
    defaultAttributes: jsonb('default_attributes').$type<Record<string, unknown>>(),
    isActive: boolean('is_active').notNull().default(true),
    /** Slice J3: when true, multi-day approval cannot turn daily audit OFF. */
    forceDailyRevalidation: boolean('force_daily_revalidation').notNull().default(false),
  },
  (table) => [
    uniqueIndex('permit_types_tenant_code_unique').on(table.tenantId, table.code),
    index('permit_types_tenant_id_idx').on(table.tenantId),
  ],
);

export const ppeCategories = pgTable(
  'ppe_categories',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    name: varchar('name', { length: 128 }).notNull(),
    status: varchar('status', { length: 32 }).notNull().default('active'),
  },
  (table) => [
    uniqueIndex('ppe_categories_tenant_name_unique').on(table.tenantId, table.name),
    index('ppe_categories_tenant_id_idx').on(table.tenantId),
  ],
);

export const ppeCatalogue = pgTable(
  'ppe_catalogue',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    code: varchar('code', { length: 64 }).notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    category: varchar('category', { length: 128 }).notNull(),
    description: text('description'),
    isActive: boolean('is_active').notNull().default(true),
  },
  (table) => [
    uniqueIndex('ppe_catalogue_tenant_code_unique').on(table.tenantId, table.code),
    index('ppe_catalogue_tenant_id_idx').on(table.tenantId),
    index('ppe_catalogue_tenant_category_idx').on(table.tenantId, table.category),
  ],
);

export const workstationCatalogue = pgTable(
  'workstation_catalogue',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    code: varchar('code', { length: 64 }).notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    description: text('description'),
    locationId: uuid('location_id').references(() => locations.id, { onDelete: 'restrict' }),
    isActive: boolean('is_active').notNull().default(true),
  },
  (table) => [
    uniqueIndex('workstation_catalogue_tenant_code_unique').on(table.tenantId, table.code),
    index('workstation_catalogue_tenant_id_idx').on(table.tenantId),
    index('workstation_catalogue_location_id_idx').on(table.locationId),
  ],
);

export const machineryCatalogue = pgTable(
  'machinery_catalogue',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    code: varchar('code', { length: 64 }).notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    description: text('description'),
    workstationId: uuid('workstation_id')
      .notNull()
      .references(() => workstationCatalogue.id, { onDelete: 'restrict' }),
    isActive: boolean('is_active').notNull().default(true),
  },
  (table) => [
    uniqueIndex('machinery_catalogue_tenant_code_unique').on(table.tenantId, table.code),
    index('machinery_catalogue_tenant_id_idx').on(table.tenantId),
    index('machinery_catalogue_workstation_id_idx').on(table.workstationId),
  ],
);

export const gasTestingCatalogue = pgTable(
  'gas_testing_catalogue',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    parameter: varchar('parameter', { length: 255 }).notNull(),
    unit: varchar('unit', { length: 32 }).notNull(),
    minimum: doublePrecision('minimum').notNull(),
    maximum: doublePrecision('maximum').notNull(),
    isActive: boolean('is_active').notNull().default(true),
  },
  (table) => [index('gas_testing_catalogue_tenant_id_idx').on(table.tenantId)],
);

/** A place's own gas choice: a catalogue test, a narrower range, or a removal of an inherited test. */
export const placeGasTests = pgTable(
  'place_gas_tests',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    workLocationId: uuid('work_location_id').references(() => workLocations.id, { onDelete: 'cascade' }),
    assetId: uuid('asset_id').references(() => assets.id, { onDelete: 'cascade' }),
    catalogueId: uuid('catalogue_id')
      .notNull()
      .references(() => gasTestingCatalogue.id, { onDelete: 'restrict' }),
    parameter: varchar('parameter', { length: 255 }).notNull(),
    minimum: doublePrecision('minimum'),
    maximum: doublePrecision('maximum'),
    removed: boolean('removed').notNull().default(false),
  },
  (table) => [
    uniqueIndex('place_gas_tests_location_parameter_unique')
      .on(table.tenantId, table.workLocationId, sql`lower(${table.parameter})`)
      .where(sql`${table.workLocationId} IS NOT NULL`),
    uniqueIndex('place_gas_tests_asset_parameter_unique')
      .on(table.tenantId, table.assetId, sql`lower(${table.parameter})`)
      .where(sql`${table.assetId} IS NOT NULL`),
    index('place_gas_tests_location_idx').on(table.workLocationId),
    index('place_gas_tests_asset_idx').on(table.assetId),
    index('place_gas_tests_catalogue_idx').on(table.catalogueId),
  ],
);

/** Names a hazard can be filed under. The hazard row stores the chosen name. */
export const hazardCategoryNames = pgTable(
  'hazard_category_names',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    status: varchar('status', { length: 32 }).notNull().default('active'),
  },
  (table) => [
    uniqueIndex('hazard_category_names_tenant_name_unique').on(table.tenantId, sql`lower(${table.name})`),
    index('hazard_category_names_tenant_id_idx').on(table.tenantId),
  ],
);

export const hazardCategories = pgTable(
  'hazard_categories',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    code: varchar('code', { length: 64 }).notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    description: text('description'),
    category: varchar('category', { length: 255 }).notNull().default(''),
    severity: varchar('severity', { length: 32 }).notNull().default('medium'),
    consequences: jsonb('consequences').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    risks: jsonb('risks').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    controls: jsonb('controls').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    permitTypeCodes: varchar('permit_type_codes', { length: 16 }).array().notNull().default([]),
    isActive: boolean('is_active').notNull().default(true),
  },
  (table) => [
    uniqueIndex('hazard_categories_tenant_code_unique').on(table.tenantId, table.code),
    index('hazard_categories_tenant_id_idx').on(table.tenantId),
  ],
);

/** PPE linked by catalogue id so a rename of the item keeps the association. */
export const hazardPpe = pgTable(
  'hazard_ppe',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    hazardCategoryId: uuid('hazard_category_id')
      .notNull()
      .references(() => hazardCategories.id, { onDelete: 'cascade' }),
    ppeCatalogueId: uuid('ppe_catalogue_id')
      .notNull()
      .references(() => ppeCatalogue.id, { onDelete: 'cascade' }),
  },
  (table) => [
    uniqueIndex('hazard_ppe_pair_unique').on(table.hazardCategoryId, table.ppeCatalogueId),
    index('hazard_ppe_tenant_id_idx').on(table.tenantId),
  ],
);

export const workLocationHazards = pgTable(
  'work_location_hazards',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    workLocationId: uuid('work_location_id')
      .notNull()
      .references(() => workLocations.id, { onDelete: 'cascade' }),
    hazardCategoryId: uuid('hazard_category_id')
      .notNull()
      .references(() => hazardCategories.id, { onDelete: 'cascade' }),
  },
  (table) => [
    uniqueIndex('work_location_hazards_pair_unique').on(table.workLocationId, table.hazardCategoryId),
    index('work_location_hazards_tenant_id_idx').on(table.tenantId),
  ],
);

export const assetHazards = pgTable(
  'asset_hazards',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    assetId: uuid('asset_id')
      .notNull()
      .references(() => assets.id, { onDelete: 'cascade' }),
    hazardCategoryId: uuid('hazard_category_id')
      .notNull()
      .references(() => hazardCategories.id, { onDelete: 'cascade' }),
  },
  (table) => [
    uniqueIndex('asset_hazards_pair_unique').on(table.assetId, table.hazardCategoryId),
    index('asset_hazards_tenant_id_idx').on(table.tenantId),
  ],
);

export const workLocationLototoProcedures = pgTable(
  'work_location_lototo_procedures',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    workLocationId: uuid('work_location_id')
      .notNull()
      .references(() => workLocations.id, { onDelete: 'cascade' }),
    lototoProcedureId: uuid('lototo_procedure_id')
      .notNull()
      .references(() => lototoProcedures.id, { onDelete: 'cascade' }),
  },
  (table) => [
    uniqueIndex('work_location_lototo_procedures_pair_unique').on(
      table.workLocationId,
      table.lototoProcedureId,
    ),
    index('work_location_lototo_procedures_tenant_id_idx').on(table.tenantId),
  ],
);

export const assetLototoProcedures = pgTable(
  'asset_lototo_procedures',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    assetId: uuid('asset_id')
      .notNull()
      .references(() => assets.id, { onDelete: 'cascade' }),
    lototoProcedureId: uuid('lototo_procedure_id')
      .notNull()
      .references(() => lototoProcedures.id, { onDelete: 'cascade' }),
  },
  (table) => [
    uniqueIndex('asset_lototo_procedures_pair_unique').on(table.assetId, table.lototoProcedureId),
    index('asset_lototo_procedures_tenant_id_idx').on(table.tenantId),
  ],
);

export const safetyChecklists = pgTable(
  'safety_checklists',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    code: varchar('code', { length: 64 }).notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    description: text('description'),
    permitTypeId: uuid('permit_type_id').references(() => permitTypes.id, {
      onDelete: 'set null',
    }),
    status: varchar('status', { length: 32 }).notNull().default('draft'),
    isActive: boolean('is_active').notNull().default(true),
  },
  (table) => [
    uniqueIndex('safety_checklists_tenant_code_unique').on(table.tenantId, table.code),
    index('safety_checklists_tenant_id_idx').on(table.tenantId),
    index('safety_checklists_permit_type_id_idx').on(table.permitTypeId),
  ],
);

export const safetyChecklistItems = pgTable(
  'safety_checklist_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    createdAt: auditColumns.createdAt,
    createdBy: auditColumns.createdBy,
    checklistId: uuid('checklist_id')
      .notNull()
      .references(() => safetyChecklists.id, { onDelete: 'cascade' }),
    sequence: integer('sequence').notNull(),
    description: text('description').notNull(),
    isMandatory: boolean('is_mandatory').notNull().default(false),
  },
  (table) => [
    uniqueIndex('safety_checklist_items_checklist_sequence_unique').on(
      table.checklistId,
      table.sequence,
    ),
    index('safety_checklist_items_checklist_id_idx').on(table.checklistId),
  ],
);

export const importJobs = pgTable(
  'import_jobs',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    status: varchar('status', { length: 32 }).notNull().default('pending'),
    fileName: varchar('file_name', { length: 255 }).notNull(),
    storageBucket: varchar('storage_bucket', { length: 128 }).notNull(),
    storageKey: varchar('storage_key', { length: 512 }).notNull(),
    partialImport: boolean('partial_import').notNull().default(false),
    totalRows: integer('total_rows').notNull().default(0),
    successCount: integer('success_count').notNull().default(0),
    failureCount: integer('failure_count').notNull().default(0),
    errorSummary: text('error_summary'),
  },
  (table) => [
    index('import_jobs_tenant_id_idx').on(table.tenantId),
    index('import_jobs_status_idx').on(table.status),
  ],
);

export const importJobResults = pgTable(
  'import_job_results',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    createdAt: auditColumns.createdAt,
    importJobId: uuid('import_job_id')
      .notNull()
      .references(() => importJobs.id, { onDelete: 'cascade' }),
    rowNumber: integer('row_number').notNull(),
    entityType: varchar('entity_type', { length: 64 }).notNull(),
    status: varchar('status', { length: 32 }).notNull(),
    message: text('message'),
    entityId: uuid('entity_id'),
  },
  (table) => [
    index('import_job_results_import_job_id_idx').on(table.importJobId),
  ],
);
