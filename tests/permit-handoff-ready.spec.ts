import {
  collectHandoffLeavingErrors,
  handoffLeavingStages,
  HandoffReadyDetail,
} from '../app/src/modules/permit/permit-handoff-ready';
import { DraftPeople } from '../app/src/modules/permit/permit-draft-handoff';

const people: DraftPeople = {
  receiverId: 'r1',
  operatorId: 'o1',
  safetyOfficerId: 's1',
  hasSafetyOfficer: true,
};

const sameOperatorPeople: DraftPeople = {
  receiverId: 'r1',
  operatorId: 'r1',
  safetyOfficerId: 's1',
  hasSafetyOfficer: true,
};

function detail(overrides: Partial<HandoffReadyDetail> = {}): HandoffReadyDetail {
  const basePermit: HandoffReadyDetail['permit'] = {
    title: 'Job',
    siteId: 'site1',
    departmentId: null,
    workLocationId: 'loc1',
    locationId: null,
    workstationId: null,
    plannedStartAt: new Date('2026-01-01T08:00:00Z'),
    plannedEndAt: new Date('2026-01-01T16:00:00Z'),
    lototoRequired: true,
    gasTestingRequired: false,
    safetyApprovalComment: null,
    safetyApprovalSignedName: null,
  };
  return {
    permit: { ...basePermit, ...(overrides.permit ?? {}) },
    executors: overrides.executors ?? [{ workforceUserId: 'o1' }],
    hazards: overrides.hazards ?? [{ id: 'h1' }],
    ppe: overrides.ppe ?? [{ id: 'p1' }],
    lototo: overrides.lototo ?? [{ procedureId: 'proc1', isolationTitle: 'Isolation A' }],
    gasTesting: overrides.gasTesting ?? [],
  };
}

describe('permit handoff ready', () => {
  it('receiver → operator leaves only receiver stages', () => {
    expect(handoffLeavingStages('receiver', 'operator', people)).toEqual(['receiver']);
  });

  it('same person R+O → SO leaves receiver and operator', () => {
    expect(handoffLeavingStages('receiver', 'safety_officer', sameOperatorPeople)).toEqual([
      'receiver',
      'operator',
    ]);
  });

  it('receiver handoff requires primary executor', () => {
    const errors = collectHandoffLeavingErrors(
      detail({ executors: [] }),
      'receiver',
      'operator',
      people,
    );
    expect(errors).toContain('assign a primary executor');
  });

  it('operator handoff requires isolation names when LOTOTO is required', () => {
    const errors = collectHandoffLeavingErrors(
      detail({ lototo: [{ procedureId: 'proc1', isolationTitle: '' }] }),
      'operator',
      'safety_officer',
      people,
    );
    expect(errors).toContain('Give each new isolation a name');
  });

  it('operator handoff allows empty isolation when certificate is linked', () => {
    const errors = collectHandoffLeavingErrors(
      detail({ lototo: [{ procedureId: 'proc1', certificateId: 'cert1', isolationTitle: '' }] }),
      'operator',
      'ready_for_review',
      { ...people, hasSafetyOfficer: false, safetyOfficerId: null },
    );
    expect(errors).not.toContain('Give each new isolation a name');
  });

  it('same person R+O → SO validates work place schedule and site safety', () => {
    const errors = collectHandoffLeavingErrors(
      detail({
        permit: {
          title: '',
          siteId: null,
          departmentId: null,
          workLocationId: null,
          locationId: null,
          workstationId: null,
          plannedStartAt: null,
          plannedEndAt: null,
          lototoRequired: false,
          gasTestingRequired: false,
          safetyApprovalComment: null,
          safetyApprovalSignedName: null,
        },
        hazards: [],
        ppe: [],
        lototo: [],
      }),
      'receiver',
      'safety_officer',
      sameOperatorPeople,
    );
    expect(errors).toEqual(
      expect.arrayContaining([
        'title is required',
        'site is required',
        'work location is required',
        'planned start and end are required',
        'at least one hazard is required',
      ]),
    );
    expect(errors).not.toContain('at least one PPE item is required');
  });
});
