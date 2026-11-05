// Questions the pages ask about the sample league. Every function takes the whole sample state
// and works the answer out from the scores, so numbers on different pages always agree.
//
// In a page:   const league = useLeague();   const rows = tonightRows(league);

import { rankChange, rankTotals, runningRanks, scoreNight, type NightResult } from '../scoring.js';
import { addMinutes, at, minutesBetween, ordinal } from './time.js';
import type { SChallenge, SFinal, SMachine, SSub, SScore, STeam, SWeek, SampleState } from './types.js';

export type SeasonOption = 'option1' | 'option2';

// ---- Looking things up ----

const UNKNOWN_TEAM: STeam = { teamId: 'unknown', teamName: 'Unknown team', players: ['', ''], phone1: '', phone2: '', photo: '', status: 'approved', createdAt: '', firstWeek: 1 };

export const team = (s: SampleState, teamId: string): STeam => s.teams.find((t) => t.teamId === teamId) ?? UNKNOWN_TEAM;
export const findTeam = (s: SampleState, teamId: string | undefined): STeam | undefined => s.teams.find((t) => t.teamId === teamId);
export const findTeamByName = (s: SampleState, name: string): STeam | undefined =>
  s.teams.find((t) => t.teamName.toLowerCase() === name.trim().replace(/\s+/g, ' ').toLowerCase());
export const machine = (s: SampleState, machineId: string): SMachine =>
  s.machines.find((m) => m.machineId === machineId) ?? { machineId, name: 'Unknown machine', locationId: '', removed: true };
export const findMachine = (s: SampleState, machineId: string | undefined): SMachine | undefined => s.machines.find((m) => m.machineId === machineId);
export const findScore = (s: SampleState, scoreId: string | undefined): SScore | undefined => s.scores.find((x) => x.scoreId === scoreId);
export const weekOf = (s: SampleState, week: number): SWeek | undefined => s.weeks.find((w) => w.week === week);
export const myTeam = (s: SampleState): STeam => team(s, s.myTeamId);
export const location = (s: SampleState) => s.locations[0]!;
/** Machines at a location that have not been removed. */
export const machinesAt = (s: SampleState, locationId: string) => s.machines.filter((m) => m.locationId === locationId && !m.removed);

/** "Week 5" or "Finals". */
export const weekLabel = (week: number) => (week >= 9 ? 'Finals' : `Week ${week}`);

export const approvedTeams = (s: SampleState) => s.teams.filter((t) => t.status === 'approved');
export const pendingTeams = (s: SampleState) => s.teams.filter((t) => t.status === 'pending');
/** Teams that count in a given week. A team approved mid-season starts the week after. */
export const teamsIn = (s: SampleState, week: number) =>
  // An eliminated team's earlier weeks still count; nothing after the week it was eliminated does.
  approvedTeams(s).filter((t) => t.firstWeek <= week && !(t.eliminated && week > t.eliminated.week));

/** Still in the running: approved and not eliminated. Only these can make the finals or win season prizes. */
export const inTheRunning = (t: STeam) => t.status === 'approved' && !t.eliminated;

/** The week that is open now. If none is open: the latest finished week. */
export function currentWeek(s: SampleState): SWeek {
  return s.weeks.find((w) => w.state === 'open') ?? [...s.weeks].reverse().find((w) => w.state === 'final') ?? s.weeks[0]!;
}

/** Machines whose scores count that week: picked and not broken. */
export const countedMachines = (s: SampleState, week: SWeek) => week.machineIds.filter((id) => !week.out[id]);

// ---- Downtime (Matt, Nov 5) ----
/** The machine is down right now (taken out, not back yet). Its scores still count unless it's pulled. */
export const isDown = (week: SWeek, machineId: string) => !!week.down?.[machineId]?.some((p) => !p.to);
/** In play and up: a team can get in line for it and post on it. */
export const playableNow = (week: SWeek, machineId: string) => week.machineIds.includes(machineId) && !week.out[machineId] && !isDown(week, machineId);
/** How long a night is, in minutes, with any minutes an admin added. */
export const nightLength = (s: SampleState) => minutesBetween(at('2000-01-01', s.night.opensAt), at('2000-01-01', s.night.closesAt)) + (s.night.extraMinutes ?? 0);
/** One outage this long pulls the machine from the night by itself: half the night. */
export const autoPullMinutes = (s: SampleState) => Math.ceil(nightLength(s) / 2);

export interface Downtime { total: number; current?: number; times: number; since?: string }
/** A machine's downtime tonight, in minutes, as of `now`. */
export function downtime(week: SWeek, machineId: string, now: string): Downtime {
  const periods = week.down?.[machineId] ?? [];
  let total = 0;
  let current: number | undefined;
  for (const p of periods) {
    const m = Math.max(0, minutesBetween(p.from, p.to ?? now));
    total += m;
    if (!p.to) current = m;
  }
  return { total, current, times: periods.length, since: periods.find((p) => !p.to)?.from };
}

/** Machines that have been down in one go for half the night: pulled by the league clock. */
export function dueToPull(s: SampleState): string[] {
  const week = currentWeek(s);
  if (week.state !== 'open' || s.paused) return [];
  const limit = autoPullMinutes(s);
  return week.machineIds.filter((id) => !week.out[id] && (downtime(week, id, s.now).current ?? 0) >= limit);
}

// ---- The night's clock ----

export interface NightStatus {
  week: SWeek;
  open: boolean;
  opensAt: string;
  closesAt: string;
  /** Minutes until it closes. 0 when it is not open. */
  minutesLeft: number;
}

export function nightStatus(s: SampleState): NightStatus {
  const week = currentWeek(s);
  const opensAt = at(week.date, s.night.opensAt);
  const closesAt = addMinutes(at(week.date, s.night.closesAt), s.night.extraMinutes);
  const open = week.state === 'open';
  return { week, open, opensAt, closesAt, minutesLeft: open ? Math.max(minutesBetween(s.now, closesAt), 0) : 0 };
}

// ---- Scoring ----

interface WeekResult extends NightResult<SScore> {
  teamIds: string[];
}

const resultCache = new WeakMap<SampleState, Map<string, WeekResult>>();

/** Points for one week. `upTo` leaves out scores posted after that time (for "20 minutes ago"). */
export function weekResult(s: SampleState, weekNumber: number, upTo?: string): WeekResult {
  let cache = resultCache.get(s);
  if (!cache) resultCache.set(s, (cache = new Map()));
  const key = `${weekNumber}|${upTo ?? ''}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const week = weekOf(s, weekNumber);
  const teamIds = teamsIn(s, weekNumber).map((t) => t.teamId);
  const scores = s.scores.filter((x) => x.week === weekNumber && x.status === 'active' && teamIds.includes(x.teamId) && (!upTo || x.at <= upTo));
  const result = { ...scoreNight(scores, week ? countedMachines(s, week) : [], teamIds.length), teamIds };

  cache.set(key, result);
  return result;
}

export interface TonightRow {
  team: STeam;
  rank: number;
  points: number;
  /** Places moved in the last 20 minutes. Only while the night is open. */
  change?: number;
  games: number;
  /** Checked in tonight. */
  here: boolean;
}

/** One week's points, best first. Every team in the league that week appears, even with 0. */
export function tonightRows(s: SampleState, weekNumber = currentWeek(s).week): TonightRow[] {
  const result = weekResult(s, weekNumber);
  const ranked = rankTotals(result.machinePoints, result.teamIds);
  const week = weekOf(s, weekNumber);
  const live = week?.state === 'open';
  const earlier = live ? new Map(rankTotals(weekResult(s, weekNumber, addMinutes(s.now, -20)).machinePoints, result.teamIds).map((r) => [r.teamId, r.rank])) : undefined;
  return ranked.map((r) => ({
    team: team(s, r.teamId),
    rank: r.rank,
    points: r.points,
    change: rankChange(earlier, r.teamId, r.rank),
    games: s.scores.filter((x) => x.week === weekNumber && x.teamId === r.teamId && x.status === 'active').length,
    here: live ? !!s.checkIns[r.teamId] : (result.machinePoints.get(r.teamId) ?? 0) > 0
  }));
}

export interface BoardRow {
  team: STeam;
  rank: number;
  /** The team's best score on this machine that week. */
  best: SScore;
  points: number;
  games: number;
}

/** One machine's leaderboard for one week. A broken machine still lists its scores, with 0 points. */
export function machineBoard(s: SampleState, weekNumber: number, machineId: string): BoardRow[] {
  const result = weekResult(s, weekNumber);
  let rows = result.boards.get(machineId);
  if (!rows) {
    const scores = s.scores.filter((x) => x.week === weekNumber && x.machineId === machineId && x.status === 'active');
    rows = (scoreNight(scores, [machineId], result.teamIds.length).boards.get(machineId) ?? []).map((r) => ({ ...r, points: 0 }));
  }
  return rows.map((r) => ({
    team: team(s, r.teamId),
    rank: 1 + rows.filter((o) => o.best > r.best).length,
    best: r.bestScore,
    points: r.points,
    games: r.attempts
  }));
}

/**
 * The highest score that counts on a machine all season, or undefined if nobody has one.
 * A score from a night the machine was out does not count, and neither does a voided one.
 */
export function seasonHigh(s: SampleState, machineId: string): SScore | undefined {
  let top: SScore | undefined;
  for (const x of s.scores) {
    if (x.machineId !== machineId || x.status !== 'active') continue;
    const week = weekOf(s, x.week);
    if (!week || !week.machineIds.includes(machineId) || week.out[machineId]) continue;
    if (!top || x.score > top.score) top = x;
  }
  return top;
}

/** Holding the season high score on a machine when the season ends is worth this many extra points. */
export const SEASON_HIGH_BONUS = 10;

/** The league nights (weeks 1 to 8) are all finished. Finals are separate. */
export const seasonOver = (s: SampleState) => s.weeks.filter((w) => w.week <= 8).every((w) => w.state === 'final');

export interface SeasonHighBonus {
  machine: SMachine;
  team: STeam;
  score: SScore;
}

/** Who holds the season high on each machine right now. Each one earns the bonus if it still stands at the end. */
export function seasonHighBonuses(s: SampleState): SeasonHighBonus[] {
  const out: SeasonHighBonus[] = [];
  for (const m of s.machines) {
    const top = seasonHigh(s, m.machineId);
    if (top && inTheRunning(team(s, top.teamId))) out.push({ machine: m, team: team(s, top.teamId), score: top });
  }
  return out;
}

/** Weeks that have points: finished ones and the open one. */
export const playedWeeks = (s: SampleState) => s.weeks.filter((w) => w.week <= 8 && w.state !== 'upcoming');

export interface SeasonRow {
  team: STeam;
  rank: number;
  points: number;
  /** Every machine point the team earned playing this season (Option 1's total before challenges and bonuses). The tiebreak under Option 2. */
  machinePoints: number;
  /** Points taken off for forfeits: 50 at every 3rd one (3, 6, 9...). 0 when none. */
  penalty: number;
  /** Places moved since the week before. Undefined in week 1. */
  change?: number;
}

export interface NightPoints {
  week: number;
  option1: Record<string, number>;
  option2: Record<string, number>;
  /** Season rank after this week, per scoring option. */
  ranks: { option1: Record<string, number>; option2: Record<string, number> };
}

export interface Season {
  option1: SeasonRow[]; // machine points add up
  option2: SeasonRow[]; // rank the night
  byNight: NightPoints[];
  nightsPlayed: number;
}

const seasonCache = new WeakMap<SampleState, Season>();

/**
 * Season standings under both scoring options, including tonight so far. On top of the points
 * earned playing, a team's total includes challenge points won or lost and, once the season is
 * over, 10 points for each machine it holds the season high on.
 */
/** Winning the most challenges in the season is worth this many extra points. */
export const CHALLENGE_CHAMPION_BONUS = 10;

export interface ChallengeRecord {
  team: STeam;
  wins: number;
  losses: number;
  /** The points put up on the challenges this team won. It breaks a tie on wins. */
  pointsWon: number;
}

/**
 * The race for Challenge Champion: every team that has finished a challenge, most wins first.
 * Points won breaks a tie on wins. A tied challenge counts for nobody.
 */
export function challengeRace(s: SampleState): ChallengeRecord[] {
  const records = new Map<string, ChallengeRecord>();
  const of = (teamId: string) => {
    let r = records.get(teamId);
    if (!r) records.set(teamId, (r = { team: team(s, teamId), wins: 0, losses: 0, pointsWon: 0 }));
    return r;
  };
  for (const c of s.challenges) {
    if (c.status !== 'settled' || !c.winnerTeamId) continue;
    const loserId = c.winnerTeamId === c.fromTeamId ? c.toTeamId : c.fromTeamId;
    const winner = of(c.winnerTeamId);
    winner.wins += 1;
    winner.pointsWon += c.stake;
    of(loserId).losses += 1;
  }
  return [...records.values()]
    .filter((r) => inTheRunning(r.team))
    .sort((a, b) => b.wins - a.wins || b.pointsWon - a.pointsWon || a.losses - b.losses || a.team.teamName.localeCompare(b.team.teamName));
}

/**
 * Who takes the Challenge Champion bonus as things stand: the most wins, then the most points
 * won. It is more than one team only when they are level on both, and then each gets the bonus.
 */
export function challengeChampions(s: SampleState): ChallengeRecord[] {
  const race = challengeRace(s);
  const top = race[0];
  if (!top || top.wins === 0) return [];
  return race.filter((r) => r.wins === top.wins && r.pointsWon === top.pointsWon);
}

// ---- Season-end bonus stars (Matt, Nov 3) ----

/** Most season highs held when the season ends. On top of the 10 points per season high. */
export const HIGH_SCORE_CHAMPION_BONUS = 5;
/** Most games played this season. */
export const GRINDERS_BONUS = 5;
/** Most @POCPBC Collab posts counted this season. */
export const SOCIAL_MEDIA_MASTER_BONUS = 5;

export interface BonusRaceRow { team: STeam; count: number }

/** Teams by a count, most first, only teams that can still win season prizes and have at least one. */
function race(s: SampleState, count: (teamId: string) => number): BonusRaceRow[] {
  return s.teams
    .filter(inTheRunning)
    .map((t) => ({ team: t, count: count(t.teamId) }))
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count || a.team.teamName.localeCompare(b.team.teamName));
}
/** The leaders of a race: everyone level at the top shares it. */
export const raceLeaders = (rows: BonusRaceRow[]) => rows.filter((r) => r.count === rows[0]?.count);

export function highScoreRace(s: SampleState): BonusRaceRow[] {
  const held = new Map<string, number>();
  for (const m of s.machines) {
    const top = seasonHigh(s, m.machineId);
    if (top) held.set(top.teamId, (held.get(top.teamId) ?? 0) + 1);
  }
  return race(s, (id) => held.get(id) ?? 0);
}
export function gamesRace(s: SampleState): BonusRaceRow[] {
  const games = new Map<string, number>();
  for (const x of s.scores) if (x.status === 'active') games.set(x.teamId, (games.get(x.teamId) ?? 0) + 1);
  return race(s, (id) => games.get(id) ?? 0);
}
export function socialRace(s: SampleState): BonusRaceRow[] {
  const posts = new Map<string, number>();
  for (const p of s.socialPosts ?? []) if (p.status === 'counted') posts.set(p.teamId, (posts.get(p.teamId) ?? 0) + 1);
  return race(s, (id) => posts.get(id) ?? 0);
}

/** An Instagram post or reel address, cleaned; undefined if it isn't one. */
export function cleanInstagramUrl(raw: string): string | undefined {
  const m = raw.trim().match(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\/(?:[A-Za-z0-9._]+\/)?(p|reel|reels)\/([A-Za-z0-9_-]{5,40})\/?(?:[?#].*)?$/i);
  return m ? `https://www.instagram.com/${m[1]!.toLowerCase() === 'p' ? 'p' : 'reel'}/${m[2]}/` : undefined;
}

/** The league's official season scoring: Option 2 unless an admin picks Option 1 on League setup. */
export const scoringOf = (s: Pick<SampleState, 'scoring'>): SeasonOption => (s.scoring === 'option1' ? 'option1' : 'option2');

// ---- Machine guides ----

const VIDEO_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'];
/**
 * A guide link an admin pasted: a full https address up to 500 characters. A video must be on
 * YouTube. Returns '' for an empty box and undefined for an address that won't do.
 */
export function cleanGuideUrl(raw: string, kind: 'rules' | 'video'): string | undefined {
  const text = raw.trim();
  if (!text) return '';
  if (text.length > 500) return undefined;
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`); } catch { return undefined; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
  url.protocol = 'https:';
  if (!url.hostname.includes('.')) return undefined;
  if (kind === 'video' && !VIDEO_HOSTS.includes(url.hostname.toLowerCase())) return undefined;
  return url.toString();
}

/** Where the "Find it" buttons search. */
export const guideSearch = (name: string, kind: 'rules' | 'video') =>
  kind === 'rules'
    ? `https://www.google.com/search?q=${encodeURIComponent(`${name} pinball rulesheet pintips OR tiltforums`)}`
    : `https://www.youtube.com/results?search_query=${encodeURIComponent(`${name} pinball tutorial`)}`;

// ---- Share cards ----

export const DEFAULT_HASHTAG = '#SplitFlipperIsland';
/** The league posts from the collective's account (Matt, Nov 3). */
export const DEFAULT_HANDLE = '@POCPBC';
/** An account name: letters, numbers, dots and underscores, up to 30, with one @ in front. '' for none. */
export function cleanHandle(raw: string): string {
  const name = raw.trim().replace(/^@+/, '').replace(/[^A-Za-z0-9._]/g, '').slice(0, 30);
  return name ? `@${name}` : '';
}
/** A hashtag: letters, numbers and underscores, up to 40, with one # in front. '' for none. */
export function cleanHashtag(raw: string): string {
  const tag = raw.trim().replace(/^#+/, '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 40);
  return tag ? `#${tag}` : '';
}
/** What a Share card prints: the league's account (may be '') and hashtag. */
export function socialOf(s: Pick<SampleState, 'social'>): { handle: string; hashtag: string } {
  return {
    handle: s.social?.handle === undefined ? DEFAULT_HANDLE : cleanHandle(s.social.handle),
    hashtag: s.social?.hashtag === undefined ? DEFAULT_HASHTAG : cleanHashtag(s.social.hashtag)
  };
}

/** The official season standings (the scoring option the league uses). */
export const standingsOf = (s: SampleState): SeasonRow[] => season(s)[scoringOf(s)];

/** Every 3rd forfeit in a season costs this many points (Matt, Nov 2). A total can go below zero. */
export const FORFEIT_PENALTY = 50;

/**
 * The forfeit penalty taken in each week, per team: a team that reaches its 3rd, 6th, 9th...
 * forfeit (forgiven ones don't count) loses FORFEIT_PENALTY that week.
 */
export function forfeitPenalties(s: SampleState, weeks: number[]): Map<string, number>[] {
  const counted = (s.forfeits ?? []).filter((f) => !f.forgiven);
  const seen = new Map<string, number>();
  return weeks.map((week) => {
    const out = new Map<string, number>();
    for (const f of counted.filter((x) => x.week === week)) {
      const n = (seen.get(f.teamId) ?? 0) + 1;
      seen.set(f.teamId, n);
      if (n % FORFEIT_LIMIT === 0) out.set(f.teamId, (out.get(f.teamId) ?? 0) + FORFEIT_PENALTY);
    }
    return out;
  });
}

export function season(s: SampleState): Season {
  const hit = seasonCache.get(s);
  if (hit) return hit;
  const weeks = playedWeeks(s);
  const teamIds = approvedTeams(s).map((t) => t.teamId);
  const results = weeks.map((w) => weekResult(s, w.week));
  const penalties = forfeitPenalties(s, weeks.map((w) => w.week));
  // Machine points earned playing: shown with every row and the tiebreak under Option 2.
  const machineNightly = results.map((r) => new Map(r.machinePoints));
  const machineTotals = new Map<string, number>();
  for (const night of machineNightly) for (const [teamId, points] of night) machineTotals.set(teamId, (machineTotals.get(teamId) ?? 0) + points);
  const penaltyTotals = new Map<string, number>();
  for (const night of penalties) for (const [teamId, points] of night) penaltyTotals.set(teamId, (penaltyTotals.get(teamId) ?? 0) + points);
  const bonuses = seasonOver(s) ? seasonHighBonuses(s) : [];
  const champions = seasonOver(s) ? challengeChampions(s) : [];
  const stars: [BonusRaceRow[], number][] = seasonOver(s)
    ? [[raceLeaders(highScoreRace(s)), HIGH_SCORE_CHAMPION_BONUS], [raceLeaders(gamesRace(s)), GRINDERS_BONUS], [raceLeaders(socialRace(s)), SOCIAL_MEDIA_MASTER_BONUS]]
    : [];
  const build = (pick: (r: WeekResult) => Map<string, number>, tiebreak: boolean) => {
    // A team's season total is what it earned playing, plus or minus what it won or lost in
    // challenges. A challenge is paid from the points a team has at that moment, so `have`
    // tracks the running total and a team can never pay more than it has.
    const have = new Map<string, number>();
    const nightly = results.map((r, i) => {
      const night = new Map(pick(r));
      // The forfeit penalty comes off in the week of the 3rd (6th, 9th...) forfeit.
      for (const [teamId, minus] of penalties[i]!) night.set(teamId, (night.get(teamId) ?? 0) - minus);
      for (const [teamId, points] of night) have.set(teamId, (have.get(teamId) ?? 0) + points);
      for (const c of s.challenges) {
        if (c.week !== weeks[i]!.week || c.status !== 'settled' || !c.winnerTeamId) continue;
        const loserId = c.winnerTeamId === c.fromTeamId ? c.toTeamId : c.fromTeamId;
        const paid = Math.min(c.stake, Math.max(have.get(loserId) ?? 0, 0));
        if (paid <= 0) continue;
        for (const [teamId, delta] of [[loserId, -paid], [c.winnerTeamId, paid]] as const) {
          night.set(teamId, (night.get(teamId) ?? 0) + delta);
          have.set(teamId, (have.get(teamId) ?? 0) + delta);
        }
      }
      return night;
    });
    // The season-high bonus lands with the last league night, once every night is final.
    const last = nightly[nightly.length - 1];
    if (last) for (const b of bonuses) last.set(b.team.teamId, (last.get(b.team.teamId) ?? 0) + SEASON_HIGH_BONUS);
    // So does the Challenge Champion bonus.
    if (last) for (const c of champions) last.set(c.team.teamId, (last.get(c.team.teamId) ?? 0) + CHALLENGE_CHAMPION_BONUS);
    // And the other bonus stars (Matt, Nov 3): most season highs, most games, most @POCPBC posts.
    if (last) for (const [rows, bonus] of stars) for (const r of rows) last.set(r.team.teamId, (last.get(r.team.teamId) ?? 0) + bonus);
    const ranks = runningRanks(nightly, teamIds, tiebreak ? machineNightly : undefined);
    const totals = new Map<string, number>();
    for (const night of nightly) for (const [teamId, points] of night) totals.set(teamId, (totals.get(teamId) ?? 0) + points);
    const rows: SeasonRow[] = rankTotals(totals, teamIds, tiebreak ? machineTotals : undefined).map((r) => ({
      team: team(s, r.teamId), rank: r.rank, points: r.points, change: rankChange(ranks[ranks.length - 2], r.teamId, r.rank),
      machinePoints: machineTotals.get(r.teamId) ?? 0, penalty: penaltyTotals.get(r.teamId) ?? 0
    }));
    return { nightly, ranks, rows };
  };
  const one = build((r) => r.machinePoints, false);
  // Under Option 2, teams level on points are split by total machine points (Matt, Nov 2):
  // in the table, at the finals cut line and in the seeds.
  const two = build((r) => r.nightPoints, true);
  const out: Season = {
    option1: one.rows,
    option2: two.rows,
    nightsPlayed: weeks.length,
    byNight: weeks.map((w, i) => ({
      week: w.week,
      option1: Object.fromEntries(one.nightly[i]!),
      option2: Object.fromEntries(two.nightly[i]!),
      ranks: { option1: Object.fromEntries(one.ranks[i]!), option2: Object.fromEntries(two.ranks[i]!) }
    }))
  };
  seasonCache.set(s, out);
  return out;
}

// ---- One team ----

export interface PlayedMachine {
  machine: SMachine;
  games: number;
  best: SScore;
  points: number;
  rank: number;
}

export interface TeamTonight {
  team: STeam;
  row: TonightRow | undefined;
  teamCount: number;
  checkedInAt: string | undefined;
  /** Machines in play that the team has no score on yet. */
  toPlay: SMachine[];
  played: PlayedMachine[];
}

export function teamTonight(s: SampleState, teamId: string, weekNumber = currentWeek(s).week): TeamTonight {
  const week = weekOf(s, weekNumber)!;
  const rows = tonightRows(s, weekNumber);
  const played: PlayedMachine[] = [];
  const toPlay: SMachine[] = [];
  for (const machineId of countedMachines(s, week)) {
    const row = machineBoard(s, weekNumber, machineId).find((r) => r.team.teamId === teamId);
    if (row) played.push({ machine: machine(s, machineId), games: row.games, best: row.best, points: row.points, rank: row.rank });
    else toPlay.push(machine(s, machineId));
  }
  return { team: team(s, teamId), row: rows.find((r) => r.team.teamId === teamId), teamCount: rows.length, checkedInAt: week.state === 'open' ? s.checkIns[teamId] : undefined, toPlay, played };
}

export interface TeamSeason {
  team: STeam;
  row: SeasonRow | undefined;
  games: number;
  bestNight: { week: number; rank: number } | undefined;
  /** Times the team finished 1st on a machine in a week. */
  machineWins: number;
  badges: string[];
  bests: { machine: SMachine; week: number; score: SScore }[];
  weeks: { week: number; rank: number; points: number; open: boolean; played: boolean }[];
}

export function teamSeason(s: SampleState, teamId: string, option: SeasonOption = scoringOf(s)): TeamSeason {
  const mine = s.scores.filter((x) => x.teamId === teamId && x.status === 'active');
  const weeks = playedWeeks(s)
    .filter((w) => team(s, teamId).firstWeek <= w.week)
    .map((w) => {
      const row = tonightRows(s, w.week).find((r) => r.team.teamId === teamId);
      return { week: w.week, rank: row?.rank ?? 0, points: row?.points ?? 0, open: w.state === 'open', played: mine.some((x) => x.week === w.week) };
    });
  const finished = weeks.filter((w) => w.played && w.rank > 0);
  const bestNight = finished.length ? finished.reduce((a, b) => (b.rank < a.rank ? b : a)) : undefined;

  let machineWins = 0;
  for (const w of playedWeeks(s)) for (const id of countedMachines(s, w)) if (machineBoard(s, w.week, id)[0]?.team.teamId === teamId) machineWins += 1;

  const bests = s.machines
    .map((m) => {
      const top = mine.filter((x) => x.machineId === m.machineId).sort((a, b) => b.score - a.score)[0];
      return top ? { machine: m, week: top.week, score: top } : undefined;
    })
    .filter((b) => b !== undefined);

  const badges: string[] = [];
  for (const w of playedWeeks(s)) if (w.state === 'final' && tonightRows(s, w.week)[0]?.team.teamId === teamId) badges.push(`Won week ${w.week}`);
  for (const m of s.machines) if (seasonHigh(s, m.machineId)?.teamId === teamId) badges.push(`${m.name} season high`);
  const gamesBy = (scores: SScore[]) => {
    const counts = new Map<string, number>();
    for (const x of scores) counts.set(x.teamId, (counts.get(x.teamId) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  const active = s.scores.filter((x) => x.status === 'active');
  if (gamesBy(active) === teamId) badges.push('The Grinders: most games this season');
  for (const w of playedWeeks(s)) if (w.state === 'final' && gamesBy(active.filter((x) => x.week === w.week)) === teamId) badges.push(`Most games, week ${w.week}`);

  return {
    team: team(s, teamId),
    row: season(s)[option].find((r) => r.team.teamId === teamId),
    games: mine.length,
    bestNight: bestNight && { week: bestNight.week, rank: bestNight.rank },
    machineWins,
    badges,
    bests,
    weeks
  };
}

/** "5th this season, 122 points", or what to say for a team with no standing yet. */
export function seasonLine(s: SampleState, teamId: string, option: SeasonOption = scoringOf(s)): string {
  const t = team(s, teamId);
  if (t.status === 'pending') return 'Waiting for a league admin to approve this team';
  if (t.firstWeek > currentWeek(s).week) return `New team. Starts in week ${t.firstWeek}`;
  const row = season(s)[option].find((r) => r.team.teamId === teamId);
  if (!row) return 'No points yet';
  return `${ordinal(row.rank)} this season, ${row.points} ${row.points === 1 ? 'point' : 'points'}`;
}

// ---- Scores, for the admin pages ----

/** What an admin sees next to a score. */
export function checkLabel(x: SScore): string {
  if (x.status === 'voided') return `Voided: ${x.reason ?? 'no reason given'}`;
  if (x.check === 'flagged') return `Needs a look: ${x.flag ? x.flag.charAt(0).toLowerCase() + x.flag.slice(1) : 'flagged'}`;
  if (x.check === 'checked') return `Checked by ${x.checkedBy ?? 'an admin'}`;
  return 'Not checked';
}

export interface ScoreFilter {
  week?: number;
  teamId?: string;
  machineId?: string;
  /** 'flagged' = needs a look, 'unchecked' = nobody has looked yet. Both leave out voided scores. */
  check?: 'flagged' | 'unchecked';
}

/** Scores matching the filter, newest first. Voided scores are included unless filtering by check. */
export function scoreList(s: SampleState, filter: ScoreFilter = {}): SScore[] {
  return s.scores
    .filter(
      (x) =>
        (filter.week === undefined || x.week === filter.week) &&
        (!filter.teamId || x.teamId === filter.teamId) &&
        (!filter.machineId || x.machineId === filter.machineId) &&
        (!filter.check || (x.status === 'active' && x.check === filter.check))
    )
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

export function scoreCounts(s: SampleState, week: number, teamId?: string) {
  const all = scoreList(s, { week, teamId });
  const active = all.filter((x) => x.status === 'active');
  return {
    all: all.length,
    unchecked: active.filter((x) => x.check === 'unchecked').length,
    flagged: active.filter((x) => x.check === 'flagged').length,
    teams: new Set(all.map((x) => x.teamId)).size
  };
}

// ---- Lines ----

export interface LineView {
  machine: SMachine;
  /** Set when the machine is out tonight. An out machine has no line. */
  out?: { at: string; reason: string };
  /** Down right now (Nov 5): no line until it's back. */
  down?: boolean;
  teams: STeam[];
  playing: STeam | undefined;
  waiting: STeam[];
}

/** Every machine picked for the open week, with its line. Empty when no night is open. */
export function linesView(s: SampleState): LineView[] {
  const week = currentWeek(s);
  if (week.state !== 'open') return [];
  return week.machineIds.map((machineId) => {
    const teams = !playableNow(week, machineId) ? [] : (s.lines.find((l) => l.machineId === machineId)?.teamIds ?? []).map((id) => team(s, id));
    return { machine: machine(s, machineId), out: week.out[machineId], down: isDown(week, machineId), teams, playing: teams[0], waiting: teams.slice(1) };
  });
}

export interface MyLine {
  machine: SMachine;
  /** 1 = playing now, 2 = next, 3 = third in line... */
  position: number;
  joinedAt: string;
  ahead: STeam[];
  notify: boolean;
  /** For the front team: when the 5 minutes to start began (real ms), and whether they started. */
  upAt?: number;
  started: boolean;
  turnId?: string;
}

/** The line a team is in, if any. A team can be in one line at a time. */
export function lineFor(s: SampleState, teamId = s.myTeamId): MyLine | undefined {
  for (const line of s.lines) {
    const index = line.teamIds.indexOf(teamId);
    if (index === -1) continue;
    return {
      machine: machine(s, line.machineId),
      position: index + 1,
      joinedAt: line.joinedAt[teamId] ?? s.now,
      ahead: line.teamIds.slice(0, index).map((id) => team(s, id)),
      notify: line.notify.includes(teamId),
      upAt: index === 0 ? line.upAt : undefined,
      started: index === 0 ? line.started !== false : false,
      turnId: index === 0 ? line.turnId : undefined
    };
  }
  return undefined;
}

/** "playing now", "next", "3rd in line" */
export const placeInLine = (position: number) => (position === 1 ? 'playing now' : position === 2 ? 'next' : `${ordinal(position)} in line`);

/** "Nobody in line", "1 team in line", "3 teams in line" */
export const lineCount = (count: number) => (count === 0 ? 'Nobody in line' : `${count} ${count === 1 ? 'team' : 'teams'} in line`);

// ---- Challenges ----

export interface ChallengeView {
  challenge: SChallenge;
  machine: SMachine;
  from: STeam;
  to: STeam;
  fromBest: number | undefined;
  toBest: number | undefined;
  /** Who is ahead right now (live) or who won (settled). */
  leader: STeam | undefined;
}

export function challengeView(s: SampleState, c: SChallenge): ChallengeView {
  const best = (teamId: string) => {
    const scores = s.scores.filter((x) => x.week === c.week && x.machineId === c.machineId && x.teamId === teamId && x.status === 'active');
    return scores.length ? Math.max(...scores.map((x) => x.score)) : undefined;
  };
  const fromBest = best(c.fromTeamId);
  const toBest = best(c.toTeamId);
  let leaderId = c.winnerTeamId;
  if (c.status === 'live' && (fromBest ?? 0) !== (toBest ?? 0)) leaderId = (fromBest ?? 0) > (toBest ?? 0) ? c.fromTeamId : c.toTeamId;
  return { challenge: c, machine: machine(s, c.machineId), from: team(s, c.fromTeamId), to: team(s, c.toTeamId), fromBest, toBest, leader: leaderId ? team(s, leaderId) : undefined };
}

export function challenges(s: SampleState, teamId = s.myTeamId) {
  const views = s.challenges.map((c) => challengeView(s, c));
  return {
    /** Someone challenged this team and is waiting for an answer. */
    waitingOnMe: views.filter((v) => v.challenge.status === 'waiting' && v.to.teamId === teamId),
    /** This team challenged someone who has not answered. */
    sentByMe: views.filter((v) => v.challenge.status === 'waiting' && v.from.teamId === teamId),
    live: views.filter((v) => v.challenge.status === 'live'),
    settled: views.filter((v) => v.challenge.status === 'settled').sort((a, b) => b.challenge.week - a.challenge.week)
  };
}

// ---- Finals ----

export interface FinalRow {
  seed: number;
  team: STeam;
  /** Points per game: 4 for 1st down to 1 for 4th. Undefined until the game is played. */
  games: (number | undefined)[];
  total: number;
}

export function finalTable(s: SampleState, final: SFinal): FinalRow[] {
  return final.teamIds.map((teamId, i) => {
    const games = final.games.map((g) => (g.places ? 5 - (g.places[teamId] ?? 5) : undefined));
    return { seed: i + 1, team: team(s, teamId), games, total: games.reduce<number>((sum, g) => sum + (g ?? 0), 0) };
  });
}

/** Who would play in each final if the season ended now. */
export function finalsPreview(s: SampleState, option: SeasonOption = scoringOf(s)) {
  // An eliminated team keeps its place in the table but can't make the finals.
  const rows = season(s)[option].filter((r) => inTheRunning(r.team));
  return { championship: rows.slice(0, 4), secondChance: rows.slice(4, 8) };
}

// ---- Counts for the admin home page ----

export function adminSummary(s: SampleState) {
  const week = currentWeek(s);
  const counts = scoreCounts(s, week.week);
  const lines = linesView(s);
  const inPlay = countedMachines(s, week);
  return {
    week,
    teams: teamsIn(s, week.week).length,
    here: teamsIn(s, week.week).filter((t) => s.checkIns[t.teamId]).length,
    /** Teams that tapped "I'm here" and wait for an admin to confirm. */
    asking: teamsIn(s, week.week).filter((t) => !s.checkIns[t.teamId] && s.checkInRequests?.[t.teamId]).length,
    scores: counts,
    lineTeams: lines.reduce((sum, l) => sum + l.teams.length, 0),
    lineMachines: lines.filter((l) => l.teams.length > 0).length,
    machinesIn: inPlay.map((id) => machine(s, id)),
    machinesOut: Object.keys(week.out).map((id) => machine(s, id)),
    pending: pendingTeams(s).length,
    waitlist: s.waitlist.length
  };
}

/** Week numbers a machine was or is picked for, e.g. [1, 2, 3, 4, 5]. */
export const machineWeeks = (s: SampleState, machineId: string) =>
  s.weeks.filter((w) => w.week <= 8 && w.state !== 'upcoming' && w.machineIds.includes(machineId)).map((w) => w.week);

// ---- Charts ----

/** 61,204,880 -> "61M"; 2,500,000 -> "2.5M"; 850,000 -> "850K". For chart axes, where the full number will not fit. */
export function shortScore(n: number): string {
  const trim = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
  if (n >= 1_000_000_000) return `${trim(n / 1_000_000_000)}B`;
  if (n >= 1_000_000) return `${trim(n / 1_000_000)}M`;
  if (n >= 1_000) return `${trim(n / 1_000)}K`;
  return String(n);
}

export interface ScoreSpreadRow {
  /** A week number, or 'all' for every week added together. */
  week: number | 'all';
  label: string;
  /** Games that landed in each score range, in the same order as `bands`. */
  counts: number[];
  games: number;
  average: number;
}

export interface ScoreSpread {
  /** The width of one score range, e.g. 10,000,000. */
  step: number;
  bands: { from: number; to: number; label: string }[];
  /** One row per week the machine has scores in, oldest first, then the 'all' row. */
  rows: ScoreSpreadRow[];
  /** The largest count in any single week's range. The 'all' row can go higher. */
  biggest: number;
}

/**
 * Where scores land on one machine across the season. Pinball scores almost never repeat
 * exactly, so they are grouped into ranges ("60M to 70M") and each range counts the games that
 * landed in it. Every game counts once, including a team's second and third tries. Voided
 * scores are left out.
 */
export function scoreSpread(s: SampleState, machineId: string): ScoreSpread | undefined {
  const scores = s.scores.filter((x) => x.machineId === machineId && x.status === 'active');
  if (scores.length === 0) return undefined;
  const top = Math.max(...scores.map((x) => x.score));
  // A round range width that gives about eight ranges: 1, 2, 2.5 or 5 times a power of ten.
  const rough = top / 8;
  const power = Math.pow(10, Math.floor(Math.log10(rough)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((w) => w >= rough) ?? 10 * power;
  const count = Math.floor(top / step) + 1;
  const bands = Array.from({ length: count }, (_, i) => ({ from: i * step, to: (i + 1) * step, label: `${shortScore(i * step)} to ${shortScore((i + 1) * step)}` }));
  const row = (week: number | 'all', label: string, list: SScore[]): ScoreSpreadRow => {
    const counts = bands.map(() => 0);
    for (const x of list) counts[Math.min(Math.floor(x.score / step), count - 1)]! += 1;
    return { week, label, counts, games: list.length, average: list.length ? Math.round(list.reduce((sum, x) => sum + x.score, 0) / list.length) : 0 };
  };
  const weeks = [...new Set(scores.map((x) => x.week))].sort((a, b) => a - b);
  const rows = weeks.map((w) => row(w, `Wk ${w}`, scores.filter((x) => x.week === w)));
  const biggest = Math.max(...rows.flatMap((r) => r.counts));
  rows.push(row('all', 'All', scores));
  return { step, bands, rows, biggest };
}

export interface MachineForm {
  machine: SMachine;
  /** Average machine points per night on this machine, over the nights the team played it and it counted. */
  average: number;
  nights: number;
  games: number;
}

/**
 * How a team does on each machine, for its own coaching card. Points are already on the same
 * scale for every machine (1st earns as many points as there are teams), so machines compare fairly.
 */
export function teamForm(s: SampleState, teamId: string): MachineForm[] {
  const out: MachineForm[] = [];
  for (const m of s.machines) {
    let points = 0;
    let nights = 0;
    let games = 0;
    for (const w of playedWeeks(s)) {
      if (!countedMachines(s, w).includes(m.machineId)) continue;
      const row = machineBoard(s, w.week, m.machineId).find((r) => r.team.teamId === teamId);
      if (!row) continue;
      points += row.points;
      nights += 1;
      games += row.games;
    }
    if (nights > 0) out.push({ machine: m, average: Math.round((points / nights) * 10) / 10, nights, games });
  }
  return out;
}

/**
 * The most a team can put on a challenge right now: 10, or every point it has if that is fewer.
 * "Has" means its season total as it stands this minute, tonight included. A team wagers points
 * it already holds, never points it hopes to win later.
 */
export function maxStake(s: SampleState, teamId = s.myTeamId): number {
  const mine = standingsOf(s).find((r) => r.team.teamId === teamId)?.points ?? 0;
  return Math.min(10, Math.max(mine, 0));
}

/** True if these two teams already have a challenge this week, whoever sent it and however it went. One a night. */
export function alreadyChallenged(s: SampleState, a: string, b: string, week = currentWeek(s).week): boolean {
  return s.challenges.some((c) => c.week === week && ((c.fromTeamId === a && c.toTeamId === b) || (c.fromTeamId === b && c.toTeamId === a)));
}

/** How many turns a team has forfeited: tonight (the current week) and all season. */
export function forfeitCounts(s: SampleState, teamId: string): { tonight: number; season: number; forgiven: number } {
  const mine = (s.forfeits ?? []).filter((f) => f.teamId === teamId);
  const all = mine.filter((f) => !f.forgiven);
  const week = currentWeek(s).week;
  return { tonight: all.filter((f) => f.week === week).length, season: all.length, forgiven: mine.length - all.length };
}

/** One forfeit forgiveness per team per night: has this team used tonight's? */
export const forgivenTonight = (s: SampleState, teamId: string) =>
  (s.forfeits ?? []).some((f) => f.teamId === teamId && f.forgiven && f.week === currentWeek(s).week);

/** Every this-many forfeits in a season (3, 6, 9...) cost FORFEIT_PENALTY points. */
export const FORFEIT_LIMIT = 3;

// ---- Running the finals (admin) ----

export type Bracket = 'championship' | 'secondChance';

/**
 * The finals machine pool: every machine on the league's list that night, minus any marked out on
 * finals night. A machine added the day of counts (Matt, Nov 2: the lineup changes up to the night).
 */
export function finalsPool(s: SampleState): SMachine[] {
  const finalsNight = s.weeks.find((w) => w.week === 9);
  return s.machines.filter((m) => !m.removed && !finalsNight?.out[m.machineId]);
}

/** Where the current game stands, for the admin finals page. */
export function finalsStep(final: SFinal):
  | { kind: 'choose'; game: number; teamId: string; canSpot: boolean; spotsLeft: number[]; mustMachine: boolean }
  | { kind: 'scores'; game: number }
  | { kind: 'playoff'; tied: string[] }
  | { kind: 'done' } {
  if (final.winnerId) return { kind: 'done' };
  const n = final.games.length;
  const g = final.games[n - 1];
  if (g && !g.places) {
    if (g.machineId && g.order) return { kind: 'scores', game: n - 1 };
    const picks = g.picks ?? [];
    const teamId = final.teamIds[picks.length]!;
    const taken = picks.map((p) => p.pick).filter((p): p is number => typeof p === 'number');
    const spotsLeft = [1, 2, 3, 4].filter((x) => !taken.includes(x));
    const machinePicked = picks.some((p) => p.pick === 'machine');
    const last = picks.length === final.teamIds.length - 1;
    return { kind: 'choose', game: n - 1, teamId, canSpot: n - 1 > 0 && !(last && !machinePicked), spotsLeft, mustMachine: n - 1 === 0 || (last && !machinePicked) };
  }
  if (n < 3) return { kind: 'choose', game: n, teamId: final.teamIds[0]!, canSpot: n > 0, spotsLeft: [1, 2, 3, 4], mustMachine: n === 0 };
  // Three games in: a clear leader wins; a tie at the top goes to a one-ball playoff.
  const totals = final.teamIds.map((id) => ({ id, total: final.games.reduce((sum, gm) => sum + (gm.places ? 5 - (gm.places[id] ?? 5) : 0), 0) }));
  const top = Math.max(...totals.map((t) => t.total));
  const tied = totals.filter((t) => t.total === top).map((t) => t.id);
  return tied.length > 1 ? { kind: 'playoff', tied } : { kind: 'done' };
}

/** Machines already played (or picked) in this final. */
export const finalsUsed = (final: SFinal) => final.games.map((g) => g.machineId).filter(Boolean);

// ---- Check-in, subs, withdrawn teams ----

/** Only a check-in the admin has confirmed lets a team join lines and submit scores. */
export const canPlayTonight = (s: SampleState, teamId: string) => !!s.checkIns[teamId];

/** Which partners have used their one sub this season. */
export function subsUsed(s: SampleState, teamId: string): Partial<Record<0 | 1, SSub>> {
  const used: Partial<Record<0 | 1, SSub>> = {};
  for (const x of s.subs ?? []) if (x.teamId === teamId) used[x.outPlayer] = x;
  return used;
}

/** A sub has to be someone not in the league. Returns the problem, or undefined if the name is fine. */
export function subProblem(s: SampleState, name: string): string | undefined {
  const n = name.trim().toLowerCase();
  if (!n) return 'Type the sub\'s name.';
  const inLeague = s.teams.filter((t) => t.status !== 'withdrawn').some((t) => t.players.some((p) => p.trim().toLowerCase() === n));
  if (inLeague) return 'That name is already a player in the league. A sub has to be someone not in the league.';
  return undefined;
}

export const withdrawnTeams = (s: SampleState) => s.teams.filter((t) => t.status === 'withdrawn');

/** Teams can check in from this many minutes before the night opens. */
export const CHECK_IN_EARLY = 30;

/** Whether teams can check in right now, and how long until the night opens. */
export function checkInWindow(s: SampleState): { open: boolean; minutesToOpen: number } {
  const n = nightStatus(s);
  if (n.open) return { open: true, minutesToOpen: 0 };
  if (n.week.state !== 'upcoming') return { open: false, minutesToOpen: -1 };
  const m = minutesBetween(s.now, n.opensAt);
  return { open: m >= 0 && m <= CHECK_IN_EARLY, minutesToOpen: m };
}

// ---- No-shows ----

/** No-shows allowed in a season. The next one eliminates the team. */
export const NO_SHOW_LIMIT = 2;

/** No-shows that count (not excused). */
/**
 * A team's season record of the things that cost it: no-shows (excused ones left out), who used
 * their one sub and when, forfeited turns (forgiven ones left out) and the points they cost.
 * Shown on the team's page only when there is something to show (Matt, Nov 2).
 */
export function teamRecord(s: SampleState, teamId: string) {
  const t = team(s, teamId);
  const noShows = (s.noShows ?? []).filter((n) => n.teamId === teamId && !n.excused).map((n) => n.week).sort((a, b) => a - b);
  const subs = (s.subs ?? []).filter((x) => x.teamId === teamId).sort((a, b) => a.week - b.week)
    .map((x) => ({ week: x.week, out: t.players[x.outPlayer] || `Player ${x.outPlayer + 1}`, sub: x.subName }));
  const forfeits = (s.forfeits ?? []).filter((f) => f.teamId === teamId && !f.forgiven).length;
  const penalty = Math.floor(forfeits / FORFEIT_LIMIT) * FORFEIT_PENALTY;
  return { noShows, subs, forfeits, penalty, any: noShows.length > 0 || subs.length > 0 || forfeits > 0 };
}

export const noShowCount = (s: SampleState, teamId: string) => (s.noShows ?? []).filter((n) => n.teamId === teamId && !n.excused).length;
export * from './stats.js';
