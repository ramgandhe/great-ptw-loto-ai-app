import { hasAnyRole } from "@/lib/auth/rbac";

export type SiteSafetyEditMode = "none" | "partial" | "full";

const EXEMPT_ROLES = ["tenant-owner", "tenant-admin", "platform-admin"] as const;

export function isSiteSafetyEditExempt(roles: readonly string[]): boolean {
  return hasAnyRole(roles, EXEMPT_ROLES);
}

export function effectiveSiteSafetyEditMode(
  mode: SiteSafetyEditMode | null | undefined,
  roles: readonly string[],
): SiteSafetyEditMode {
  if (!mode || mode === "none" || isSiteSafetyEditExempt(roles)) return "none";
  return mode;
}

/** Whether a configured (baseline) hazard row is locked for detail edits. */
export function isConfiguredHazardLocked(
  mode: SiteSafetyEditMode,
  hazardCategoryId: string | null | undefined,
  baselineHazardIds: Set<string>,
): boolean {
  if (mode === "none" || !hazardCategoryId) return false;
  return baselineHazardIds.has(hazardCategoryId);
}

export function canToggleHazard(
  mode: SiteSafetyEditMode,
  hazardCategoryId: string,
  selected: boolean,
  baselineHazardIds: Set<string>,
): boolean {
  if (mode === "none") return true;
  if (mode === "full") {
    // Heal only: may turn missing baseline items on; cannot remove or add extras.
    return baselineHazardIds.has(hazardCategoryId) && !selected;
  }
  // Partial: cannot untick baseline; can tick extras.
  if (baselineHazardIds.has(hazardCategoryId) && selected) return false;
  return true;
}

export function canAddCustomHazard(mode: SiteSafetyEditMode): boolean {
  return mode === "none" || mode === "partial";
}

export function canTogglePpe(
  mode: SiteSafetyEditMode,
  ppeCatalogueId: string,
  selected: boolean,
  baselinePpeIds: Set<string>,
): boolean {
  if (mode === "none") return true;
  if (mode === "full") {
    return baselinePpeIds.has(ppeCatalogueId) && !selected;
  }
  if (baselinePpeIds.has(ppeCatalogueId) && selected) return false;
  return true;
}

export function canToggleLototoRequired(mode: SiteSafetyEditMode, baselineRequired: boolean, currentlyOn: boolean): boolean {
  if (mode === "none") return true;
  if (mode === "full") {
    return baselineRequired && !currentlyOn;
  }
  if (baselineRequired && currentlyOn) return false;
  return true;
}

export function canToggleLototoProcedure(
  mode: SiteSafetyEditMode,
  procedureId: string,
  selected: boolean,
  baselineProcedureIds: Set<string>,
): boolean {
  if (mode === "none") return true;
  if (mode === "full") {
    return baselineProcedureIds.has(procedureId) && !selected;
  }
  if (baselineProcedureIds.has(procedureId) && selected) return false;
  return true;
}

/** The procedure on a row stays locked. Choosing an existing isolation does not. */
export function canChangeLototoProcedureChoice(
  mode: SiteSafetyEditMode,
  procedureId: string,
  baselineProcedureIds: Set<string>,
): boolean {
  if (mode === "none") return true;
  if (mode === "full") return false;
  return !baselineProcedureIds.has(procedureId);
}

export function canToggleGasRequired(mode: SiteSafetyEditMode, baselineHasGas: boolean, currentlyOn: boolean): boolean {
  if (mode === "none") return true;
  if (mode === "full") {
    return baselineHasGas && !currentlyOn;
  }
  if (baselineHasGas && currentlyOn) return false;
  return true;
}

/** Restore a removed configured gas row (allowed whenever baseline includes it). */
export function canRestoreGasRow(
  mode: SiteSafetyEditMode,
  catalogueId: string | null | undefined,
  baselineGasIds: Set<string>,
): boolean {
  if (mode === "none") return true;
  if (!catalogueId) return true;
  return baselineGasIds.has(catalogueId);
}

export function canEditConfiguredGasRow(
  mode: SiteSafetyEditMode,
  catalogueId: string | null | undefined,
  baselineGasIds: Set<string>,
): boolean {
  if (mode === "none") return true;
  if (mode === "full") return false;
  if (!catalogueId) return true;
  return !baselineGasIds.has(catalogueId);
}

export function canAddGasParameter(mode: SiteSafetyEditMode): boolean {
  return mode === "none" || mode === "partial";
}

export function canRemoveGasRow(
  mode: SiteSafetyEditMode,
  catalogueId: string | null | undefined,
  baselineGasIds: Set<string>,
): boolean {
  if (mode === "none") return true;
  if (mode === "full") return false;
  if (catalogueId && baselineGasIds.has(catalogueId)) return false;
  return true;
}
