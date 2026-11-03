// Weekly recaps (Matt, Nov 3). Two kinds, one per finished league night, kept all season:
//   the season recap, public: the night's winners, movers, new season highs, challenges, badges
//   the team recap, only that team: its night, its season move, its badges, and the Love Dr.'s
//   check-up ending with one thing to try next week
// Both are worked out from the league record as it stood when that night ended (asOf), so a
// recap reads the same in week 8 as it did the morning after.
import { teamBadges, type Badge } from './badges.js';
import {
  approvedTeams, countedMachines, machineBoard, playedWeeks, scoringOf, season, tonightRows,
  type BoardRow, type TonightRow
} from './league.js';
import { checkUp, type CheckUp } from './loveDr.js';
import type { SChallenge, SMachine, SScore, STeam, SampleState } from './types.js';

/** The league as it stood when week `n`'s night ended. */
export function asOf(s: SampleState, n: number): SampleState {
  return {
    ...s,
    weeks: s.weeks.map((w) => ({ ...w, state: w.week <= n ? 'final' : 'upcoming' })),
    scores: s.scores.filter((x) => x.week <= n),
    challenges: s.challenges.filter((c) => c.week < n || (c.week === n && c.status === 'settled')),
    forfeits: (s.forfeits ?? []).filter((f) => f.week <= n),
    noShows: (s.noShows ?? []).filter((x) => x.week <= n),
    socialPosts: (s.socialPosts ?? []).filter((p) => p.week <= n),
    checkIns: {},
    lines: s.lines.map((l) => ({ ...l, teamIds: [] }))
  };
}

/** Finished league nights, newest first. */
export const recapWeeks = (s: SampleState) => playedWeeks(s).filter((w) => w.state === 'final').map((w) => w.week).sort((a, b) => b - a);

/** Badges a team earned in week `n`: the ones it has after that night and didn't before. */
export function badgesEarned(s: SampleState, teamId: string, n: number): Badge[] {
  const before = new Set(n > 1 ? teamBadges(asOf(s, n - 1), teamId).map((b) => b.id) : []);
  return teamBadges(asOf(s, n), teamId).filter((b) => !before.has(b.id) && b.kind !== 'bonus');
}

export interface SeasonRecap {
  week: number;
  date: string;
  teams: number;
  games: number;
  podium: TonightRow[];
  /** Season leaders after the night. */
  leaders: { team: STeam; rank: number; points: number }[];
  /** Teams that climbed 2 or more places in the season. */
  movers: { team: STeam; from: number; to: number }[];
  /** New season highs set that night. */
  highs: { machine: SMachine; score: SScore; team: STeam }[];
  /** The best score on each machine that night. */
  machines: { machine: SMachine; top: BoardRow; games: number }[];
  challenges: { challenge: SChallenge; from: STeam; to: STeam; machine: SMachine }[];
  /** Badges teams earned that night, a handful of the best. */
  badges: { team: STeam; badge: Badge }[];
}

const BADGE_ORDER: Badge['kind'][] = ['challenge', 'night', 'timing', 'machine', 'long-haul'];

export function seasonRecap(s: SampleState, n: number): SeasonRecap | undefined {
  const week = s.weeks.find((w) => w.week === n);
  if (!week || week.state !== 'final') return undefined;
  const then = asOf(s, n);
  const option = scoringOf(then);
  const table = season(then)[option];
  const ranks = season(then).byNight;
  const after = ranks.find((x) => x.week === n)?.ranks[option] ?? {};
  const before = ranks.find((x) => x.week === n - 1)?.ranks[option] ?? {};
  const teamOf = (id: string) => then.teams.find((t) => t.teamId === id)!;
  const machineOf = (id: string) => then.machines.find((m) => m.machineId === id)!;
  const night = then.scores.filter((x) => x.week === n && x.status === 'active');
  const earlier = then.scores.filter((x) => x.week < n && x.status === 'active');

  const highs: SeasonRecap['highs'] = [];
  for (const m of then.machines) {
    const prev = Math.max(0, ...earlier.filter((x) => x.machineId === m.machineId).map((x) => x.score));
    const best = night.filter((x) => x.machineId === m.machineId).sort((a, b) => b.score - a.score)[0];
    if (best && best.score > prev && earlier.some((x) => x.machineId === m.machineId)) highs.push({ machine: m, score: best, team: teamOf(best.teamId) });
  }
  const badges = approvedTeams(then)
    .flatMap((t) => badgesEarned(s, t.teamId, n).map((badge) => ({ team: t, badge })))
    .sort((a, b) => BADGE_ORDER.indexOf(a.badge.kind) - BADGE_ORDER.indexOf(b.badge.kind));
  return {
    week: n,
    date: week.date,
    teams: tonightRows(then, n).length,
    games: night.length,
    podium: tonightRows(then, n).filter((r) => r.points > 0).slice(0, 3),
    leaders: table.slice(0, 3).map((r) => ({ team: r.team, rank: r.rank, points: r.points })),
    movers: Object.entries(after)
      .filter(([id, to]) => before[id] !== undefined && before[id]! - to >= 2)
      .map(([id, to]) => ({ team: teamOf(id), from: before[id]!, to }))
      .sort((a, b) => b.from - b.to - (a.from - a.to)),
    highs,
    machines: countedMachines(then, week)
      .map((id) => ({ machine: machineOf(id), board: machineBoard(then, n, id) }))
      .filter((x) => x.board[0])
      .map((x) => ({ machine: x.machine, top: x.board[0]!, games: night.filter((y) => y.machineId === x.machine.machineId).length })),
    challenges: then.challenges.filter((c) => c.week === n && c.status === 'settled')
      .map((c) => ({ challenge: c, from: teamOf(c.fromTeamId), to: teamOf(c.toTeamId), machine: machineOf(c.machineId) })),
    badges: badges.slice(0, 8)
  };
}

export interface TeamRecap {
  week: number;
  date: string;
  /** Undefined when the team didn't play that night. */
  night?: { rank: number; points: number; of: number; games: number };
  season?: { rank: number; change?: number; points: number };
  machines: { machine: SMachine; rank: number; best: SScore; games: number }[];
  challenges: { challenge: SChallenge; other: STeam; machine: SMachine; result: 'won' | 'lost' | 'tied' }[];
  badges: Badge[];
  /** The Love Dr.'s check-up, ending with one thing to try next week. */
  dr?: CheckUp;
}

export function teamRecap(s: SampleState, teamId: string, n: number): TeamRecap | undefined {
  const week = s.weeks.find((w) => w.week === n);
  if (!week || week.state !== 'final') return undefined;
  const then = asOf(s, n);
  const row = tonightRows(then, n).find((r) => r.team.teamId === teamId);
  const option = scoringOf(then);
  const seasonRow = season(then)[option].find((r) => r.team.teamId === teamId);
  const ranks = season(then).byNight;
  const before = ranks.find((x) => x.week === n - 1)?.ranks[option][teamId];
  const night = then.scores.filter((x) => x.week === n && x.teamId === teamId && x.status === 'active');
  const machines = countedMachines(then, week).flatMap((id) => {
    const r = machineBoard(then, n, id).find((x) => x.team.teamId === teamId);
    return r ? [{ machine: then.machines.find((m) => m.machineId === id)!, rank: r.rank, best: r.best, games: r.games }] : [];
  });
  const teamOf = (id: string) => then.teams.find((t) => t.teamId === id)!;
  return {
    week: n,
    date: week.date,
    night: row && night.length ? { rank: row.rank, points: row.points, of: tonightRows(then, n).length, games: night.length } : undefined,
    season: seasonRow ? { rank: seasonRow.rank, points: seasonRow.points, change: before === undefined ? undefined : before - seasonRow.rank } : undefined,
    machines,
    challenges: then.challenges.filter((c) => c.week === n && c.status === 'settled' && (c.fromTeamId === teamId || c.toTeamId === teamId)).map((c) => ({
      challenge: c,
      other: teamOf(c.fromTeamId === teamId ? c.toTeamId : c.fromTeamId),
      machine: then.machines.find((m) => m.machineId === c.machineId)!,
      result: !c.winnerTeamId ? 'tied' : c.winnerTeamId === teamId ? 'won' : 'lost'
    })),
    badges: badgesEarned(s, teamId, n),
    dr: checkUp(then, teamId, n)
  };
}
