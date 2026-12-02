import { defaultIsolationTitle } from '../app/src/modules/permit/isolation-title';

describe('defaultIsolationTitle', () => {
  it('builds permit - code - title', () => {
    expect(
      defaultIsolationTitle({
        permitTitle: 'Replace pump seal',
        procedureCode: 'LOTO-P101',
        procedureTitle: 'Electrical isolation Pump P-101',
      }),
    ).toBe('Replace pump seal - LOTO-P101 - Electrical isolation Pump P-101');
  });

  it('falls back when permit title is empty', () => {
    expect(
      defaultIsolationTitle({
        permitTitle: '  ',
        procedureCode: 'LOTO-1',
        procedureTitle: 'Main feeder',
      }),
    ).toBe('Untitled permit - LOTO-1 - Main feeder');
  });

  it('omits missing procedure parts', () => {
    expect(
      defaultIsolationTitle({
        permitTitle: 'Job',
        procedureCode: 'LOTO-1',
        procedureTitle: '',
      }),
    ).toBe('Job - LOTO-1');
  });

  it('truncates to 255 characters', () => {
    const long = 'A'.repeat(300);
    expect(defaultIsolationTitle({ permitTitle: long, procedureCode: 'X', procedureTitle: 'Y' }).length).toBe(255);
  });
});
