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

describe('head-to-head', () => {
  it('counts accepted challenges, wins, losses, ties and net points, and makes rivals at 2', async () => {
    const { headToHead, areRivals, rivalries } = await import('../../shared/league/league.js');
    const c = (id: string, from: string, to: string, status: string, winner?: string, stake = 3) => ({ id, week: 1, machineId: 'm', fromTeamId: from, toTeamId: to, at: '', stake, status, winnerTeamId: winner });
    const s = { challenges: [c('1', 'a', 'b', 'settled', 'a', 5), c('2', 'b', 'a', 'settled', 'b', 2), c('3', 'a', 'b', 'settled'), c('4', 'a', 'c', 'live'), c('5', 'a', 'd', 'passed'), c('6', 'a', 'd', 'waiting')] } as unknown as SampleState;
    expect(headToHead(s, 'a')).toEqual([
      { opponentId: 'b', played: 3, won: 1, lost: 1, tied: 1, net: 3, rival: true },
      { opponentId: 'c', played: 1, won: 0, lost: 0, tied: 0, net: 0, rival: false }
    ]);
    expect(areRivals(s, 'b', 'a')).toBe(true);
    expect(areRivals(s, 'a', 'c')).toBe(false);
    expect(rivalries(s)).toEqual([{ a: 'a', b: 'b', played: 3 }]);
  });
});

describe('bonus stars', () => {
  it('pays 5 each for most season highs, most games and most posts when the season ends, ties included', async () => {
    const { season, gamesRace, raceLeaders } = await import('../../shared/league/league.js');
    const { buildSeed } = await import('../../web/src/sample/seed.js');
    const s = buildSeed();
    const before = Object.fromEntries(season(s).option2.map((r) => [r.team.teamId, r.points]));
    // End the season: every league night final.
    const over = { ...s, weeks: s.weeks.map((w) => (w.week <= 8 ? { ...w, state: 'final' as const } : w)),
      socialPosts: [{ id: 'p1', teamId: 'flip-city', url: 'https://www.instagram.com/p/aaaaa/', week: 1, at: '', status: 'counted' as const }] };
    const after = Object.fromEntries(season(over).option2.map((r) => [r.team.teamId, r.points]));
    const grinders = raceLeaders(gamesRace(over)).map((r) => r.team.teamId);
    expect(grinders.length).toBeGreaterThan(0);
    // Flip City gets Social Media Master's 5 on top of whatever else changed.
    expect(after['flip-city']! - before['flip-city']!).toBeGreaterThanOrEqual(5);
  });
});
