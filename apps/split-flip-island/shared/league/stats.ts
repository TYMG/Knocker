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
