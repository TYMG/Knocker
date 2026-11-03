// Machine and team stats (Nov 3).
import { describe, expect, it } from 'vitest';
import { machineTable, statsOf, teamGames } from '../../shared/league/league.js';
import type { SampleState, SScore } from '../../shared/league/types.js';

const sc = (teamId: string, machineId: string, score: number, week = 1, status: SScore['status'] = 'active') =>
  ({ id: `${teamId}${machineId}${score}`, teamId, machineId, score, week, status, at: '', photoSource: 'none', check: 'unchecked' }) as unknown as SScore;

describe('stats', () => {
  it('works out average, median, high and low, and counts every game', () => {
    expect(statsOf([])).toBeUndefined();
    const st = statsOf([sc('a', 'm', 10), sc('b', 'm', 40), sc('a', 'm', 20), sc('c', 'm', 30)])!;
    expect(st).toMatchObject({ games: 4, average: 25, median: 25, high: 40, low: 10 });
    expect(statsOf([sc('a', 'm', 5), sc('a', 'm', 9), sc('a', 'm', 1)])!.median).toBe(5);
  });

  it('leaves voided scores out of the machine table and team games', () => {
    const s = {
      machines: [{ machineId: 'm', name: 'Godzilla' }, { machineId: 'n', name: 'Venom' }, { machineId: 'z', name: 'Unplayed' }],
      scores: [sc('a', 'm', 10), sc('b', 'm', 30), sc('a', 'n', 5), sc('a', 'n', 7), sc('a', 'n', 99, 1, 'voided')]
    } as unknown as SampleState;
    const table = machineTable(s);
    expect(table.map((r) => [r.machine.machineId, r.games, r.teams, r.high])).toEqual([['m', 2, 2, 30], ['n', 2, 1, 7]]);
    const games = teamGames(s, 'a');
    expect(games.total).toBe(3);
    expect(games.machines.map((m) => [m.machine.machineId, m.games, m.average, m.best])).toEqual([['n', 2, 6, 7], ['m', 1, 10, 10]]);
  });
});
