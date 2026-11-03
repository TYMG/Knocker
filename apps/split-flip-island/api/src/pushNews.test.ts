// Who hears about what (push.ts newsFor). Nov 3: machine problem reports go to every admin.
import { describe, expect, it } from 'vitest';
import { newsFor } from './push.js';
import type { League } from './leagueStore.js';

const league = (reports: { id: string; teamId: string; problem: string; note?: string; at: string }[] = []) => ({
  lines: [], forfeits: [], challenges: [], checkIns: {}, weeks: [], message: null, waitlist: [], subAsks: [],
  teams: [{ teamId: 't1', teamName: 'Flip City' }],
  machines: [{ machineId: 'm1', name: 'Godzilla', reports }]
}) as unknown as League;

describe('push news', () => {
  it('tells every admin about a new machine problem, once', () => {
    const report = { id: 'report1', teamId: 't1', problem: 'Stuck ball', note: 'behind the ramp', at: '' };
    const news = newsFor(league(), league([report]));
    expect(news).toEqual([{ to: 'all-admins', title: 'Problem with Godzilla', body: 'Flip City: stuck ball. "behind the ramp"', url: '/admin', tag: 'report-m1' }]);
    expect(newsFor(league([report]), league([report]))).toEqual([]);
  });
});
