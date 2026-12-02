import { placeLototoPlan } from '../app/src/modules/place/place-lototo-plan';

describe('placeLototoPlan', () => {
  const location = {
    id: 'loc-1',
    lototoRequired: true,
    lototoProcedureIds: ['p-loc', 'p-shared'],
  };
  const assets = [
    { id: 'a1', lototoRequired: true, lototoProcedureIds: ['p-a1', 'p-shared'] },
    { id: 'a2', lototoRequired: false, lototoProcedureIds: ['p-ignored'] },
    { id: 'a3', lototoRequired: true, lototoProcedureIds: ['p-a3'] },
  ];

  it('returns not required when nothing is selected', () => {
    expect(placeLototoPlan({ location: null, assets, assetIds: [] })).toEqual({
      required: false,
      procedureIds: [],
    });
  });

  it('ORs required across location and selected assets and unions procedures', () => {
    expect(placeLototoPlan({ location, assets, assetIds: ['a1', 'a2'] })).toEqual({
      required: true,
      procedureIds: ['p-loc', 'p-shared', 'p-a1'],
    });
  });

  it('turns required on from an asset alone', () => {
    expect(
      placeLototoPlan({
        location: { id: 'loc-1', lototoRequired: false, lototoProcedureIds: [] },
        assets,
        assetIds: ['a3'],
      }),
    ).toEqual({ required: true, procedureIds: ['p-a3'] });
  });

  it('ignores unselected assets', () => {
    expect(placeLototoPlan({ location: { ...location, lototoRequired: false }, assets, assetIds: [] })).toEqual({
      required: false,
      procedureIds: [],
    });
  });
});
