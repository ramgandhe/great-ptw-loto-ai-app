import {
  assertSiteSafetyEditAllowed,
  assertTemplateCopyUnchanged,
  assertTemplateSafetyOfficersKept,
  normalizeSiteSafetyEditMode,
  type SiteSafetyBaseline,
  type SiteSafetyState,
} from '../app/src/modules/permit/site-safety-edit';

const baseline: SiteSafetyBaseline = {
  hazardIds: ['h1'],
  ppeIds: ['p1'],
  gasCatalogueIds: ['g1'],
  gasLimits: { g1: { minimum: 0, maximum: 10 } },
  lototoRequired: true,
  lototoProcedureIds: ['proc1'],
};

function state(overrides: Partial<SiteSafetyState> = {}): SiteSafetyState {
  return {
    hazards: [{ hazardCategoryId: 'h1' }],
    ppe: [{ ppeCatalogueId: 'p1' }],
    gasTestingRequired: true,
    gasTesting: [{ gasTestingCatalogueId: 'g1', minimum: 0, maximum: 10 }],
    lototoRequired: true,
    lototo: [{ procedureId: 'proc1' }],
    ...overrides,
  };
}

describe('site-safety-edit', () => {
  it('normalizes unknown modes to none', () => {
    expect(normalizeSiteSafetyEditMode(undefined)).toBe('none');
    expect(normalizeSiteSafetyEditMode('partial')).toBe('partial');
    expect(normalizeSiteSafetyEditMode('full')).toBe('full');
  });

  it('allows none without checking', () => {
    expect(() => assertSiteSafetyEditAllowed('none', state({ hazards: [] }), baseline)).not.toThrow();
  });

  it('partial rejects missing baseline hazard', () => {
    expect(() => assertSiteSafetyEditAllowed('partial', state({ hazards: [] }), baseline)).toThrow(
      /configured hazard/i,
    );
  });

  it('partial allows extra hazards and PPE', () => {
    expect(() =>
      assertSiteSafetyEditAllowed(
        'partial',
        state({
          hazards: [{ hazardCategoryId: 'h1' }, { hazardCategoryId: 'h2' }],
          ppe: [{ ppeCatalogueId: 'p1' }, { ppeCatalogueId: 'p2' }],
        }),
        baseline,
      ),
    ).not.toThrow();
  });

  it('partial rejects edited configured hazard details', () => {
    expect(() =>
      assertSiteSafetyEditAllowed(
        'partial',
        state({ hazards: [{ hazardCategoryId: 'h1', omittedRisks: ['r1'] }] }),
        baseline,
      ),
    ).toThrow(/hazard details/i);
  });

  it('full rejects extras', () => {
    expect(() =>
      assertSiteSafetyEditAllowed(
        'full',
        state({ hazards: [{ hazardCategoryId: 'h1' }, { hazardCategoryId: 'h2' }] }),
        baseline,
      ),
    ).toThrow(/only configured hazards/i);
  });

  it('full rejects turning LOTOTO off when required', () => {
    expect(() =>
      assertSiteSafetyEditAllowed('full', state({ lototoRequired: false, lototo: [] }), baseline),
    ).toThrow(/LOTOTO is required/i);
  });

  it('partial rejects removing configured gas', () => {
    expect(() =>
      assertSiteSafetyEditAllowed(
        'partial',
        state({
          gasTesting: [{ gasTestingCatalogueId: 'g1', minimum: 0, maximum: 10, removedReason: 'n/a' }],
        }),
        baseline,
      ),
    ).toThrow(/configured gas/i);
  });

  it('allows changing the existing isolation on a configured LOTOTO procedure', () => {
    expect(() =>
      assertSiteSafetyEditAllowed(
        'partial',
        state({ lototo: [{ procedureId: 'proc1', certificateId: 'cert-2' }] }),
        baseline,
      ),
    ).not.toThrow();
    expect(() =>
      assertSiteSafetyEditAllowed(
        'full',
        state({ lototo: [{ procedureId: 'proc1', certificateId: 'cert-2' }] }),
        baseline,
      ),
    ).not.toThrow();
  });
});

const copy = {
  permitTypeId: 'type-1',
  workLocationId: 'loc-1',
  assetIds: ['b', 'a'],
  lototoRequired: true,
  gasTestingRequired: true,
  hazards: [{ hazardCategoryId: 'h1' }],
  ppe: [{ ppeCatalogueId: 'p1', quantity: 1 }],
  gasTesting: [{ gasTestingCatalogueId: 'g1', minimum: 0, maximum: 10 }],
  lototo: [{ procedureId: 'proc1', crew: [{ workforceUserId: 'u1' }] }],
};

describe('template copy lock', () => {
  it('treats the same copy as unchanged, including asset order', () => {
    expect(() => assertTemplateCopyUnchanged(copy, { ...copy, assetIds: ['a', 'b'] })).not.toThrow();
  });

  it('rejects a change to a copied field', () => {
    expect(() => assertTemplateCopyUnchanged(copy, { ...copy, permitTypeId: 'type-2' })).toThrow(/template/);
  });

  it('allows a PPE quantity change and an isolation crew change', () => {
    expect(() =>
      assertTemplateCopyUnchanged(copy, {
        ...copy,
        ppe: [{ ppeCatalogueId: 'p1', quantity: 4 }],
        lototo: [{ procedureId: 'proc1', crew: [{ workforceUserId: 'u2' }, { workforceUserId: 'u3' }] }],
      }),
    ).not.toThrow();
  });

  it('treats a catalogue gas test sent without its parameter and unit as unchanged', () => {
    const saved = { ...copy, gasTesting: [{ gasTestingCatalogueId: 'g1', parameter: 'Oxygen', unit: '%', minimum: 0, maximum: 10 }] };
    expect(() =>
      assertTemplateCopyUnchanged(saved, { ...copy, gasTesting: [{ gasTestingCatalogueId: 'g1', minimum: 0, maximum: 10 }] }),
    ).not.toThrow();
    expect(() =>
      assertTemplateCopyUnchanged(saved, { ...copy, gasTesting: [{ gasTestingCatalogueId: 'g1', minimum: 0, maximum: 12 }] }),
    ).toThrow(/template/);
  });

  it('still compares the parameter of a hand-added gas test', () => {
    const saved = { ...copy, gasTesting: [{ parameter: 'H2S', unit: 'ppm', minimum: 0, maximum: 5 }] };
    expect(() =>
      assertTemplateCopyUnchanged(saved, { ...copy, gasTesting: [{ parameter: 'CO', unit: 'ppm', minimum: 0, maximum: 5 }] }),
    ).toThrow(/template/);
  });

  it('rejects a PPE line change and an extra isolation point', () => {
    expect(() => assertTemplateCopyUnchanged(copy, { ...copy, ppe: [] })).toThrow(/template/);
    expect(() =>
      assertTemplateCopyUnchanged(copy, {
        ...copy,
        lototo: [{ procedureId: 'proc1', extraPoints: [{ pointCode: 'EP-1' }], crew: [] }],
      }),
    ).toThrow(/template/);
  });

  it('keeps template safety officers and allows an added one to be dropped', () => {
    expect(() => assertTemplateSafetyOfficersKept(['so-1'], ['so-1', 'so-2'])).not.toThrow();
    expect(() => assertTemplateSafetyOfficersKept(['so-1'], ['so-2'])).toThrow(/template/);
  });
});
