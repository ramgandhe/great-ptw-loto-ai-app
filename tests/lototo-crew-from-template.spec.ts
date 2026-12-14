import type { PermitTemplate } from '../frontend/src/lib/organisation/templates';
import {
  applyCreatePeopleDefaults,
  formFromPermitTemplate,
  lototoCrewWithOperator,
} from '../frontend/src/lib/permit/form';

function template(overrides: Partial<PermitTemplate> = {}): PermitTemplate {
  return {
    id: 'tmpl',
    name: 'Hot work',
    code: 'HW',
    description: null,
    status: 'published',
    permitTypeId: 'type-1',
    workLocationId: 'loc-1',
    updatedAt: '2026-01-01T00:00:00.000Z',
    assetIds: [],
    allowReceiverAsOperator: false,
    operatorUserId: 'op-1',
    hazards: [],
    ppe: [],
    lototo: [
      { procedureId: 'proc-1', crewUserIds: ['op-1', 'crew-1', 'op-1', ''] },
      { procedureId: 'proc-2', crewUserIds: [] },
    ],
    gasTests: [],
    safetyOfficerIds: [],
    crew: [],
    ...overrides,
  };
}

function crewOf(form: ReturnType<typeof formFromPermitTemplate>, procedureId: string) {
  return form.lototo.find((row) => row.procedureId === procedureId)?.crew.map((row) => row.workforceUserId);
}

describe('template isolation crew', () => {
  it('puts the assigned operator first and keeps the template crew once each', () => {
    const form = lototoCrewWithOperator(formFromPermitTemplate(template(), 'site-1'));
    expect(crewOf(form, 'proc-1')).toEqual(['op-1', 'crew-1']);
    expect(crewOf(form, 'proc-2')).toEqual(['op-1']);
  });

  it('uses the receiver as the operator when the template allows it', () => {
    const form = lototoCrewWithOperator(
      applyCreatePeopleDefaults(formFromPermitTemplate(template({ allowReceiverAsOperator: true }), 'site-1'), {
        userId: 'receiver-1',
        roles: ['permit-operator'],
        safetyOfficerRequired: false,
        allowReceiverAsOperator: true,
      }),
    );
    expect(crewOf(form, 'proc-1')).toEqual(['receiver-1', 'op-1', 'crew-1']);
    expect(crewOf(form, 'proc-2')).toEqual(['receiver-1']);
  });

  it('leaves the template crew when no operator is assigned', () => {
    const form = lototoCrewWithOperator(
      formFromPermitTemplate(template({ operatorUserId: null, lototo: [{ procedureId: 'proc-1', crewUserIds: ['crew-1'] }] }), 'site-1'),
    );
    expect(crewOf(form, 'proc-1')).toEqual(['crew-1']);
  });
});
