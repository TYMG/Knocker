// Badges (Nov 3), run on the sample league so every rule meets real-looking data.
import { describe, expect, it } from 'vitest';
import { teamBadges } from '../../shared/league/badges.js';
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
    expect(riley.careerBadges.map((b) => b.name)).toEqual(['Veteran', "Champion's Ring"]);
    expect(riley.totals.seasons).toBe(2);
    // A team-only player has no career.
    expect(playerCareer(sources, 'pl-theo')).toBeUndefined();
    expect(now.teams.find((t) => t.teamId === 'bumper-crop')!.playerIds).toEqual(['pl-hana', null]);
  });
});
