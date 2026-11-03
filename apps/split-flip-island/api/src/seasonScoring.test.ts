// Season scoring choices (Matt, Nov 2): Option 2 by default, total machine points as the
// tiebreak under Option 2, and 50 points off at every 3rd forfeited turn.
import { describe, expect, it } from 'vitest';
import { rankTotals, runningRanks } from '../../shared/scoring.js';
import { DEFAULT_HANDLE, DEFAULT_HASHTAG, FORFEIT_PENALTY, forfeitPenalties, scoringOf, socialOf } from '../../shared/league/league.js';
import type { SampleState } from '../../shared/league/types.js';

describe('season scoring', () => {
  it('is Option 2 unless an admin picks Option 1', () => {
    expect(scoringOf({})).toBe('option2');
    expect(scoringOf({ scoring: 'option1' })).toBe('option1');
    expect(scoringOf({ scoring: 'option2' })).toBe('option2');
  });

  it('share cards carry @POCPBC and the default hashtag until an admin changes it, and an empty one stays empty', () => {
    expect(socialOf({})).toEqual({ handle: '@POCPBC', hashtag: DEFAULT_HASHTAG });
    expect(DEFAULT_HANDLE).toBe('@POCPBC');
    expect(socialOf({ social: { handle: 'lymans', hashtag: '' } })).toEqual({ handle: '@lymans', hashtag: '' });
  });

  it('splits teams level on points by total machine points, and only shares a place when both are level', () => {
    const points = new Map([['a', 20], ['b', 20], ['c', 20], ['d', 25]]);
    const machine = new Map([['a', 40], ['b', 55], ['c', 40], ['d', 10]]);
    expect(rankTotals(points, ['a', 'b', 'c', 'd'], machine).map((r) => [r.teamId, r.rank])).toEqual([['d', 1], ['b', 2], ['a', 3], ['c', 3]]);
    // Without a tiebreak (Option 1), level teams share the place.
    expect(rankTotals(points, ['a', 'b', 'c', 'd']).map((r) => r.rank)).toEqual([1, 2, 2, 2]);
    // Week by week, the tiebreak runs on machine points so far.
    const ranks = runningRanks([new Map([['a', 5], ['b', 5]])], ['a', 'b'], [new Map([['a', 9], ['b', 12]])]);
    expect(Object.fromEntries(ranks[0]!)).toEqual({ b: 1, a: 2 });
  });

  it('takes 50 points at every 3rd forfeit, in the week it happens; forgiven ones do not count', () => {
    const f = (teamId: string, week: number, forgiven = false) => ({ id: `${teamId}${week}${Math.random()}`, teamId, machineId: 'm', week, at: '', by: 'clock' as const, forgiven });
    const s = { forfeits: [f('a', 1), f('a', 1), f('a', 2, true), f('a', 3), f('a', 3), f('a', 4), f('b', 2)] } as unknown as SampleState;
    const byWeek = forfeitPenalties(s, [1, 2, 3, 4, 5]).map((m) => m.get('a') ?? 0);
    expect(byWeek).toEqual([0, 0, FORFEIT_PENALTY, 0, 0]); // 3rd counted forfeit in week 3
    const more = { forfeits: [...(s.forfeits as unknown[]), f('a', 5)] } as unknown as SampleState;
    expect(forfeitPenalties(more, [1, 2, 3, 4, 5]).map((m) => m.get('a') ?? 0)).toEqual([0, 0, 50, 0, 50]); // the 6th
  });
});
