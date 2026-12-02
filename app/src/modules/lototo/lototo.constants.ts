export const LOTOTO_OPTIONS_WRITE_ROLES = [
  'tenant-owner',
  'tenant-admin',
  'platform-admin',
] as const;

/** Organisation → App Settings (tenant-owner only). */
export const APP_SETTINGS_ROLES = ['tenant-owner'] as const;

/** Procedure Excel template download + import (tenant configurers). */
export const LOTOTO_PROCEDURE_IMPORT_ROLES = [...LOTOTO_OPTIONS_WRITE_ROLES] as const;

export const LOTOTO_PROCEDURE_PDF_IMPORT_JOB = 'lototo.procedure.pdf_import';
export const LOTOTO_PROCEDURE_PDF_IMPORT_CLEANUP_JOB = 'lototo.procedure.pdf_import_cleanup';

export const LOTOTO_WRITE_ROLES = [
  'permit-approver',
  'tenant-owner', 'tenant-admin',
  'platform-admin',
] as const;

export const LOTOTO_READ_ROLES = [...LOTOTO_WRITE_ROLES, 'permit-operator', 'viewer'] as const;

export const LOTOTO_ENERGY_TYPES = [
  'electrical',
  'mechanical',
  'hydraulic',
  'pneumatic',
  'chemical',
  'thermal',
  'pressure',
  'gravity',
  'stored_energy',
  'radiation',
  'other',
] as const;

export const LOTOTO_LIBRARY_WRITE_ROLES = [
  'permit-approver',
  'tenant-owner',
  'tenant-admin',
  'platform-admin',
] as const;

export const LOTOTO_LIBRARY_READ_ROLES = [
  ...LOTOTO_LIBRARY_WRITE_ROLES,
  'permit-approver',
  'permit-operator',
  'permit-receiver',
  'safety-officer',
  'viewer',
] as const;

export const LOTOTO_EDITABLE_STATUSES = ['draft', 'ready'] as const;

export const LOTOTO_NOTIFICATION_JOB = 'lototo.notification';
export const LOTOTO_PLANNING_REMINDER_JOB = 'lototo.planning-reminder';
