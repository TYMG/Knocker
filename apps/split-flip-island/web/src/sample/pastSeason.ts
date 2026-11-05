// The sample league's one past season: the demo league, finished. Two players had different
// partners then (Matt, Nov 4: players change teams between seasons, and their own career follows
// them): Riley played with Jonah as Tilt Me Tender and won it all; Ava played with Morgan as
// Left & Right. Their career pages show both seasons.
import { buildSeed, playerId } from './seed';
import type { SampleState, STeam } from './types';

/** The same shape as a past season from the server (live/client SeasonSummary); kept here so this file needs no browser code. */
export interface SeasonSummary {
  seasonId: string; title: string; startDate: string; endDate: string; teams: number;
  champion?: { teamId: string; teamName: string }; secondChance?: { teamId: string; teamName: string };
  championPhoto?: string; championThumb?: string; archivedAt: string; deletedAt?: string;
}

let cached: { season: SeasonSummary; league: SampleState } | undefined;

export function samplePast(): { season: SeasonSummary; league: SampleState } {
  if (cached) return cached;
  const league = buildSeed();
  league.weeks = league.weeks.map((w) => (w.week <= 5 ? { ...w, state: 'final' } : w));
  // Both finals played out: game 3 decides them.
  const { championship: c, secondChance: sc } = league.finals;
  c.games[2] = { machineId: 'south-park', places: { 'tilt-me-tender': 1, 'nudge-nudge': 2, 'left-and-right': 3, 'outlane-lovers': 4 } };
  sc.games[2] = { machineId: 'south-park', places: { 'flip-city': 1, 'drain-gang': 2, 'extra-ballers': 3, 'slam-tilt': 4 } };
  c.live = undefined; sc.live = undefined;
  c.locked = true; sc.locked = true;
  c.winnerId = 'tilt-me-tender';
  sc.winnerId = 'flip-city';
  league.lines = []; league.checkIns = {};
  // Its own games (Nov 5): every score is moved a little, so last season's records aren't this
  // season's twice over. Worked out from the score itself, so it's the same every time.
  for (const x of league.scores) {
    const f = 0.55 + ((Math.floor(x.score / 10) * 7919) % 1000) / 1000 * 0.55;
    x.score = Math.max(Math.round((x.score * f) / 10) * 10, 100_000);
    x.scoreId = `past-${x.scoreId}`;
  }
  // Last season's partners: Riley and Ava swap teams.
  const seat = (t: STeam | undefined, i: 0 | 1, name: string) => {
    if (!t) return;
    t.players = (i === 0 ? [name, t.players[1]] : [t.players[0], name]) as [string, string];
    t.playerIds = (i === 0 ? [playerId(name), t.playerIds?.[1] ?? null] : [t.playerIds?.[0] ?? null, playerId(name)]) as [string | null, string | null];
  };
  seat(league.teams.find((t) => t.teamId === 'tilt-me-tender'), 0, 'Riley');
  seat(league.teams.find((t) => t.teamId === 'left-and-right'), 0, 'Ava');
  const season: SeasonSummary = {
    seasonId: league.weeks[0]!.date, title: 'Fall 2026 season (sample)', startDate: league.weeks[0]!.date, endDate: league.weeks.at(-1)!.date,
    teams: league.teams.filter((t) => t.status === 'approved').length,
    champion: { teamId: 'tilt-me-tender', teamName: 'Tilt Me Tender' }, secondChance: { teamId: 'flip-city', teamName: 'Flip City' },
    archivedAt: league.now
  };
  cached = { season, league };
  return cached;
}
