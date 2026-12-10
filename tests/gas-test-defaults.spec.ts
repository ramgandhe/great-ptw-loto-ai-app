import { effectiveGasTests, limitIsLooser, mergeGasLimits, widerThanAny, type GasCatalogueRow, type GasPlaceLink } from '../app/src/modules/master-data/gas-test-defaults';

const area = { kind: 'work_location' as const, id: 'area', name: 'Pump Area' };
const tank = { kind: 'asset' as const, id: 'tk04', name: 'TK-04' };

describe('gas test defaults', () => {
  it('keeps the strictest limit and records which side it came from', () => {
    const merged = mergeGasLimits([
      { parameter: 'H2S', unit: 'ppm', minimum: 0, maximum: 10, source: area },
      { parameter: 'h2s', unit: 'ppm', minimum: 0, maximum: 5, source: tank },
    ]);
    expect(merged).toEqual([
      {
        parameter: 'H2S',
        unit: 'ppm',
        minimum: 0,
        maximum: 5,
        minimumSource: area,
        maximumSource: tank,
      },
    ]);
  });

  it('refuses a wider permit range and allows a tighter one', () => {
    const baseline = { minimum: 19.5, maximum: 23.5 };
    expect(limitIsLooser({ minimum: 19, maximum: 23.5 }, baseline)).toBe(true);
    expect(limitIsLooser({ minimum: 19.5, maximum: 24 }, baseline)).toBe(true);
    expect(limitIsLooser({ minimum: 20, maximum: 23 }, baseline)).toBe(false);
  });

  it('refuses a child location limit that is wider than any ancestor', () => {
    const ancestors = [
      { minimum: 0, maximum: 10 },
      { minimum: 0, maximum: 5 },
    ];
    expect(widerThanAny({ minimum: 0, maximum: 8 }, ancestors)).toBe(true);
    expect(widerThanAny({ minimum: 0, maximum: 4 }, ancestors)).toBe(false);
  });
});

const oxygen: GasCatalogueRow = {
  id: 'o2',
  name: 'Oxygen testing for confined space',
  parameter: 'Oxygen',
  unit: '%',
  minimum: 19.5,
  maximum: 23.5,
  isActive: true,
};
const h2s: GasCatalogueRow = {
  id: 'h2s',
  name: 'Hydrogen sulphide',
  parameter: 'H2S',
  unit: 'ppm',
  minimum: 0,
  maximum: 10,
  isActive: true,
};
const oxygenTight: GasCatalogueRow = {
  id: 'o2-tight',
  name: 'Oxygen at the tank',
  parameter: 'Oxygen',
  unit: '%',
  minimum: 20,
  maximum: 22,
  isActive: true,
};

describe('effective gas tests', () => {
  const catalogue = new Map([oxygen, h2s, oxygenTight].map((row) => [row.id, row]));

  function link(partial: Partial<GasPlaceLink> & Pick<GasPlaceLink, 'placeId' | 'catalogueId' | 'parameter'>): GasPlaceLink {
    return { minimum: null, maximum: null, removed: false, ...partial };
  }

  it('keeps a parent test, a narrower child range, and a second parameter', () => {
    const rows = effectiveGasTests(
      ['area', 'tank'],
      [
        link({ placeId: 'area', catalogueId: 'o2', parameter: 'Oxygen' }),
        link({ placeId: 'area', catalogueId: 'h2s', parameter: 'H2S' }),
        link({ placeId: 'tank', catalogueId: 'o2', parameter: 'Oxygen', minimum: 20, maximum: 23 }),
      ],
      catalogue,
    );
    expect(rows).toEqual([
      expect.objectContaining({ catalogueId: 'o2', parameter: 'Oxygen', minimum: 20, maximum: 23, placeId: 'tank' }),
      expect.objectContaining({ catalogueId: 'h2s', parameter: 'H2S', minimum: 0, maximum: 10, placeId: 'area' }),
    ]);
  });

  it('drops a test removed on the child and ignores a wider catalogue row', () => {
    const wide: GasCatalogueRow = { ...oxygenTight, id: 'o2-wide', minimum: 19, maximum: 23.5 };
    const withWide = new Map(catalogue);
    withWide.set(wide.id, wide);
    const removed = effectiveGasTests(
      ['area', 'tank'],
      [
        link({ placeId: 'area', catalogueId: 'o2', parameter: 'Oxygen' }),
        link({ placeId: 'tank', catalogueId: 'o2', parameter: 'Oxygen', removed: true }),
      ],
      catalogue,
    );
    const kept = effectiveGasTests(
      ['area', 'tank'],
      [
        link({ placeId: 'area', catalogueId: 'o2', parameter: 'Oxygen' }),
        link({ placeId: 'tank', catalogueId: 'o2-wide', parameter: 'Oxygen' }),
      ],
      withWide,
    );
    expect(removed).toEqual([]);
    expect(kept).toEqual([
      expect.objectContaining({ catalogueId: 'o2', minimum: 19.5, maximum: 23.5, placeId: 'area' }),
    ]);
  });

  it('adopts a different catalogue row only when its range sits inside the parent range', () => {
    const adopted = effectiveGasTests(
      ['area', 'tank'],
      [
        link({ placeId: 'area', catalogueId: 'o2', parameter: 'Oxygen' }),
        link({ placeId: 'tank', catalogueId: 'o2-tight', parameter: 'Oxygen' }),
      ],
      catalogue,
    );
    expect(adopted).toEqual([
      expect.objectContaining({ catalogueId: 'o2-tight', minimum: 20, maximum: 22, placeId: 'tank' }),
    ]);
  });

  it('omits a test whose catalogue row is inactive', () => {
    const inactive = new Map(catalogue);
    inactive.set('o2', { ...oxygen, isActive: false });
    const rows = effectiveGasTests(
      ['area'],
      [link({ placeId: 'area', catalogueId: 'o2', parameter: 'Oxygen' })],
      inactive,
    );
    expect(rows).toEqual([]);
  });
});
