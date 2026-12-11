import { fromStoredStep, toDateInputValue, toStoredStep } from '../mobile/src/lib/permit/form';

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
});
