import {
  boolean,
  index,
  date,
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
import { machineryCatalogue, workstationCatalogue } from './master-data';
import { assets, workLocations } from './place';
import { lototoPlans } from './lototo';
import { permits } from './permit';

export const LOTOTO_PROCEDURE_STATUSES = ['draft', 'published', 'inactive'] as const;
export type LototoProcedureStatus = (typeof LOTOTO_PROCEDURE_STATUSES)[number];

export const LOTOTO_SEQUENCE_PHASES = ['apply', 'remove'] as const;
export type LototoSequencePhase = (typeof LOTOTO_SEQUENCE_PHASES)[number];

export const lototoProcedures = pgTable(
  'lototo_procedures',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    machineryId: uuid('machinery_id').references(() => machineryCatalogue.id, { onDelete: 'restrict' }),
    assetId: uuid('asset_id').references(() => assets.id, { onDelete: 'restrict' }),
    workLocationId: uuid('work_location_id').references(() => workLocations.id, { onDelete: 'restrict' }),
    workstationId: uuid('workstation_id').references(() => workstationCatalogue.id, {
      onDelete: 'restrict',
    }),
    code: varchar('code', { length: 64 }).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    reviewDueOn: date('review_due_on'),
    status: varchar('status', { length: 32 }).notNull().default('draft'),
    publishedVersionId: uuid('published_version_id'),
    legacyPlanId: uuid('legacy_plan_id').references(() => lototoPlans.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    index('lototo_procedures_tenant_id_idx').on(table.tenantId),
    index('lototo_procedures_machinery_id_idx').on(table.machineryId),
    index('lototo_procedures_asset_id_idx').on(table.assetId),
    index('lototo_procedures_work_location_id_idx').on(table.workLocationId),
    uniqueIndex('lototo_procedures_tenant_code_unique').on(table.tenantId, table.code),
    uniqueIndex('lototo_procedures_legacy_plan_id_unique').on(table.legacyPlanId),
  ],
);

export const lototoProcedureVersions = pgTable(
  'lototo_procedure_versions',
  {
    ...auditColumns,
    procedureId: uuid('procedure_id')
      .notNull()
      .references(() => lototoProcedures.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    facility: varchar('facility', { length: 255 }),
    locationText: varchar('location_text', { length: 255 }),
    purpose: text('purpose'),
    scope: text('scope'),
    authorization: text('authorization'),
    enforcement: text('enforcement'),
    description: text('description'),
    note: text('note'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
  },
  (table) => [
    index('lototo_procedure_versions_procedure_id_idx').on(table.procedureId),
    uniqueIndex('lototo_procedure_versions_procedure_number_unique').on(
      table.procedureId,
      table.versionNumber,
    ),
  ],
);

export const lototoProcedureLockoutPoints = pgTable(
  'lototo_procedure_lockout_points',
  {
    ...auditColumns,
    versionId: uuid('version_id')
      .notNull()
      .references(() => lototoProcedureVersions.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull(),
    pointCode: varchar('point_code', { length: 64 }).notNull(),
    energyType: varchar('energy_type', { length: 64 }).notNull(),
    energyOtherText: varchar('energy_other_text', { length: 255 }),
    magnitude: varchar('magnitude', { length: 128 }),
    locationText: text('location_text'),
    method: varchar('method', { length: 64 }),
    normalPosition: varchar('normal_position', { length: 128 }),
    isolatedPosition: varchar('isolated_position', { length: 128 }),
    action: text('action'),
    restoreAction: text('restore_action'),
    device: varchar('device', { length: 128 }),
    proof: varchar('proof', { length: 64 }),
    drawingReference: varchar('drawing_reference', { length: 255 }),
    removeOrder: integer('remove_order'),
    verificationMethod: text('verification_method'),
  },
  (table) => [
    index('lototo_procedure_lockout_points_version_id_idx').on(table.versionId),
    uniqueIndex('lototo_procedure_lockout_points_version_code_unique').on(
      table.versionId,
      table.pointCode,
    ),
    uniqueIndex('lototo_procedure_lockout_points_version_order_unique').on(
      table.versionId,
      table.sortOrder,
    ),
  ],
);

export const lototoProcedureSequenceSteps = pgTable(
  'lototo_procedure_sequence_steps',
  {
    ...auditColumns,
    versionId: uuid('version_id')
      .notNull()
      .references(() => lototoProcedureVersions.id, { onDelete: 'cascade' }),
    phase: varchar('phase', { length: 16 }).notNull(),
    sequenceOrder: integer('sequence_order').notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    action: text('action'),
    infoText: text('info_text'),
    verification: text('verification'),
    note: text('note'),
    description: text('description'),
  },
  (table) => [
    index('lototo_procedure_sequence_steps_version_id_idx').on(table.versionId),
    uniqueIndex('lototo_procedure_sequence_steps_phase_order_unique').on(
      table.versionId,
      table.phase,
      table.sequenceOrder,
    ),
  ],
);

export const lototoProcedureAuthorizedRoles = pgTable(
  'lototo_procedure_authorized_roles',
  {
    ...auditColumns,
    versionId: uuid('version_id')
      .notNull()
      .references(() => lototoProcedureVersions.id, { onDelete: 'cascade' }),
    role: varchar('role', { length: 64 }).notNull(),
  },
  (table) => [
    uniqueIndex('lototo_procedure_authorized_roles_version_role_unique').on(
      table.versionId,
      table.role,
    ),
  ],
);

export const lototoProcedurePhotos = pgTable(
  'lototo_procedure_photos',
  {
    ...auditColumns,
    versionId: uuid('version_id')
      .notNull()
      .references(() => lototoProcedureVersions.id, { onDelete: 'cascade' }),
    lockoutPointId: uuid('lockout_point_id').references(() => lototoProcedureLockoutPoints.id, {
      onDelete: 'set null',
    }),
    sequenceStepId: uuid('sequence_step_id').references(() => lototoProcedureSequenceSteps.id, {
      onDelete: 'set null',
    }),
    fileName: varchar('file_name', { length: 255 }).notNull(),
    contentType: varchar('content_type', { length: 128 }).notNull(),
    storageBucket: varchar('storage_bucket', { length: 128 }).notNull(),
    storageKey: varchar('storage_key', { length: 512 }).notNull(),
  },
  (table) => [index('lototo_procedure_photos_version_id_idx').on(table.versionId)],
);

export const permitLototoInstances = pgTable(
  'permit_lototo_instances',
  {
    ...auditColumns,
    permitId: uuid('permit_id')
      .notNull()
      .references(() => permits.id, { onDelete: 'cascade' }),
    procedureId: uuid('procedure_id')
      .notNull()
      .references(() => lototoProcedures.id, { onDelete: 'restrict' }),
    procedureVersionId: uuid('procedure_version_id')
      .notNull()
      .references(() => lototoProcedureVersions.id, { onDelete: 'restrict' }),
    certificateId: uuid('certificate_id'),
    /** Draft name for a new isolation; used as certificate title when issued. */
    isolationTitle: varchar('isolation_title', { length: 255 }),
    frozenAt: timestamp('frozen_at', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    startedBy: uuid('started_by'),
    crewCompletedAt: timestamp('crew_completed_at', { withTimezone: true }),
    crewCompletedBy: uuid('crew_completed_by'),
  },
  (table) => [
    index('permit_lototo_instances_certificate_id_idx').on(table.certificateId),
    uniqueIndex('permit_lototo_instances_permit_procedure_unique').on(
      table.permitId,
      table.procedureId,
    ),
    index('permit_lototo_instances_permit_id_idx').on(table.permitId),
    index('permit_lototo_instances_procedure_id_idx').on(table.procedureId),
  ],
);

export const permitLototoExtraPoints = pgTable(
  'permit_lototo_extra_points',
  {
    ...auditColumns,
    instanceId: uuid('instance_id')
      .notNull()
      .references(() => permitLototoInstances.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull(),
    pointCode: varchar('point_code', { length: 64 }).notNull(),
    energyType: varchar('energy_type', { length: 64 }).notNull(),
    energyOtherText: varchar('energy_other_text', { length: 255 }),
    magnitude: varchar('magnitude', { length: 128 }),
    locationText: text('location_text'),
    action: text('action'),
    device: varchar('device', { length: 128 }),
    verificationMethod: text('verification_method'),
  },
  (table) => [
    index('permit_lototo_extra_points_instance_id_idx').on(table.instanceId),
    uniqueIndex('permit_lototo_extra_points_instance_code_unique').on(
      table.instanceId,
      table.pointCode,
    ),
  ],
);

export const permitLototoStepNa = pgTable(
  'permit_lototo_step_na',
  {
    ...auditColumns,
    instanceId: uuid('instance_id')
      .notNull()
      .references(() => permitLototoInstances.id, { onDelete: 'cascade' }),
    basePointId: uuid('base_point_id').references(() => lototoProcedureLockoutPoints.id, {
      onDelete: 'restrict',
    }),
    extraPointId: uuid('extra_point_id').references(() => permitLototoExtraPoints.id, {
      onDelete: 'cascade',
    }),
    reason: text('reason').notNull(),
  },
  (table) => [
    index('permit_lototo_step_na_instance_id_idx').on(table.instanceId),
    uniqueIndex('permit_lototo_step_na_base_point_unique').on(table.instanceId, table.basePointId),
    uniqueIndex('permit_lototo_step_na_extra_point_unique').on(table.instanceId, table.extraPointId),
  ],
);

export const permitLototoCrew = pgTable(
  'permit_lototo_crew',
  {
    ...auditColumns,
    instanceId: uuid('instance_id')
      .notNull()
      .references(() => permitLototoInstances.id, { onDelete: 'cascade' }),
    workforceUserId: uuid('workforce_user_id').notNull(),
  },
  (table) => [
    uniqueIndex('permit_lototo_crew_instance_user_unique').on(
      table.instanceId,
      table.workforceUserId,
    ),
    index('permit_lototo_crew_instance_id_idx').on(table.instanceId),
  ],
);

export const permitLototoVerifiers = pgTable(
  'permit_lototo_verifiers',
  {
    ...auditColumns,
    instanceId: uuid('instance_id')
      .notNull()
      .references(() => permitLototoInstances.id, { onDelete: 'cascade' }),
    workforceUserId: uuid('workforce_user_id').notNull(),
  },
  (table) => [
    uniqueIndex('permit_lototo_verifiers_instance_user_unique').on(
      table.instanceId,
      table.workforceUserId,
    ),
    index('permit_lototo_verifiers_instance_id_idx').on(table.instanceId),
  ],
);

export const PERMIT_LOTOTO_VERIFY_RESULTS = ['pass', 'fail'] as const;
export type PermitLototoVerifyResult = (typeof PERMIT_LOTOTO_VERIFY_RESULTS)[number];

export const permitLototoCrewActions = pgTable(
  'permit_lototo_crew_actions',
  {
    ...auditColumns,
    instanceId: uuid('instance_id')
      .notNull()
      .references(() => permitLototoInstances.id, { onDelete: 'cascade' }),
    basePointId: uuid('base_point_id').references(() => lototoProcedureLockoutPoints.id, {
      onDelete: 'restrict',
    }),
    extraPointId: uuid('extra_point_id').references(() => permitLototoExtraPoints.id, {
      onDelete: 'cascade',
    }),
    lockTagId: varchar('lock_tag_id', { length: 64 }).notNull(),
    reading: varchar('reading', { length: 128 }),
    comment: text('comment'),
    completedBy: uuid('completed_by').notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('permit_lototo_crew_actions_instance_id_idx').on(table.instanceId),
  ],
);

export const permitLototoPointVerifications = pgTable(
  'permit_lototo_point_verifications',
  {
    ...auditColumns,
    instanceId: uuid('instance_id')
      .notNull()
      .references(() => permitLototoInstances.id, { onDelete: 'cascade' }),
    basePointId: uuid('base_point_id').references(() => lototoProcedureLockoutPoints.id, {
      onDelete: 'restrict',
    }),
    extraPointId: uuid('extra_point_id').references(() => permitLototoExtraPoints.id, {
      onDelete: 'cascade',
    }),
    result: varchar('result', { length: 32 }).notNull(),
    tryOutCompleted: boolean('try_out_completed').notNull(),
    reading: varchar('reading', { length: 128 }),
    comment: text('comment'),
    verifiedBy: uuid('verified_by').notNull(),
    verifiedAt: timestamp('verified_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('permit_lototo_point_verifications_instance_id_idx').on(table.instanceId),
  ],
);

export const permitLototoDuringChecks = pgTable(
  'permit_lototo_during_checks',
  {
    ...auditColumns,
    instanceId: uuid('instance_id')
      .notNull()
      .references(() => permitLototoInstances.id, { onDelete: 'cascade' }),
    locksRemain: boolean('locks_remain').notNull(),
    comment: text('comment'),
    confirmedBy: uuid('confirmed_by').notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('permit_lototo_during_checks_instance_id_idx').on(table.instanceId)],
);

export const permitLototoRestorations = pgTable(
  'permit_lototo_restorations',
  {
    ...auditColumns,
    instanceId: uuid('instance_id')
      .notNull()
      .references(() => permitLototoInstances.id, { onDelete: 'cascade' }),
    basePointId: uuid('base_point_id').references(() => lototoProcedureLockoutPoints.id, {
      onDelete: 'restrict',
    }),
    extraPointId: uuid('extra_point_id').references(() => permitLototoExtraPoints.id, {
      onDelete: 'cascade',
    }),
    lockTagId: varchar('lock_tag_id', { length: 64 }).notNull(),
    comment: text('comment'),
    restoredBy: uuid('restored_by').notNull(),
    restoredAt: timestamp('restored_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('permit_lototo_restorations_instance_id_idx').on(table.instanceId)],
);

export const PERMIT_LOTOTO_VERIFY_PHASES = ['apply', 'remove'] as const;
export type PermitLototoVerifyPhase = (typeof PERMIT_LOTOTO_VERIFY_PHASES)[number];

export const PERMIT_LOTOTO_RUN_STATUSES = ['in_progress', 'passed', 'failed'] as const;
export type PermitLototoRunStatus = (typeof PERMIT_LOTOTO_RUN_STATUSES)[number];

export const permitLototoVerificationRuns = pgTable(
  'permit_lototo_verification_runs',
  {
    ...auditColumns,
    instanceId: uuid('instance_id')
      .notNull()
      .references(() => permitLototoInstances.id, { onDelete: 'cascade' }),
    phase: varchar('phase', { length: 16 }).notNull(),
    runNumber: integer('run_number').notNull(),
    status: varchar('status', { length: 32 }).notNull().default('in_progress'),
    result: varchar('result', { length: 32 }),
    tryOutCompleted: boolean('try_out_completed').notNull().default(false),
    lockTagId: varchar('lock_tag_id', { length: 64 }),
    reading: varchar('reading', { length: 128 }),
    note: text('note'),
    signedName: varchar('signed_name', { length: 255 }),
    photoFileName: varchar('photo_file_name', { length: 255 }),
    photoContentType: varchar('photo_content_type', { length: 128 }),
    photoStorageKey: varchar('photo_storage_key', { length: 512 }),
    verifiedBy: uuid('verified_by'),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('permit_lototo_verification_runs_instance_phase_run_unique').on(
      table.instanceId,
      table.phase,
      table.runNumber,
    ),
    index('permit_lototo_verification_runs_instance_id_idx').on(table.instanceId),
  ],
);

export const permitLototoSequenceTicks = pgTable(
  'permit_lototo_sequence_ticks',
  {
    ...auditColumns,
    runId: uuid('run_id')
      .notNull()
      .references(() => permitLototoVerificationRuns.id, { onDelete: 'cascade' }),
    sequenceStepId: uuid('sequence_step_id')
      .notNull()
      .references(() => lototoProcedureSequenceSteps.id, { onDelete: 'restrict' }),
    note: text('note'),
    photoFileName: varchar('photo_file_name', { length: 255 }),
    photoContentType: varchar('photo_content_type', { length: 128 }),
    photoStorageKey: varchar('photo_storage_key', { length: 512 }),
    tickedBy: uuid('ticked_by').notNull(),
    tickedAt: timestamp('ticked_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('permit_lototo_sequence_ticks_run_step_unique').on(table.runId, table.sequenceStepId),
    index('permit_lototo_sequence_ticks_run_id_idx').on(table.runId),
  ],
);

export const permitLototoRestorationVerifications = pgTable(
  'permit_lototo_restoration_verifications',
  {
    ...auditColumns,
    instanceId: uuid('instance_id')
      .notNull()
      .references(() => permitLototoInstances.id, { onDelete: 'cascade' }),
    basePointId: uuid('base_point_id').references(() => lototoProcedureLockoutPoints.id, {
      onDelete: 'restrict',
    }),
    extraPointId: uuid('extra_point_id').references(() => permitLototoExtraPoints.id, {
      onDelete: 'cascade',
    }),
    result: varchar('result', { length: 32 }).notNull(),
    comment: text('comment'),
    verifiedBy: uuid('verified_by').notNull(),
    verifiedAt: timestamp('verified_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('permit_lototo_restoration_verifications_instance_id_idx').on(table.instanceId)],
);

/** OSHA periodic / annual inspection of an energy-control procedure. */
export const lototoProcedureInspections = pgTable(
  'lototo_procedure_inspections',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    procedureId: uuid('procedure_id')
      .notNull()
      .references(() => lototoProcedures.id, { onDelete: 'cascade' }),
    procedureVersionId: uuid('procedure_version_id').references(() => lototoProcedureVersions.id, {
      onDelete: 'set null',
    }),
    inspectedAt: timestamp('inspected_at', { withTimezone: true }).notNull().defaultNow(),
    inspectorId: uuid('inspector_id').notNull(),
    result: varchar('result', { length: 32 }).notNull(),
    employeesObserved: text('employees_observed'),
    notes: text('notes'),
    nextDueOn: varchar('next_due_on', { length: 10 }),
  },
  (table) => [
    index('lototo_procedure_inspections_procedure_id_idx').on(table.procedureId),
    index('lototo_procedure_inspections_tenant_id_idx').on(table.tenantId),
  ],
);

export const LOTOTO_PDF_IMPORT_STATUSES = [
  'queued',
  'extracting',
  'interpreting',
  'awaiting_override',
  'creating_draft',
  'completed',
  'failed',
  'cancelled',
] as const;

export const lototoProcedurePdfImportJobs = pgTable(
  'lototo_procedure_pdf_import_jobs',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    status: varchar('status', { length: 32 }).notNull().default('queued'),
    fileName: varchar('file_name', { length: 255 }).notNull(),
    storageBucket: varchar('storage_bucket', { length: 128 }).notNull(),
    storageKey: varchar('storage_key', { length: 512 }).notNull(),
    confirmOverride: boolean('confirm_override').notNull().default(false),
    procedureId: uuid('procedure_id'),
    extractionResult: jsonb('extraction_result').$type<Record<string, unknown>>(),
    warnings: jsonb('warnings').$type<unknown[]>().notNull().default([]),
    errors: jsonb('errors').$type<unknown[]>().notNull().default([]),
    actor: jsonb('actor').$type<Record<string, unknown>>().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('lototo_pdf_import_jobs_tenant_id_idx').on(table.tenantId),
    index('lototo_pdf_import_jobs_status_idx').on(table.status),
    index('lototo_pdf_import_jobs_expires_at_idx').on(table.expiresAt),
  ],
);
