// Player careers (Matt, Nov 4): a player's own history across teams and seasons. A team plays and
// scores together, so a season's numbers are the team's, credited to both partners. Subbing for
// another team is listed, not counted. Worked out the same way on the server (from the league
// and every archived season) and in the sample.
import { teamBadgeProgress, teamBadges, type Badge, type BadgeProgress } from './badges.js';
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
  /** Badges only a career can earn: Veteran, Champion's Ring, Career Marathon, Stand-In,
   *  Original Islander, I Get Around. */
  careerBadges: Badge[];
  /** Career badges on the way, then the current team's (labeled with the team). */
  progress: (BadgeProgress & { teamName?: string })[];
}

/** Career Marathon tiers: games across every season and team (Matt, Nov 4). */
export const CAREER_MARATHON_TIERS = [100, 250, 500];
/** Stand-In: subbed for another team this many times. */
export const STAND_IN_SUBS = 3;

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
  const games = seasons.reduce((n, x) => n + x.games, 0);
  // Teams by partner: a couple who come back under a new name is still one team.
  const partners = new Set(sources.map((src) => {
    const found = teamOfPlayer(src.league, playerId);
    if (!found) return undefined;
    const other = found.seat === 0 ? 1 : 0;
    return found.team.playerIds?.[other] ?? `name:${(found.team.players[other] ?? '').trim().toLowerCase()}`;
  }).filter((x): x is string => !!x));
  // The league's first season: the oldest one there is (this one, while it's the only one).
  const firstSeason = sources.filter((x) => !x.current).sort((a, b) => a.seasonId.localeCompare(b.seasonId))[0] ?? sources.find((x) => x.current);

  const careerBadges: Badge[] = [];
  if (seasons.length >= 2) careerBadges.push({ id: 'veteran', name: 'Veteran', detail: `${seasons.length} seasons`, kind: 'long-haul' });
  if (titles > 0) careerBadges.push({ id: 'champions-ring', name: "Champion's Ring", detail: titles === 1 ? 'Won a season' : `Won ${titles} seasons`, kind: 'long-haul' });
  const tier = CAREER_MARATHON_TIERS.filter((n) => games >= n).length;
  if (tier) careerBadges.push({ id: `career-marathon-${tier}`, name: `Career Marathon ${'★'.repeat(tier)}`, detail: `${games} games, every season`, kind: 'long-haul', tier });
  if (subs.length >= STAND_IN_SUBS) careerBadges.push({ id: 'stand-in', name: 'Stand-In', detail: `Subbed ${subs.length} times`, kind: 'long-haul' });
  if (firstSeason && teamOfPlayer(firstSeason.league, playerId)) careerBadges.push({ id: 'original-islander', name: 'Original Islander', detail: "Played the league's first season", kind: 'long-haul' });
  if (partners.size >= 2) careerBadges.push({ id: 'i-get-around', name: 'I Get Around', detail: `Played on ${partners.size} teams`, kind: 'long-haul' });

  const progress: Career['progress'] = [];
  const next = CAREER_MARATHON_TIERS.find((n) => games < n);
  if (next && games > 0) progress.push({ id: `career-marathon-${CAREER_MARATHON_TIERS.indexOf(next) + 1}`, name: `Career Marathon ${'★'.repeat(CAREER_MARATHON_TIERS.indexOf(next) + 1)}`, detail: `${next - games} more ${next - games === 1 ? 'game' : 'games'}, any season or team`, kind: 'long-haul', have: games, need: next });
  if (subs.length > 0 && subs.length < STAND_IN_SUBS) progress.push({ id: 'stand-in', name: 'Stand-In', detail: `Sub ${STAND_IN_SUBS - subs.length} more ${STAND_IN_SUBS - subs.length === 1 ? 'time' : 'times'}`, kind: 'long-haul', have: subs.length, need: STAND_IN_SUBS });
  if (seasons.length === 1) progress.push({ id: 'veteran', name: 'Veteran', detail: 'Play a second season', kind: 'long-haul', have: 1, need: 2 });
  const now = sources.find((x) => x.current);
  const nowTeam = now && teamOfPlayer(now.league, playerId);
  if (now && nowTeam && nowTeam.team.status === 'approved') progress.push(...teamBadgeProgress(now.league, nowTeam.team.teamId).map((b) => ({ ...b, teamName: nowTeam.team.teamName })));

  return {
    player,
    seasons: seasons.sort((a, b) => Number(b.current) - Number(a.current) || b.seasonId.localeCompare(a.seasonId)),
    subs,
    totals: { seasons: seasons.length, games, titles },
    machines: [...machines.values()].sort((a, b) => b.games - a.games || a.name.localeCompare(b.name)),
    careerBadges,
    progress
  };
}
