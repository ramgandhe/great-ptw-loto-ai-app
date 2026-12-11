import { buildWorkQueue } from '../mobile/src/lib/work-queue';
import type { PermitRecord } from '../mobile/src/lib/permit/types';

const permit = (id: string, status: string) => ({ id, status, title: id }) as PermitRecord;

describe('mobile Needs you (S6)', () => {
  it('sends each person to the screen that does their job, with the web app\'s verbs', () => {
    const items = buildWorkQueue(['permit-receiver'], [permit('d', 'draft'), permit('x', 'rejected'), permit('c', 'execution_completed')], [
      { permit: permit('r', 'pending_approval') } as never,
    ]);
    expect(items.map((i) => [i.action, i.href])).toEqual([
      ['revise', '/permits/x/edit'],
      ['review', '/approvals/r'],
      ['approve-completion', '/closure/c'],
      ['finish-draft', '/permits/d/edit'],
    ]);
    const operator = buildWorkQueue(['permit-operator'], [permit('d', 'draft'), permit('a', 'active')], []);
    expect(operator.map((i) => i.action)).toEqual(['log-progress', 'site-details']);
    expect(buildWorkQueue(['viewer'], [permit('d', 'draft')], [])).toEqual([]);
    const waiting = { ...permit('e', 'execution_completed'), lototoRequired: true, lototoRestored: false };
    expect(buildWorkQueue(['permit-receiver'], [waiting], []).map((item) => item.action)).toEqual([]);
    expect(buildWorkQueue(['permit-operator'], [waiting], []).map((item) => item.action)).toEqual(['restore-energy']);
  });
});
