import {
  formToSavePayload,
  fromStoredStep,
  permitDetailToForm,
  toDateInputValue,
  toStoredStep,
} from '../mobile/src/lib/permit/form';
import type { PermitDetail } from '../mobile/src/lib/permit/types';

describe('mobile permit form (S0a)', () => {
  it('round-trips a stored instant through the local date field without shifting it', () => {
    // Fails with the old UTC slice in any time zone other than UTC (this machine runs IST).
    const stored = '2026-10-02T02:30:00.000Z';
    expect(new Date(toDateInputValue(stored)).toISOString()).toBe(stored);
    expect(toDateInputValue(null)).toBe('');
    expect(toDateInputValue('not a date')).toBe('');
  });

  it('uses the same stored step index as the web editor, including the forms step (S6)', () => {
    // Web and mobile: 0 basic, 1 location, 2 on-site, 3 crew, 4 forms, 5 safety approval, 6 review.
    expect([0, 1, 2, 3, 4, 5, 9, -1].map(fromStoredStep)).toEqual([0, 1, 2, 3, 4, 5, 6, 0]);
    expect([0, 1, 2, 3, 4, 5, 6].map(toStoredStep)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('keeps saved LOTOTO details and strips fields the API refuses', () => {
    const detail = {
      permit: {
        permitTypeId: 'type-1',
        title: 'Pump seal',
        workScope: null,
        plantId: null,
        departmentId: null,
        locationId: null,
        workstationId: null,
        machineryId: null,
        siteId: 'site-1',
        workLocationId: 'loc-1',
        lototoRequired: true,
        gasTestingRequired: true,
        plannedStartAt: null,
        plannedEndAt: null,
      },
      draft: { currentStep: 2, formSnapshot: null },
      hazards: [],
      ppe: [],
      lototo: [
        {
          procedureId: 'proc-1',
          extraPoints: [
            {
              pointCode: 'EP-1',
              energyType: 'electrical',
              magnitude: '415V',
              locationText: 'MCC',
              action: 'Isolate',
              device: 'Lock',
              verificationMethod: 'Meter',
              id: 'db-extra',
              instanceId: 'db-instance',
            },
          ],
          stepNa: [{ basePointId: 'bp-1', extraPointCode: null, reason: 'Already isolated', id: 'db-na' }],
          crew: [{ workforceUserId: 'crew-1' }],
          verifiers: [{ workforceUserId: 'ver-1' }],
        },
      ],
      gasTesting: [
        {
          gasTestingCatalogueId: 'gas-1',
          parameter: 'Oxygen',
          unit: '%',
          minimum: 19.5,
          maximum: 23.5,
          sourceName: 'Plant A',
        },
      ],
      assets: [{ assetId: 'asset-1' }],
      executors: [{ workforceUserId: 'op-1', isPrimary: true }],
      attachments: [],
    } as unknown as PermitDetail;

    const form = permitDetailToForm(detail);
    expect(form.lototo[0]?.extraPoints).toEqual(detail.lototo?.[0]?.extraPoints);
    expect(form.lototo[0]?.stepNa).toEqual([{ basePointId: 'bp-1', reason: 'Already isolated' }]);
    expect(form.lototo[0]?.crew).toEqual([{ workforceUserId: 'crew-1' }]);
    expect(form.lototo[0]?.verifiers).toEqual([{ workforceUserId: 'ver-1' }]);

    const payload = formToSavePayload(form);
    expect(payload.assetIds).toEqual(['asset-1']);
    expect(payload.lototo?.[0]?.extraPoints).toEqual([
      {
        pointCode: 'EP-1',
        energyType: 'electrical',
        magnitude: '415V',
        locationText: 'MCC',
        action: 'Isolate',
        device: 'Lock',
        verificationMethod: 'Meter',
      },
    ]);
    expect(payload.gasTesting?.[0]).not.toHaveProperty('sourceName');

    const operatorPayload = formToSavePayload(form, { executorOnly: true });
    expect(operatorPayload).not.toHaveProperty('assetIds');
    expect(operatorPayload.lototo?.[0]?.verifiers).toEqual([{ workforceUserId: 'ver-1' }]);
  });
});
