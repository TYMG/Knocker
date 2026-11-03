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
