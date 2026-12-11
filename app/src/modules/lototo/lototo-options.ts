import { eq } from 'drizzle-orm';
import { optionalUuid } from '../../common/helpers/optional-uuid';
import { Database } from '../../database/database.module';
import { lototoTenantOptions } from '../../database/schema';
import {
  normalizeSiteSafetyEditMode,
  requireSiteSafetyEditMode,
  type SiteSafetyEditMode,
} from '../permit/site-safety-edit';

export const LOTOTO_EXECUTION_MODES = ['standard', 'simple'] as const;
export type LototoExecutionMode = (typeof LOTOTO_EXECUTION_MODES)[number];

export type LototoTenantOptions = {
  requireEvidencePhoto: boolean;
  requireDistinctProver: boolean;
  requireSecondApprovalBeforeIsolate: boolean;
  /** When true, procedure Save draft can offer creating a missing work location/asset. Default on. */
  allowCreatePlaceOnProcedure: boolean;
  /** Tenant default isolation job mode. Frozen onto each certificate when isolation starts. */
  executionMode: LototoExecutionMode;
  /** Draft Site Safety edit restriction: none | partial | full. */
  siteSafetyEditMode: SiteSafetyEditMode;
  /** When true, submit requires at least one safety officer. Off until the owner turns it on. */
  safetyOfficerRequired: boolean;
};

const DEFAULTS: LototoTenantOptions = {
  requireEvidencePhoto: false,
  requireDistinctProver: false,
  requireSecondApprovalBeforeIsolate: false,
  allowCreatePlaceOnProcedure: true,
  executionMode: 'standard',
  siteSafetyEditMode: 'none',
  safetyOfficerRequired: false,
};

function normalizeMode(value: string | null | undefined): LototoExecutionMode {
  return value === 'simple' ? 'simple' : 'standard';
}

export async function loadLototoOptions(
  db: Pick<Database, 'select'>,
  tenantId: string,
): Promise<LototoTenantOptions> {
  const [row] = await db
    .select()
    .from(lototoTenantOptions)
    .where(eq(lototoTenantOptions.tenantId, tenantId));
  if (!row) return { ...DEFAULTS };
  return {
    requireEvidencePhoto: row.requireEvidencePhoto,
    requireDistinctProver: row.requireDistinctProver,
    requireSecondApprovalBeforeIsolate: row.requireSecondApprovalBeforeIsolate,
    allowCreatePlaceOnProcedure: row.allowCreatePlaceOnProcedure,
    executionMode: normalizeMode(row.executionMode),
    siteSafetyEditMode: normalizeSiteSafetyEditMode(row.siteSafetyEditMode),
    safetyOfficerRequired: row.safetyOfficerRequired,
  };
}

export async function saveLototoOptions(
  db: Pick<Database, 'select' | 'insert' | 'update'>,
  tenantId: string,
  patch: Partial<LototoTenantOptions>,
  userId: string,
): Promise<LototoTenantOptions> {
  const current = await loadLototoOptions(db, tenantId);
  const next: LototoTenantOptions = {
    requireEvidencePhoto: patch.requireEvidencePhoto ?? current.requireEvidencePhoto,
    requireDistinctProver: patch.requireDistinctProver ?? current.requireDistinctProver,
    requireSecondApprovalBeforeIsolate:
      patch.requireSecondApprovalBeforeIsolate ?? current.requireSecondApprovalBeforeIsolate,
    allowCreatePlaceOnProcedure:
      patch.allowCreatePlaceOnProcedure ?? current.allowCreatePlaceOnProcedure,
    executionMode: patch.executionMode ? normalizeMode(patch.executionMode) : current.executionMode,
    siteSafetyEditMode:
      patch.siteSafetyEditMode !== undefined
        ? requireSiteSafetyEditMode(patch.siteSafetyEditMode)
        : current.siteSafetyEditMode,
    safetyOfficerRequired: patch.safetyOfficerRequired ?? current.safetyOfficerRequired,
  };
  const [existing] = await db
    .select({ tenantId: lototoTenantOptions.tenantId })
    .from(lototoTenantOptions)
    .where(eq(lototoTenantOptions.tenantId, tenantId));
  if (existing) {
    await db
      .update(lototoTenantOptions)
      .set({
        ...next,
        updatedBy: optionalUuid(userId),
        updatedAt: new Date(),
      })
      .where(eq(lototoTenantOptions.tenantId, tenantId));
  } else {
    await db.insert(lototoTenantOptions).values({
      tenantId,
      ...next,
      createdBy: optionalUuid(userId),
      updatedBy: optionalUuid(userId),
    });
  }
  return next;
}
