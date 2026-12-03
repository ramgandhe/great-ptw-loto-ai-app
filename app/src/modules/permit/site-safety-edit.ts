import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { isTenantPrivileged } from '../../common/constants/tenant-roles';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';

export const SITE_SAFETY_EDIT_MODES = ['none', 'partial', 'full'] as const;
export type SiteSafetyEditMode = (typeof SITE_SAFETY_EDIT_MODES)[number];

export function normalizeSiteSafetyEditMode(value: string | null | undefined): SiteSafetyEditMode {
  if (value === 'partial' || value === 'full') return value;
  return 'none';
}

/** Owner + Admin (and platform-admin). Approver is not exempt for v1. */
export function isSiteSafetyEditExempt(user: AuthenticatedUser): boolean {
  return isTenantPrivileged(user.roles) || user.roles.includes('platform-admin');
}

export type SiteSafetyBaseline = {
  hazardIds: string[];
  ppeIds: string[];
  gasCatalogueIds: string[];
  gasLimits: Record<string, { minimum: number; maximum: number }>;
  lototoRequired: boolean;
  lototoProcedureIds: string[];
};

export type SiteSafetyHazardState = {
  hazardCategoryId?: string | null;
  customKey?: string | null;
  omittedRisks?: string[] | null;
  omittedConsequences?: string[] | null;
  omittedControls?: string[] | null;
  extraRisks?: string[] | null;
  extraConsequences?: string[] | null;
  extraControls?: string[] | null;
};

export type SiteSafetyState = {
  hazards: SiteSafetyHazardState[];
  ppe: Array<{ ppeCatalogueId: string }>;
  gasTestingRequired: boolean;
  gasTesting: Array<{
    gasTestingCatalogueId?: string | null;
    minimum?: number | null;
    maximum?: number | null;
    removedReason?: string | null;
    parameter?: string | null;
  }>;
  lototoRequired: boolean;
  lototo: Array<{
    procedureId: string;
    certificateId?: string | null;
    extraPoints?: unknown[] | null;
  }>;
  /** Prior draft LOTOTO rows — used to lock existing-vs-new isolation pick. */
  previousLototo?: Array<{
    procedureId: string;
    certificateId?: string | null;
  }>;
};

function lines(values?: string[] | null): string[] {
  return (values ?? []).map((value) => value.trim()).filter(Boolean);
}

function isPristineConfiguredHazard(row: SiteSafetyHazardState): boolean {
  return (
    lines(row.omittedRisks).length === 0 &&
    lines(row.omittedConsequences).length === 0 &&
    lines(row.omittedControls).length === 0 &&
    lines(row.extraRisks).length === 0 &&
    lines(row.extraConsequences).length === 0 &&
    lines(row.extraControls).length === 0
  );
}

function sameNumber(a: number | null | undefined, b: number): boolean {
  return a != null && Number(a) === Number(b);
}

/**
 * Enforces Partial/Full Site Safety rules against the current place baseline.
 * Call only for locked (non-exempt) users when mode is partial or full.
 */
export function assertSiteSafetyEditAllowed(
  mode: SiteSafetyEditMode,
  state: SiteSafetyState,
  baseline: SiteSafetyBaseline,
): void {
  if (mode === 'none') return;

  const selectedHazardIds = new Set(
    state.hazards.map((row) => row.hazardCategoryId).filter((id): id is string => Boolean(id)),
  );
  const customHazards = state.hazards.filter((row) => !row.hazardCategoryId && (row.customKey || lines(row.extraRisks).length));
  const selectedPpeIds = new Set(state.ppe.map((row) => row.ppeCatalogueId).filter(Boolean));
  const activeGasIds = new Set(
    state.gasTesting
      .filter((row) => row.gasTestingCatalogueId && !row.removedReason?.trim())
      .map((row) => row.gasTestingCatalogueId as string),
  );
  const handGas = state.gasTesting.filter((row) => !row.gasTestingCatalogueId && row.parameter?.trim());
  const selectedLototoIds = new Set(state.lototo.map((row) => row.procedureId).filter(Boolean));
  const baselineHazards = new Set(baseline.hazardIds);
  const baselinePpe = new Set(baseline.ppeIds);
  const baselineGas = new Set(baseline.gasCatalogueIds);
  const baselineLototo = new Set(baseline.lototoProcedureIds);

  for (const id of baseline.hazardIds) {
    if (!selectedHazardIds.has(id)) {
      throw new ForbiddenException('Site Safety restriction: keep every configured hazard selected');
    }
  }
  for (const row of state.hazards) {
    if (!row.hazardCategoryId || !baselineHazards.has(row.hazardCategoryId)) continue;
    if (!isPristineConfiguredHazard(row)) {
      throw new ForbiddenException(
        'Site Safety restriction: configured hazard details cannot be changed',
      );
    }
  }

  for (const id of baseline.ppeIds) {
    if (!selectedPpeIds.has(id)) {
      throw new ForbiddenException('Site Safety restriction: keep every configured PPE item selected');
    }
  }

  if (baseline.gasCatalogueIds.length > 0) {
    if (!state.gasTestingRequired) {
      throw new ForbiddenException('Site Safety restriction: gas testing is required for this place');
    }
    for (const id of baseline.gasCatalogueIds) {
      if (!activeGasIds.has(id)) {
        throw new ForbiddenException('Site Safety restriction: keep every configured gas test');
      }
      const row = state.gasTesting.find((item) => item.gasTestingCatalogueId === id);
      const limits = baseline.gasLimits[id];
      if (!row || !limits) continue;
      if (!sameNumber(row.minimum, limits.minimum) || !sameNumber(row.maximum, limits.maximum)) {
        throw new ForbiddenException('Site Safety restriction: configured gas limits cannot be changed');
      }
      if (row.removedReason?.trim()) {
        throw new ForbiddenException('Site Safety restriction: configured gas tests cannot be removed');
      }
    }
  }

  if (baseline.lototoRequired) {
    if (!state.lototoRequired) {
      throw new ForbiddenException('Site Safety restriction: LOTOTO is required for this place');
    }
    for (const id of baseline.lototoProcedureIds) {
      if (!selectedLototoIds.has(id)) {
        throw new ForbiddenException('Site Safety restriction: keep every configured LOTOTO procedure');
      }
    }
  }

  for (const row of state.lototo) {
    if (!baselineLototo.has(row.procedureId)) continue;
    if ((row.extraPoints ?? []).length > 0) {
      throw new ForbiddenException(
        'Site Safety restriction: extra isolation points are not allowed on configured LOTOTO procedures',
      );
    }
  }

  if (state.previousLototo) {
    const previousByProcedure = new Map(
      state.previousLototo.map((row) => [row.procedureId, row.certificateId?.trim() || '']),
    );
    for (const row of state.lototo) {
      if (!row.procedureId) continue;
      const lockPick = mode === 'full' || baselineLototo.has(row.procedureId);
      if (!lockPick) continue;
      if (!previousByProcedure.has(row.procedureId)) continue;
      const previousCertificate = previousByProcedure.get(row.procedureId) ?? '';
      const nextCertificate = row.certificateId?.trim() || '';
      if (previousCertificate !== nextCertificate) {
        throw new ForbiddenException(
          'Site Safety restriction: isolation selection cannot be changed for locked LOTOTO procedures',
        );
      }
    }
  }

  if (mode === 'partial') {
    return;
  }

  // Full: no extras beyond the place baseline.
  if (customHazards.length > 0) {
    throw new ForbiddenException('Site Safety restriction: custom hazards are not allowed');
  }
  for (const id of selectedHazardIds) {
    if (!baselineHazards.has(id)) {
      throw new ForbiddenException('Site Safety restriction: only configured hazards are allowed');
    }
  }
  for (const id of selectedPpeIds) {
    if (!baselinePpe.has(id)) {
      throw new ForbiddenException('Site Safety restriction: only configured PPE is allowed');
    }
  }

  if (baseline.gasCatalogueIds.length === 0) {
    if (state.gasTestingRequired || activeGasIds.size > 0 || handGas.length > 0) {
      throw new ForbiddenException('Site Safety restriction: gas testing cannot be added for this place');
    }
  } else {
    if (handGas.length > 0) {
      throw new ForbiddenException('Site Safety restriction: only configured gas tests are allowed');
    }
    for (const id of activeGasIds) {
      if (!baselineGas.has(id)) {
        throw new ForbiddenException('Site Safety restriction: only configured gas tests are allowed');
      }
    }
  }

  if (!baseline.lototoRequired) {
    if (state.lototoRequired || selectedLototoIds.size > 0) {
      throw new ForbiddenException('Site Safety restriction: LOTOTO cannot be added for this place');
    }
  } else {
    for (const id of selectedLototoIds) {
      if (!baselineLototo.has(id)) {
        throw new ForbiddenException('Site Safety restriction: only configured LOTOTO procedures are allowed');
      }
    }
  }
}

export function requireSiteSafetyEditMode(value: unknown): SiteSafetyEditMode {
  if (value === undefined || value === null || value === '') return 'none';
  if (typeof value === 'string' && (SITE_SAFETY_EDIT_MODES as readonly string[]).includes(value)) {
    return value as SiteSafetyEditMode;
  }
  throw new BadRequestException('siteSafetyEditMode must be none, partial, or full');
}
