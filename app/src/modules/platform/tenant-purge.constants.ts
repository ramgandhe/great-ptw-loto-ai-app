export const TENANT_PURGE_JOB = 'tenant.purge';

export const TENANT_PURGE_STEPS = [
  'blocking_access',
  'collecting_identity',
  'deleting_data',
  'deleting_auth',
  'deleting_files',
  'finalising',
] as const;

export type TenantPurgeStep = (typeof TENANT_PURGE_STEPS)[number];

export type TenantPurgeProgress = {
  step: TenantPurgeStep | 'queued' | 'failed' | 'completed';
  stepIndex: number;
  stepCount: number;
  label: string;
  error?: string;
  startedAt?: string;
  updatedAt?: string;
  /** Persisted before DB wipe so Retry can still remove Keycloak accounts. */
  keycloakUserIds?: string[];
  emails?: string[];
  logoStorageKey?: string | null;
};

export const TENANT_PURGE_STEP_LABELS: Record<TenantPurgeStep | 'queued', string> = {
  queued: 'Queued',
  blocking_access: 'Blocking access',
  collecting_identity: 'Collecting users',
  deleting_data: 'Deleting operational data',
  deleting_auth: 'Deleting authentication',
  deleting_files: 'Deleting files',
  finalising: 'Finalising',
};

export type TenantPurgeJobPayload = {
  organisationId: string;
  tenantId: string;
  organisationName: string;
  actorUserId?: string;
};
