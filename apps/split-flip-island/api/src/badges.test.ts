// Badges (Nov 3), run on the sample league so every rule meets real-looking data.
import { describe, expect, it } from 'vitest';
import { teamBadgeProgress, teamBadges } from '../../shared/league/badges.js';
import { buildSeed } from '../../web/src/sample/seed.js';

describe('badges', () => {
  const s = buildSeed();
  const all = Object.fromEntries(s.teams.filter((t) => t.status === 'approved').map((t) => [t.teamId, teamBadges(s, t.teamId)]));

  it('works for every team without throwing, with unique ids', () => {
    for (const badges of Object.values(all)) expect(new Set(badges.map((b) => b.id)).size).toBe(badges.length);
  });

  it('gives each machine season high to exactly one team, and The Grinders to the most games', () => {
    for (const m of s.machines) {
      const holders = Object.values(all).filter((b) => b.some((x) => x.id === `season-high-${m.machineId}`)).length;
      expect(holders).toBeLessThanOrEqual(1);
    }
    expect(Object.values(all).some((b) => b.some((x) => x.id === 'grinders' && x.points === 5))).toBe(true);
  });

  it('shows progress only toward badges not earned yet, short of the goal', () => {
    let any = 0;
    for (const [teamId, earned] of Object.entries(all)) {
      const progress = teamBadgeProgress(s, teamId);
      any += progress.length;
      expect(new Set(progress.map((b) => b.id)).size).toBe(progress.length);
      for (const b of progress) {
        expect(earned.map((x) => x.id)).not.toContain(b.id);
        expect(b.have).toBeGreaterThan(0);
        expect(b.have).toBeLessThan(b.need);
      }
    }
    expect(any).toBeGreaterThan(0);
    expect(teamBadgeProgress(s, 'left-and-right').some((b) => b.name.startsWith('Grinder'))).toBe(true);
  });

});

describe('recaps', () => {
  it('builds a season recap and a team recap for every finished week, as things stood then', async () => {
    const { recapWeeks, seasonRecap, teamRecap } = await import('../../shared/league/recaps.js');
    const s = buildSeed();
    const weeks = recapWeeks(s);
    expect(weeks.length).toBeGreaterThan(0);
    for (const w of weeks) {
      const r = seasonRecap(s, w)!;
      expect(r.week).toBe(w);
      expect(r.podium.length).toBeGreaterThan(0);
      const t = teamRecap(s, 'left-and-right', w)!;
      expect(t.week).toBe(w);
    }
    // Week 1's recap doesn't know about later weeks: its leaders are week 1's.
    expect(seasonRecap(s, 1)!.games).toBe(s.scores.filter((x) => x.week === 1 && x.status === 'active').length);
    expect(seasonRecap(s, 99)).toBeUndefined();
  });
});

describe('player careers', () => {
  it('follows a player across seasons and partners, with Veteran and Champion\'s Ring', async () => {
    const { playerCareer } = await import('../../shared/league/players.js');
    const { samplePast } = await import('../../web/src/sample/pastSeason.js');
    const now = buildSeed();
    const past = samplePast();
    const sources = [{ seasonId: 'now', title: 'This season', current: true, league: now }, { seasonId: past.season.seasonId, title: past.season.title, current: false, league: past.league }];
    const riley = playerCareer(sources, 'pl-riley')!;
    expect(riley.seasons.map((x) => [x.teamName, x.partner, x.finish ?? ''])).toEqual([['Left & Right', 'Morgan', ''], ['Tilt Me Tender', 'Jonah', 'Champions']]);
    // She played the first season, and on two teams (Jonah, then Morgan).
    expect(riley.careerBadges.map((b) => b.name)).toEqual(['Veteran', "Champion's Ring", 'Original Islander', 'I Get Around']);
    expect(riley.progress.find((b) => b.id === 'career-marathon-1')!.need).toBe(100);
    expect(riley.progress.some((b) => b.teamName === 'Left & Right')).toBe(true);
    // Only this season: the first season is this one, so everyone on a team is an Original Islander.
    const one = playerCareer([sources[0]!], 'pl-riley')!;
    expect(one.careerBadges.map((b) => b.name)).toEqual(['Original Islander']);
    expect(one.progress.find((b) => b.id === 'veteran')).toBeTruthy();
    expect(riley.totals.seasons).toBe(2);
    // A team-only player has no career.
    expect(playerCareer(sources, 'pl-theo')).toBeUndefined();
    expect(now.teams.find((t) => t.teamId === 'bumper-crop')!.playerIds).toEqual(['pl-hana', null]);
  });
});

describe('all-time machine records', () => {
  it('ranks the best game of each team and season on a machine, across seasons', async () => {
    const { allTimeRecords } = await import('../../shared/league/stats.js');
    const { samplePast } = await import('../../web/src/sample/pastSeason.js');
    const now = buildSeed();
    const past = samplePast();
    const name = now.machines[0]!.name;
    const rows = allTimeRecords([{ title: 'This season', current: true, league: now }, { title: past.season.title, current: false, league: past.league }], name, 50);
    expect(rows.length).toBeGreaterThan(0);
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1]!.score).toBeGreaterThanOrEqual(rows[i]!.score);
    expect(new Set(rows.map((r) => `${r.season}|${r.teamName}`)).size).toBe(rows.length);
    expect(allTimeRecords([{ title: 'This season', current: true, league: now }], 'No Such Machine')).toEqual([]);
  });
});

describe('game time (Nov 5)', () => {
  it('flags a game far below what its playing time usually makes, and gives the time badges', async () => {
    const { slowGame, playTime } = await import('../../shared/league/stats.js');
    const s = buildSeed();
    const stalled = s.scores.find((x) => x.week === 5 && x.teamId === 'extra-ballers' && x.machineId === 'pulp-fiction')!;
    expect(stalled.check).toBe('flagged');
    expect(stalled.flag).toMatch(/^Long game for its score: 45 minutes/);
    // A long game with a big score is fine.
    const big = { ...stalled, scoreId: 'x', score: 200_000_000 };
    expect(slowGame(s.scores, big)).toBeUndefined();
    expect(playTime(s, 'left-and-right').total.games).toBeGreaterThan(0);
    const all = s.teams.filter((t) => t.status === 'approved').flatMap((t) => teamBadges(s, t.teamId));
    expect(all.filter((b) => b.id === 'time-on-the-glass')).toHaveLength(1);
    expect(all.some((b) => b.id.startsWith('longest-game-'))).toBe(true);
  });
});

describe("the Love Dr.'s coaching (Nov 5)", () => {
  it('gives a tip for every bonus star, the season highs and the finals, from the team\'s own numbers', async () => {
    const { bonusTips, seasonHighTip, finalsTip } = await import('../../shared/league/loveDr.js');
    const s = buildSeed();
    const mine = bonusTips(s, 'left-and-right');
    for (const star of ['Challenge Champion', 'High Score Champion', 'The Grinders', 'Social Media Master'] as const) {
      expect(mine[star].text.length).toBeGreaterThan(20);
    }
    expect(mine['The Grinders'].text).toMatch(/behind|played the most/);
    expect(seasonHighTip(s, 'left-and-right').text).toMatch(/Next target|You hold/);
    expect(finalsTip(s, 'left-and-right').phrase).toBe("You're in the finals, baby"); // 3rd tonight
    const { standingsOf } = await import('../../shared/league/league.js');
    const table = standingsOf(s);
    expect(finalsTip(s, table.find((r) => r.rank > 4 && r.rank <= 8)!.team.teamId).phrase).toBe('Still in it');
    expect(finalsTip(s, table.at(-1)!.team.teamId).phrase).toBe('Some ways to go');
    expect(bonusTips(s)['The Grinders'].phrase).toBe('Show up, play more'); // a visitor: general advice
  });
});
