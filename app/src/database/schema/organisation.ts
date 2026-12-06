import { sql } from 'drizzle-orm';
import {
  boolean,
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

export const permitTemplates = pgTable(
  'permit_templates',
  {
    ...auditColumns,
    tenantId: uuid('tenant_id').notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    code: varchar('code', { length: 64 }),
    description: text('description'),
    status: varchar('status', { length: 32 }).notNull().default('draft'),
    /** Form definition: see TemplateConfig in modules/organisation/permit-template-library.ts. */
    config: jsonb('config').$type<Record<string, unknown>>(),
    /** Permit types this template applies to; ignored when appliesToAllTypes is set. */
    permitTypeIds: uuid('permit_type_ids').array().notNull().default(sql`'{}'::uuid[]`),
    /** Applies to every permit type, including types added later. */
    appliesToAllTypes: boolean('applies_to_all_types').notNull().default(false),
  },
  (table) => [
    uniqueIndex('permit_templates_tenant_code_unique').on(table.tenantId, table.code),
    index('permit_templates_tenant_id_idx').on(table.tenantId),
  ],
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
