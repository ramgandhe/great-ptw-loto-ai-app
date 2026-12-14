import { SETUP_AREAS, SETUP_STEPS, areaOf, configurationGaps, setupStepsFor } from '../frontend/src/lib/organisation/setup';

describe('organisation setup areas (S3)', () => {
  it('puts every setup step in exactly one area', () => {
    const inAreas = SETUP_AREAS.flatMap((area) => area.steps);
    expect([...inAreas].sort()).toEqual(SETUP_STEPS.map((step) => step.key).sort());
    expect(new Set(inAreas).size).toBe(inAreas.length);
    expect(areaOf('work-locations')).toBe('sites');
    expect(areaOf('workflows')).toBe('people');
  });

  it('lists required steps with nothing recorded, separately from steps that could not be checked', () => {
    const measures = Object.fromEntries(SETUP_STEPS.map((step) => [step.key, step.key === 'profile' ? 1 : 1]));
    expect(configurationGaps(measures)).toEqual({ missing: [], unknown: [] });

    const { missing, unknown } = configurationGaps({ ...measures, sites: 0, assets: 0, workflows: undefined });
    // Assets are optional, so an empty list is not a gap; a failed read is unknown, never "missing".
    expect(missing.map((step) => step.key)).toEqual(['sites']);
    expect(unknown.map((step) => step.key)).toEqual(['workflows']);
  });

  it('treats a profile without name as a gap', () => {
    const measures = Object.fromEntries(SETUP_STEPS.map((step) => [step.key, 1]));
    expect(configurationGaps({ ...measures, profile: 0 }).missing.map((step) => step.key)).toEqual(['profile']);
  });

  it('leaves an empty safety checklist list optional, and drops the step when the switch is off', () => {
    const measures = Object.fromEntries(SETUP_STEPS.map((step) => [step.key, 1]));
    expect(configurationGaps({ ...measures, checklists: 0 }).missing.map((step) => step.key)).toEqual([]);
    const hidden = setupStepsFor({ orgSafetyChecklists: false });
    expect(hidden.some((step) => step.key === 'checklists')).toBe(false);
    const gaps = configurationGaps({ ...measures, checklists: undefined }, hidden);
    expect(gaps.missing.map((step) => step.key)).not.toContain('checklists');
    expect(gaps.unknown.map((step) => step.key)).not.toContain('checklists');
  });
});
