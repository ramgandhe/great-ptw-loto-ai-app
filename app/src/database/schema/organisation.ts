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

export const RECORD_STATUSES = ['active', 'archived'] as const;
export type RecordStatus = (typeof RECORD_STATUSES)[number];

export type OrganisationSetupProgress = {
  skipped?: string[];
  lastStep?: string;
  completed?: boolean;
  dismissed?: boolean;
};

/** See modules/organisation/feature-access.ts for keys and defaults. */
export type OrganisationFeatureAccessJson = Record<string, boolean>;

/** Platform-wide list. Tenants point at one row. Others is the fallback and cannot be removed. */
export const industries = pgTable(
  'industries',
  {
    ...auditColumns,
    name: varchar('name', { length: 128 }).notNull(),
    description: text('description'),
    isFallback: boolean('is_fallback').notNull().default(false),
  },
  (table) => [
    uniqueIndex('industries_name_unique').on(table.name),
    uniqueIndex('industries_fallback_unique').on(table.isFallback).where(sql`${table.isFallback} = true`),
  ],
);

export const organisations = pgTable(
  'organisations',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    legalName: varchar('legal_name', { length: 255 }),
    registrationNumber: varchar('registration_number', { length: 128 }),
    timezone: varchar('timezone', { length: 64 }).notNull().default('UTC'),
    status: varchar('status', { length: 32 }).notNull().default('active'),
    ownerEmail: varchar('owner_email', { length: 255 }),
    about: text('about'),
    industryId: uuid('industry_id')
      .notNull()
      .references(() => industries.id),
    addressLine1: varchar('address_line1', { length: 255 }),
    addressLine2: varchar('address_line2', { length: 255 }),
    addressState: varchar('address_state', { length: 128 }),
    addressCountry: varchar('address_country', { length: 128 }),
    addressPin: varchar('address_pin', { length: 32 }),
    /** MinIO key for the mark printed on permit reports. Hidden from API responses. */
    logoStorageKey: varchar('logo_storage_key', { length: 512 }),
    logoContentType: varchar('logo_content_type', { length: 128 }),
    logoFileName: varchar('logo_file_name', { length: 255 }),
    /** Organisation setup wizard: steps the admin skipped and where they left off. */
    setupProgress: jsonb('setup_progress').$type<OrganisationSetupProgress>().notNull().default({}),
    /** Max multi-day permit validity in days from planned start (MDP refinement). */
    maxMultiDayValidityDays: integer('max_multi_day_validity_days').notNull().default(7),
    /** Operational-day cut-off HH:mm in organisation timezone (default 16:30). */
    operationalDayCutoff: varchar('operational_day_cutoff', { length: 5 }).notNull().default('16:30'),
    /**
     * Who may approve same-day overtime:
     * permit-approver | safety-officer. Older area-authority and shift-in-charge values are read as permit-approver.
     */
    overtimeApproverRole: varchar('overtime_approver_role', { length: 32 })
      .notNull()
      .default('permit-approver'),
    /** Wave 2: require per-day toolbox talk before morning clear when true. */
    dailyToolboxTalkRequired: boolean('daily_toolbox_talk_required').notNull().default(true),
    /** Wave 2: require non-empty daily crew roster before morning clear when true. */
    dailyCrewRosterRequired: boolean('daily_crew_roster_required').notNull().default(true),
    /** Wave 2: require PPE/hazard reconfirm on reopen when true. */
    dailyPpeHazardReconfirm: boolean('daily_ppe_hazard_reconfirm').notNull().default(true),
    /** Wave 3: only custody holder (or supervisor roles) may mutate MDP work actions. */
    hardMdpCustodyEnforced: boolean('hard_mdp_custody_enforced').notNull().default(true),
    /**
     * Overnight LOTOTO policy for Pause:
     * hold = keep isolations on (default); restore_allowed = may restore overnight then re-isolate on Resume.
     */
    overnightIsolationPolicy: varchar('overnight_isolation_policy', { length: 32 })
      .notNull()
      .default('hold'),
    /** Platform Admin feature gates for this tenant (nav/hub visibility). */
    platformFeatureAccess: jsonb('platform_feature_access')
      .$type<OrganisationFeatureAccessJson>()
      .notNull()
      .default({}),
    /** Tenant Owner gates for Tenant Admin (nav/hub visibility). */
    ownerAdminFeatureAccess: jsonb('owner_admin_feature_access')
      .$type<OrganisationFeatureAccessJson>()
      .notNull()
      .default({}),
    /** Tenant Owner switch: Owner and Admin confirm their password before changing Organisation settings. */
    organisationPasswordRequired: boolean('organisation_password_required').notNull().default(true),
    /** Platform Admin tenant purge job progress (step-based). */
    purgeProgress: jsonb('purge_progress').$type<Record<string, unknown> | null>(),
  },
  (table) => [
    uniqueIndex('organisations_tenant_unique').on(table.tenantId),
    index('organisations_tenant_id_idx').on(table.tenantId),
  ],
);

export const plants = pgTable(
  'plants',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    code: varchar('code', { length: 64 }),
    description: text('description'),
    status: varchar('status', { length: 32 }).notNull().default('active'),
  },
  (table) => [
    uniqueIndex('plants_tenant_code_unique').on(table.tenantId, table.code),
    index('plants_tenant_id_idx').on(table.tenantId),
  ],
);

export const departments = pgTable(
  'departments',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    plantId: uuid('plant_id'),
    name: varchar('name', { length: 255 }).notNull(),
    code: varchar('code', { length: 64 }),
    description: text('description'),
    status: varchar('status', { length: 32 }).notNull().default('active'),
  },
  (table) => [
    uniqueIndex('departments_tenant_code_unique').on(table.tenantId, table.code),
    index('departments_tenant_id_idx').on(table.tenantId),
    index('departments_plant_id_idx').on(table.plantId),
  ],
);

export const locations = pgTable(
  'locations',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    departmentId: uuid('department_id'),
    name: varchar('name', { length: 255 }).notNull(),
    code: varchar('code', { length: 64 }),
    description: text('description'),
    status: varchar('status', { length: 32 }).notNull().default('active'),
  },
  (table) => [
    uniqueIndex('locations_tenant_code_unique').on(table.tenantId, table.code),
    index('locations_tenant_id_idx').on(table.tenantId),
    index('locations_department_id_idx').on(table.departmentId),
  ],
);

export const approvalWorkflows = pgTable(
  'approval_workflows',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    code: varchar('code', { length: 64 }),
    description: text('description'),
    approverRole: varchar('approver_role', { length: 64 }),
    isCurrent: boolean('is_current').notNull().default(false),
    workflowStepId: uuid('workflow_step_id'),
    status: varchar('status', { length: 32 }).notNull().default('active'),
    config: jsonb('config').$type<Record<string, unknown>>(),
  },
  (table) => [
    uniqueIndex('approval_workflows_tenant_code_unique').on(table.tenantId, table.code),
    uniqueIndex('approval_workflows_tenant_current_unique')
      .on(table.tenantId)
      .where(sql`"is_current" = true AND "status" <> 'archived'`),
    index('approval_workflows_tenant_id_idx').on(table.tenantId),
  ],
);

/** A saved permit setup. draft is not offered, published is, inactive stays listed until published again. */
export const permitTemplates = pgTable(
  'permit_templates',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    code: varchar('code', { length: 64 }).notNull(),
    description: text('description'),
    status: varchar('status', { length: 32 }).notNull().default('draft'),
    permitTypeId: uuid('permit_type_id'),
    workLocationId: uuid('work_location_id'),
    /** When true, a receiver who holds the operator role becomes the primary operator. */
    allowReceiverAsOperator: boolean('allow_receiver_as_operator').notNull().default(false),
    /** Keycloak user id of the one optional operator. Not a tenant_users primary key. */
    operatorUserId: varchar('operator_user_id', { length: 128 }),
  },
  (table) => [
    uniqueIndex('permit_templates_tenant_code_unique').on(table.tenantId, table.code),
    index('permit_templates_tenant_id_idx').on(table.tenantId),
    index('permit_templates_permit_type_id_idx').on(table.permitTypeId),
  ],
);

export const permitTemplateAssets = pgTable(
  'permit_template_assets',
  {
    ...auditColumns,
    templateId: uuid('template_id').notNull(),
    assetId: uuid('asset_id').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [
    uniqueIndex('permit_template_assets_unique').on(table.templateId, table.assetId),
    index('permit_template_assets_template_id_idx').on(table.templateId),
  ],
);

export const permitTemplateHazards = pgTable(
  'permit_template_hazards',
  {
    ...auditColumns,
    templateId: uuid('template_id').notNull(),
    hazardId: uuid('hazard_id'),
    customKey: uuid('custom_key'),
    customName: varchar('custom_name', { length: 255 }),
    customDescription: text('custom_description'),
    extraConsequences: jsonb('extra_consequences').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    extraRisks: jsonb('extra_risks').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    extraControls: jsonb('extra_controls').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    omittedConsequences: jsonb('omitted_consequences').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    omittedRisks: jsonb('omitted_risks').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    omittedControls: jsonb('omitted_controls').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [
    uniqueIndex('permit_template_hazards_unique').on(table.templateId, table.hazardId).where(sql`${table.hazardId} is not null`),
    uniqueIndex('permit_template_hazards_custom_key_unique').on(table.templateId, table.customKey).where(sql`${table.customKey} is not null`),
    index('permit_template_hazards_template_id_idx').on(table.templateId),
  ],
);

export const permitTemplatePpe = pgTable(
  'permit_template_ppe',
  {
    ...auditColumns,
    templateId: uuid('template_id').notNull(),
    ppeId: uuid('ppe_id').notNull(),
    quantity: integer('quantity').notNull().default(1),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [
    uniqueIndex('permit_template_ppe_unique').on(table.templateId, table.ppeId),
    index('permit_template_ppe_template_id_idx').on(table.templateId),
  ],
);

export const permitTemplateLototo = pgTable(
  'permit_template_lototo',
  {
    ...auditColumns,
    templateId: uuid('template_id').notNull(),
    procedureId: uuid('procedure_id').notNull(),
    crewUserIds: jsonb('crew_user_ids').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [
    uniqueIndex('permit_template_lototo_unique').on(table.templateId, table.procedureId),
    index('permit_template_lototo_template_id_idx').on(table.templateId),
  ],
);

export const permitTemplateGasTests = pgTable(
  'permit_template_gas_tests',
  {
    ...auditColumns,
    templateId: uuid('template_id').notNull(),
    catalogueId: uuid('catalogue_id'),
    parameter: varchar('parameter', { length: 255 }),
    unit: varchar('unit', { length: 32 }),
    minimum: doublePrecision('minimum'),
    maximum: doublePrecision('maximum'),
    removedReason: text('removed_reason'),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [
    uniqueIndex('permit_template_gas_tests_unique').on(table.templateId, table.catalogueId).where(sql`${table.catalogueId} is not null`),
    index('permit_template_gas_tests_template_id_idx').on(table.templateId),
  ],
);

export const permitTemplateSafetyOfficers = pgTable(
  'permit_template_safety_officers',
  {
    ...auditColumns,
    templateId: uuid('template_id').notNull(),
    userId: varchar('user_id', { length: 128 }).notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [
    uniqueIndex('permit_template_safety_officers_unique').on(table.templateId, table.userId),
    index('permit_template_safety_officers_template_id_idx').on(table.templateId),
  ],
);

/** A crew member: an existing user, or a name and phone with no account. */
export const permitTemplateCrew = pgTable(
  'permit_template_crew',
  {
    ...auditColumns,
    templateId: uuid('template_id').notNull(),
    userId: varchar('user_id', { length: 128 }),
    name: varchar('name', { length: 255 }),
    phone: varchar('phone', { length: 32 }),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [index('permit_template_crew_template_id_idx').on(table.templateId)],
);

export const notificationPreferences = pgTable(
  'notification_preferences',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    channel: varchar('channel', { length: 64 }),
    eventType: varchar('event_type', { length: 64 }),
    enabled: boolean('enabled').notNull().default(true),
    status: varchar('status', { length: 32 }).notNull().default('active'),
  },
  (table) => [index('notification_preferences_tenant_id_idx').on(table.tenantId)],
);
