// Player careers (Matt, Nov 4): a player's own history across teams and seasons. A team plays and
// scores together, so a season's numbers are the team's, credited to both partners. Subbing for
// another team is listed, not counted. Worked out the same way on the server (from the league
// and every archived season) and in the sample.
import { teamBadges, type Badge } from './badges.js';
import { standingsOf } from './league.js';
import type { SampleState, SPlayer, STeam } from './types.js';

/** One season to look in: the league as it stands or as it was archived. */
export interface CareerSource {
  seasonId: string;
  title: string;
  /** The season going on now. */
  current: boolean;
  league: SampleState;
}

export interface CareerSeason {
  seasonId: string;
  title: string;
  current: boolean;
  teamId: string;
  teamName: string;
  teamPhoto: string;
  partner?: string;
  rank?: number;
  of: number;
  points?: number;
  /** How the season ended for the team. */
  finish?: 'Champions' | 'Second-chance winners' | 'Made the finals' | 'Second-chance final';
  games: number;
  badges: Badge[];
}

export interface CareerMachine { name: string; games: number; best: number; season: string }

export interface Career {
  player: SPlayer;
  seasons: CareerSeason[];
  subs: { title: string; teamName: string; week: number }[];
  totals: { seasons: number; games: number; titles: number };
  /** Best score and games on each machine, by machine name, across every season. */
  machines: CareerMachine[];
  /** Badges only a career can earn: Veteran (2+ seasons) and Champion's Ring (won a season). */
  careerBadges: Badge[];
}

/** The team a player was on in a league: a seat with their account, and not just a sign-up. */
export function teamOfPlayer(s: SampleState, playerId: string): { team: STeam; seat: 0 | 1 } | undefined {
  for (const team of s.teams) {
    if (team.status === 'pending') continue;
    const seat = team.playerIds?.indexOf(playerId);
    if (seat === 0 || seat === 1) return { team, seat };
  }
  return undefined;
}

export function careerSeason(src: CareerSource, playerId: string): CareerSeason | undefined {
  const s = src.league;
  const found = teamOfPlayer(s, playerId);
  if (!found) return undefined;
  const { team, seat } = found;
  const rows = standingsOf(s);
  const row = rows.find((r) => r.team.teamId === team.teamId);
  const { championship: c, secondChance: sc } = s.finals;
  const finish = c.winnerId === team.teamId ? 'Champions'
    : sc.winnerId === team.teamId ? 'Second-chance winners'
      : c.locked && c.teamIds.includes(team.teamId) ? 'Made the finals'
        : sc.locked && sc.teamIds.includes(team.teamId) ? 'Second-chance final' : undefined;
  return {
    seasonId: src.seasonId,
    title: src.title,
    current: src.current,
    teamId: team.teamId,
    teamName: team.teamName,
    teamPhoto: team.photo,
    partner: team.players[seat === 0 ? 1 : 0] || undefined,
    rank: row?.rank,
    of: rows.length,
    points: row?.points,
    finish,
    games: s.scores.filter((x) => x.teamId === team.teamId && x.status === 'active').length,
    badges: team.status === 'approved' || team.status === 'withdrawn' ? teamBadges(s, team.teamId).filter((b) => b.kind !== 'bonus' || !src.current) : []
  };
}

/** A player's career, newest season first. Undefined if the player isn't in any of them. */
export function playerCareer(sources: CareerSource[], playerId: string): Career | undefined {
  const player = sources.map((x) => x.league.players?.find((p) => p.playerId === playerId)).find(Boolean);
  if (!player) return undefined;
  const seasons = sources.map((src) => careerSeason(src, playerId)).filter((x): x is CareerSeason => !!x);
  const subs = sources.flatMap((src) => (src.league.subs ?? [])
    .filter((x) => x.subPlayerId === playerId)
    .map((x) => ({ title: src.title, teamName: src.league.teams.find((t) => t.teamId === x.teamId)?.teamName ?? 'a team', week: x.week })));
  const machines = new Map<string, CareerMachine>();
  for (const src of sources) {
    const found = teamOfPlayer(src.league, playerId);
    if (!found) continue;
    for (const x of src.league.scores) {
      if (x.teamId !== found.team.teamId || x.status !== 'active') continue;
      const name = src.league.machines.find((m) => m.machineId === x.machineId)?.name ?? x.machineId;
      const m = machines.get(name) ?? { name, games: 0, best: 0, season: src.title };
      m.games += 1;
      if (x.score > m.best) { m.best = x.score; m.season = src.title; }
      machines.set(name, m);
    }
  }
  const titles = seasons.filter((x) => x.finish === 'Champions').length;
  const careerBadges: Badge[] = [];
  if (seasons.length >= 2) careerBadges.push({ id: 'veteran', name: 'Veteran', detail: `${seasons.length} seasons`, kind: 'long-haul' });
  if (titles > 0) careerBadges.push({ id: 'champions-ring', name: "Champion's Ring", detail: titles === 1 ? 'Won a season' : `Won ${titles} seasons`, kind: 'long-haul' });
  return {
    player,
    seasons: seasons.sort((a, b) => Number(b.current) - Number(a.current) || b.seasonId.localeCompare(a.seasonId)),
    subs,
    totals: { seasons: seasons.length, games: seasons.reduce((n, x) => n + x.games, 0), titles },
    machines: [...machines.values()].sort((a, b) => b.games - a.games || a.name.localeCompare(b.name)),
    careerBadges
  };
}
