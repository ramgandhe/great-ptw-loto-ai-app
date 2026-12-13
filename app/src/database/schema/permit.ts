import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { auditColumns } from './base';
import { assets, sites, workLocations } from './place';

export const PERMIT_STATUSES = [
  'draft',
  'pending_approval',
  'approved',
  'active',
  'execution_completed',
  'suspended',
  'pending_closure',
  'closed',
  'expired',
  'cancelled',
  'rejected',
  'deferred',
] as const;
export type PermitStatus = (typeof PERMIT_STATUSES)[number];

export const permits = pgTable(
  'permits',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    reference: varchar('reference', { length: 32 }),
    status: varchar('status', { length: 32 }).notNull().default('draft'),
    permitTypeId: uuid('permit_type_id').notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    workScope: text('work_scope'),
    /** Optional operator note from Site safety. */
    siteNotes: text('site_notes'),
    emergencyPhone: varchar('emergency_phone', { length: 32 }),
    /** Name captured with the emergency number. A snapshot, not a user id. */
    emergencyContactName: varchar('emergency_contact_name', { length: 255 }),
    safetyApprovalComment: text('safety_approval_comment'),
    safetyApprovalSignedName: varchar('safety_approval_signed_name', { length: 255 }),
    safetyApprovedBy: uuid('safety_approved_by'),
    safetyApprovedAt: timestamp('safety_approved_at', { withTimezone: true }),
    plantId: uuid('plant_id'),
    departmentId: uuid('department_id'),
    locationId: uuid('location_id'),
    workstationId: uuid('workstation_id'),
    machineryId: uuid('machinery_id'),
    /** Refined 14 October 2026. Old plant/location columns stay until callers move over. */
    siteId: uuid('site_id').references(() => sites.id, { onDelete: 'restrict' }),
    workLocationId: uuid('work_location_id').references(() => workLocations.id, {
      onDelete: 'restrict',
    }),
    exactSpot: text('exact_spot'),
    /** Place path at the time the permit was last saved. */
    placePath: text('place_path'),
    lototoRequired: boolean('lototo_required').notNull().default(false),
    gasTestingRequired: boolean('gas_testing_required').notNull().default(false),
    plannedStartAt: timestamp('planned_start_at', { withTimezone: true }),
    plannedEndAt: timestamp('planned_end_at', { withTimezone: true }),
    /**
     * Multi-day: require daily reopen before work each operational day.
     * Default true (hard gate). Approver may set false at approval.
     */
    dailyRevalidationRequired: boolean('daily_revalidation_required').notNull().default(true),
    /**
     * Multi-day: allow day-scoped emergency override of the reopen gate.
     * Default true. Approver may disable for a fully hard gate.
     */
    emergencyOverrideAllowed: boolean('emergency_override_allowed').notNull().default(true),
    renewedFromPermitId: uuid('renewed_from_permit_id'),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    submittedBy: uuid('submitted_by'),
    submittedSignedName: varchar('submitted_signed_name', { length: 255 }),
    /** Display version: 1 on first submit, then +1 on each resubmit. */
    permitVersion: integer('permit_version').notNull().default(1),
    permitVersionAt: timestamp('permit_version_at', { withTimezone: true }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvedBy: uuid('approved_by'),
    approvedSignedName: varchar('approved_signed_name', { length: 255 }),
    /** Set when the receiver releases an approved permit. Empty means the executor cannot start. */
    executionReleasedAt: timestamp('execution_released_at', { withTimezone: true }),
    executionReleasedBy: uuid('execution_released_by'),
    executionReleaseSiteReady: boolean('execution_release_site_ready').notNull().default(false),
    executionReleaseDetailsCorrect: boolean('execution_release_details_correct').notNull().default(false),
    receiverSiteVisited: boolean('receiver_site_visited').notNull().default(false),
    executorSiteVisited: boolean('executor_site_visited').notNull().default(false),
    safetyOfficerSiteVisited: boolean('safety_officer_site_visited').notNull().default(false),
    approverSiteVisited: boolean('approver_site_visited').notNull().default(false),
    /** Permit templates filled in on this permit: see PermitFormResponse in modules/permit/permit-forms.ts. */
    formResponses: jsonb('form_responses').$type<unknown[]>().notNull().default([]),
    /** Set once, when this permit is started from a published permit template. */
    sourcePermitTemplateId: uuid('source_permit_template_id'),
    /** Safety officers copied from that template. They stay even if the template later changes. */
    templateSafetyOfficerIds: jsonb('template_safety_officer_ids').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    /** Bumped by every draft save and by submit; saves and submits must send the revision they loaded. */
    draftRevision: integer('draft_revision').notNull().default(0),
    /** Who currently owns the draft: receiver, operator, safety_officer, ready_for_review. */
    draftHolder: varchar('draft_holder', { length: 32 }).notNull().default('receiver'),
    /** Keycloak user currently holding the draft. */
    draftHeldBy: uuid('draft_held_by'),
    /** Required when the current holder returns the draft. Cleared on the next handoff. */
    draftReturnReason: text('draft_return_reason'),
    /** Ordered start-of-execution ticks (toolbox, hazard controls, PPE, LOTOTO, gas readings). */
    executionStart: jsonb('execution_start').$type<Record<string, unknown>>().notNull().default({}),
  },
  (table) => [
    uniqueIndex('permits_tenant_reference_unique').on(table.tenantId, table.reference),
    index('permits_tenant_id_idx').on(table.tenantId),
    index('permits_status_idx').on(table.status),
    index('permits_tenant_status_idx').on(table.tenantId, table.status),
    index('permits_permit_type_id_idx').on(table.permitTypeId),
    index('permits_site_id_idx').on(table.siteId),
    index('permits_work_location_id_idx').on(table.workLocationId),
  ],
);

export const permitDrafts = pgTable(
  'permit_drafts',
  {
    ...auditColumns,
    permitId: uuid('permit_id')
      .notNull()
      .references(() => permits.id, { onDelete: 'cascade' }),
    currentStep: integer('current_step').notNull().default(0),
    formSnapshot: jsonb('form_snapshot').$type<Record<string, unknown>>(),
    lastAutosavedAt: timestamp('last_autosaved_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('permit_drafts_permit_id_unique').on(table.permitId),
  ],
);

export const permitAttachments = pgTable(
  'permit_attachments',
  {
    ...auditColumns,
    permitId: uuid('permit_id')
      .notNull()
      .references(() => permits.id, { onDelete: 'cascade' }),
    fileName: varchar('file_name', { length: 255 }).notNull(),
    contentType: varchar('content_type', { length: 128 }).notNull(),
    fileSize: bigint('file_size', { mode: 'number' }).notNull(),
    storageBucket: varchar('storage_bucket', { length: 128 }).notNull(),
    storageKey: varchar('storage_key', { length: 512 }).notNull(),
    checksum: varchar('checksum', { length: 128 }),
    uploadedBy: uuid('uploaded_by').notNull(),
  },
  (table) => [index('permit_attachments_permit_id_idx').on(table.permitId)],
);

export const permitHazards = pgTable(
  'permit_hazards',
  {
    ...auditColumns,
    permitId: uuid('permit_id')
      .notNull()
      .references(() => permits.id, { onDelete: 'cascade' }),
    hazardCategoryId: uuid('hazard_category_id'),
    /** Stable id for a hazard written on this permit, kept when the row is replaced on save. */
    customKey: uuid('custom_key'),
    customName: varchar('custom_name', { length: 255 }),
    customDescription: text('custom_description'),
    /** none | pending | approved | rejected | withdrawn */
    catalogueRequest: varchar('catalogue_request', { length: 16 }).notNull().default('none'),
    description: text('description'),
    extraConsequences: jsonb('extra_consequences').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    extraRisks: jsonb('extra_risks').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    extraControls: jsonb('extra_controls').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    omittedConsequences: jsonb('omitted_consequences').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    omittedRisks: jsonb('omitted_risks').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    omittedControls: jsonb('omitted_controls').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  },
  (table) => [
    uniqueIndex('permit_hazards_permit_hazard_unique')
      .on(table.permitId, table.hazardCategoryId)
      .where(sql`${table.hazardCategoryId} is not null`),
    uniqueIndex('permit_hazards_custom_key_unique')
      .on(table.permitId, table.customKey)
      .where(sql`${table.customKey} is not null`),
    index('permit_hazards_permit_id_idx').on(table.permitId),
  ],
);

/** A request to copy a permit-only hazard into this organisation's hazard list. */
export const hazardCatalogueRequests = pgTable(
  'hazard_catalogue_requests',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    permitId: uuid('permit_id')
      .notNull()
      .references(() => permits.id, { onDelete: 'cascade' }),
    customKey: uuid('custom_key').notNull(),
    status: varchar('status', { length: 16 }).notNull().default('pending'),
    name: varchar('name', { length: 255 }).notNull(),
    description: text('description'),
    risks: jsonb('risks').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    consequences: jsonb('consequences').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    controls: jsonb('controls').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    permitTypeCode: varchar('permit_type_code', { length: 16 }),
    siteId: uuid('site_id'),
    workLocationId: uuid('work_location_id'),
    assetIds: uuid('asset_ids').array().notNull().default(sql`'{}'::uuid[]`),
    requestedBy: uuid('requested_by').notNull(),
    decidedBy: uuid('decided_by'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    hazardCategoryId: uuid('hazard_category_id'),
  },
  (table) => [
    index('hazard_catalogue_requests_tenant_status_idx').on(table.tenantId, table.status),
    index('hazard_catalogue_requests_permit_idx').on(table.permitId),
  ],
);

export const permitPpe = pgTable(
  'permit_ppe',
  {
    ...auditColumns,
    permitId: uuid('permit_id')
      .notNull()
      .references(() => permits.id, { onDelete: 'cascade' }),
    ppeCatalogueId: uuid('ppe_catalogue_id').notNull(),
    quantity: integer('quantity').notNull().default(1),
  },
  (table) => [
    uniqueIndex('permit_ppe_permit_ppe_unique').on(table.permitId, table.ppeCatalogueId),
    index('permit_ppe_permit_id_idx').on(table.permitId),
  ],
);

export const permitGasTesting = pgTable(
  'permit_gas_testing',
  {
    ...auditColumns,
    permitId: uuid('permit_id')
      .notNull()
      .references(() => permits.id, { onDelete: 'cascade' }),
    gasTestingCatalogueId: uuid('gas_testing_catalogue_id'),
    workstationId: uuid('workstation_id').notNull(),
    parameter: varchar('parameter', { length: 255 }).notNull(),
    unit: varchar('unit', { length: 32 }).notNull(),
    minimum: doublePrecision('minimum').notNull(),
    maximum: doublePrecision('maximum').notNull(),
    /** work_location or asset. Null on rows copied from the old workstation link. */
    sourceKind: varchar('source_kind', { length: 32 }),
    sourceId: uuid('source_id'),
    /** Set when this default was removed for this permit only. */
    removedReason: text('removed_reason'),
    handAdded: boolean('hand_added').notNull().default(false),
  },
  (table) => [
    uniqueIndex('permit_gas_testing_permit_item_unique').on(
      table.permitId,
      table.gasTestingCatalogueId,
    ),
    index('permit_gas_testing_permit_id_idx').on(table.permitId),
  ],
);

export const permitAssets = pgTable(
  'permit_assets',
  {
    ...auditColumns,
    permitId: uuid('permit_id')
      .notNull()
      .references(() => permits.id, { onDelete: 'cascade' }),
    assetId: uuid('asset_id')
      .notNull()
      .references(() => assets.id, { onDelete: 'restrict' }),
  },
  (table) => [
    uniqueIndex('permit_assets_permit_asset_unique').on(table.permitId, table.assetId),
    index('permit_assets_permit_id_idx').on(table.permitId),
    index('permit_assets_asset_id_idx').on(table.assetId),
  ],
);

export const permitExecutors = pgTable(
  'permit_executors',
  {
    ...auditColumns,
    permitId: uuid('permit_id')
      .notNull()
      .references(() => permits.id, { onDelete: 'cascade' }),
    workforceUserId: uuid('workforce_user_id').notNull(),
    isPrimary: boolean('is_primary').notNull().default(false),
  },
  (table) => [
    uniqueIndex('permit_executors_permit_user_unique').on(
      table.permitId,
      table.workforceUserId,
    ),
    index('permit_executors_permit_id_idx').on(table.permitId),
  ],
);

/** Crew recorded on this permit only. They have no account and cannot act on the permit. */
export const permitRecordedCrew = pgTable(
  'permit_recorded_crew',
  {
    ...auditColumns,
    permitId: uuid('permit_id')
      .notNull()
      .references(() => permits.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 255 }).notNull(),
    phone: varchar('phone', { length: 32 }).notNull(),
  },
  (table) => [index('permit_recorded_crew_permit_id_idx').on(table.permitId)],
);

export const permitViewers = pgTable(
  'permit_viewers',
  {
    ...auditColumns,
    permitId: uuid('permit_id')
      .notNull()
      .references(() => permits.id, { onDelete: 'cascade' }),
    workforceUserId: uuid('workforce_user_id').notNull(),
  },
  (table) => [
    uniqueIndex('permit_viewers_permit_user_unique').on(table.permitId, table.workforceUserId),
    index('permit_viewers_permit_id_idx').on(table.permitId),
  ],
);

export const permitSafetyOfficers = pgTable(
  'permit_safety_officers',
  {
    ...auditColumns,
    permitId: uuid('permit_id')
      .notNull()
      .references(() => permits.id, { onDelete: 'cascade' }),
    workforceUserId: uuid('workforce_user_id').notNull(),
  },
  (table) => [
    uniqueIndex('permit_safety_officers_permit_user_unique').on(
      table.permitId,
      table.workforceUserId,
    ),
    index('permit_safety_officers_permit_id_idx').on(table.permitId),
  ],
);

export const permitExecutionCompletions = pgTable(
  'permit_execution_completions',
  {
    ...auditColumns,
    permitId: uuid('permit_id')
      .notNull()
      .references(() => permits.id, { onDelete: 'cascade' }),
    completedBy: uuid('completed_by').notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }).notNull().defaultNow(),
    comment: text('comment').notNull(),
    checklist: jsonb('checklist').$type<Record<string, boolean>>().notNull(),
  },
  (table) => [
    uniqueIndex('permit_execution_completions_permit_id_unique').on(table.permitId),
  ],
);
