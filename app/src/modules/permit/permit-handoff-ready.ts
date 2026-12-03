import { stageOrder, type DraftHolder, type DraftPeople } from './permit-draft-handoff';

/** Minimal shape for forward-handoff completeness checks. */
export type HandoffReadyDetail = {
  permit: {
    title: string | null;
    siteId: string | null;
    departmentId: string | null;
    workLocationId: string | null;
    locationId: string | null;
    workstationId: string | null;
    plannedStartAt: Date | null;
    plannedEndAt: Date | null;
    lototoRequired: boolean;
    gasTestingRequired: boolean;
    safetyApprovalComment: string | null;
    safetyApprovalSignedName: string | null;
  };
  executors: unknown[];
  hazards: unknown[];
  ppe: unknown[];
  lototo: Array<{
    procedureId: string;
    certificateId?: string | null;
    isolationTitle?: string | null;
  }>;
  gasTesting: Array<{ removedReason?: string | null }>;
};

/** Stages the current holder leaves when moving from → to. */
export function handoffLeavingStages(
  from: DraftHolder,
  to: DraftHolder,
  people: DraftPeople,
): DraftHolder[] {
  const order = stageOrder(people);
  const fromIndex = order.indexOf(from);
  const toIndex = order.indexOf(to);
  return order.slice(Math.max(fromIndex, 0), toIndex < 0 ? order.length : toIndex);
}

/**
 * Completeness errors for sections left by a forward handoff.
 * Draft save stays lenient; these run only at handoff (and submit when collapsing stages).
 */
export function collectHandoffLeavingErrors(
  detail: HandoffReadyDetail,
  from: DraftHolder,
  to: DraftHolder,
  people: DraftPeople,
): string[] {
  const { permit, executors, hazards, ppe, lototo, gasTesting } = detail;
  const leaving = handoffLeavingStages(from, to, people);
  const errors: string[] = [];

  if (leaving.includes('receiver')) {
    if (!permit.title?.trim()) errors.push('title is required');
    if (!permit.siteId && !permit.departmentId) errors.push('site is required');
    if (!permit.workLocationId && !permit.locationId) errors.push('work location is required');
    if (!permit.plannedStartAt || !permit.plannedEndAt) {
      errors.push('planned start and end are required');
    }
    if (executors.length === 0) errors.push('assign a primary executor');
  }

  if (leaving.includes('operator')) {
    if (!permit.workLocationId && !permit.workstationId) {
      errors.push('work location is required');
    }
    if (hazards.length === 0) errors.push('at least one hazard is required');
    if (ppe.length === 0) errors.push('at least one PPE item is required');
    if (permit.lototoRequired) {
      if (lototo.length === 0) {
        errors.push('at least one LOTOTO procedure is required');
      }
      for (const item of lototo) {
        if (item.certificateId?.trim()) continue;
        if (!item.isolationTitle?.trim()) {
          errors.push('Give each new isolation a name');
          break;
        }
      }
    }
    if (permit.gasTestingRequired) {
      const active = gasTesting.filter((row) => !row.removedReason?.trim());
      if (active.length === 0) {
        errors.push('at least one gas testing item is required');
      }
    }
  }

  if (leaving.includes('safety_officer')) {
    if (!permit.safetyApprovalComment?.trim() || !permit.safetyApprovalSignedName?.trim()) {
      errors.push('Safety Approval comment and typed name are required');
    }
  }

  return errors;
}
