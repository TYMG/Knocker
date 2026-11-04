// Machine and team stats (Matt, Nov 3: "averages, medians, highs, lows for each machine", like
// Match Play, and how many games each team has played, on each machine). Every game counts once,
// second and third tries too. Voided scores are left out.
import type { SMachine, SScore, SampleState } from './types.js';

export interface ScoreStats {
  games: number;
  average: number;
  median: number;
  high: number;
  low: number;
  /** The game that set the high. */
  top?: SScore;
}

/** Stats for a set of games. Undefined when there are none. */
export function statsOf(scores: SScore[]): ScoreStats | undefined {
  if (scores.length === 0) return undefined;
  const sorted = [...scores].sort((a, b) => a.score - b.score);
  const n = sorted.length;
  const mid = Math.floor(n / 2);
  const median = n % 2 ? sorted[mid]!.score : Math.round((sorted[mid - 1]!.score + sorted[mid]!.score) / 2);
  return {
    games: n,
    average: Math.round(sorted.reduce((sum, x) => sum + x.score, 0) / n),
    median,
    high: sorted[n - 1]!.score,
    low: sorted[0]!.score,
    top: sorted[n - 1]
  };
}

const counted = (s: SampleState) => s.scores.filter((x) => x.status === 'active');

/** One machine: the whole season, and one week (tonight) if asked. */
export function machineStats(s: SampleState, machineId: string, week?: number) {
  const all = counted(s).filter((x) => x.machineId === machineId);
  return { season: statsOf(all), week: week === undefined ? undefined : statsOf(all.filter((x) => x.week === week)) };
}

export interface MachineTableRow extends ScoreStats {
  machine: SMachine;
  /** Teams that have played it at least once. */
  teams: number;
}

/** Every machine with at least one game this season, most played first. */
export function machineTable(s: SampleState): MachineTableRow[] {
  const scores = counted(s);
  return s.machines
    .map((m) => {
      const mine = scores.filter((x) => x.machineId === m.machineId);
      const stats = statsOf(mine);
      return stats ? { ...stats, machine: m, teams: new Set(mine.map((x) => x.teamId)).size } : undefined;
    })
    .filter((r): r is MachineTableRow => !!r)
    .sort((a, b) => b.games - a.games || a.machine.name.localeCompare(b.machine.name));
}

export interface TeamMachineGames {
  machine: SMachine;
  games: number;
  average: number;
  best: number;
}

/** A team's games: the total so far, and on each machine (most played first). */
export function teamGames(s: SampleState, teamId: string): { total: number; machines: TeamMachineGames[] } {
  const mine = counted(s).filter((x) => x.teamId === teamId);
  const machines = s.machines
    .map((m) => {
      const stats = statsOf(mine.filter((x) => x.machineId === m.machineId));
      return stats ? { machine: m, games: stats.games, average: stats.average, best: stats.high } : undefined;
    })
    .filter((r): r is TeamMachineGames => !!r)
    .sort((a, b) => b.games - a.games || a.machine.name.localeCompare(b.machine.name));
  return { total: mine.length, machines };
}

// ---- Head-to-head and rivals (Matt, Nov 3) ----

/** Two teams that have played this many challenges against each other are rivals. */
export const RIVAL_CHALLENGES = 2;

export interface HeadToHead {
  opponentId: string;
  /** Challenges accepted between the two (live or settled), either way round. */
  played: number;
  won: number;
  lost: number;
  tied: number;
  /** Points won minus points lost in settled challenges. */
  net: number;
  rival: boolean;
}

/** A team's challenge record against every team it has played a challenge with, most played first. */
export function headToHead(s: SampleState, teamId: string): HeadToHead[] {
  const out = new Map<string, HeadToHead>();
  for (const c of s.challenges) {
    if (c.status !== 'live' && c.status !== 'settled') continue;
    if (c.fromTeamId !== teamId && c.toTeamId !== teamId) continue;
    const opponentId = c.fromTeamId === teamId ? c.toTeamId : c.fromTeamId;
    const row = out.get(opponentId) ?? { opponentId, played: 0, won: 0, lost: 0, tied: 0, net: 0, rival: false };
    row.played += 1;
    if (c.status === 'settled') {
      if (!c.winnerTeamId) row.tied += 1;
      else if (c.winnerTeamId === teamId) { row.won += 1; row.net += c.stake; }
      else { row.lost += 1; row.net -= c.stake; }
    }
    row.rival = row.played >= RIVAL_CHALLENGES;
    out.set(opponentId, row);
  }
  return [...out.values()].sort((a, b) => b.played - a.played || b.net - a.net);
}

/** Whether two teams are rivals. */
export const areRivals = (s: SampleState, a: string, b: string) =>
  s.challenges.filter((c) => (c.status === 'live' || c.status === 'settled') && ((c.fromTeamId === a && c.toTeamId === b) || (c.fromTeamId === b && c.toTeamId === a))).length >= RIVAL_CHALLENGES;

/** Every pair of rivals in the league. */
export function rivalries(s: SampleState): { a: string; b: string; played: number }[] {
  const pairs = new Map<string, { a: string; b: string; played: number }>();
  for (const c of s.challenges) {
    if (c.status !== 'live' && c.status !== 'settled') continue;
    const [a, b] = [c.fromTeamId, c.toTeamId].sort() as [string, string];
    const p = pairs.get(`${a}|${b}`) ?? { a, b, played: 0 };
    p.played += 1;
    pairs.set(`${a}|${b}`, p);
  }
  return [...pairs.values()].filter((p) => p.played >= RIVAL_CHALLENGES);
}

// ---- All-time machine records (Matt, Nov 4) ----
// The best scores ever on a machine, across every season. Machines are matched by name, since a
// season's machine ids are its own.

export interface AllTimeRecord {
  score: number;
  teamName: string;
  teamPhoto: string;
  /** The team's players, for the record books. */
  players: string[];
  season: string;
  current: boolean;
  week: number;
}

export function allTimeRecords(sources: { title: string; current: boolean; league: SampleState }[], machineName: string, top = 5): AllTimeRecord[] {
  const name = machineName.trim().toLowerCase();
  const out: AllTimeRecord[] = [];
  for (const src of sources) {
    const s = src.league;
    const ids = new Set(s.machines.filter((m) => m.name.trim().toLowerCase() === name).map((m) => m.machineId));
    for (const x of s.scores) {
      if (!ids.has(x.machineId) || x.status !== 'active') continue;
      const t = s.teams.find((y) => y.teamId === x.teamId);
      if (!t) continue;
      out.push({ score: x.score, teamName: t.teamName, teamPhoto: t.photo, players: t.players.filter(Boolean), season: src.title, current: src.current, week: x.week });
    }
  }
  // One line per team and season: its best game.
  const best = new Map<string, AllTimeRecord>();
  for (const r of out.sort((a, b) => b.score - a.score)) {
    const k = `${r.season}|${r.teamName}`;
    if (!best.has(k)) best.set(k, r);
  }
  return [...best.values()].slice(0, top);
}
