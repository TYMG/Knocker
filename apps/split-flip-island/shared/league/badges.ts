// Badges (Matt, Nov 3: "gamify everything about this season": the pinball, the challenges and
// social). Every badge has an exact rule worked out from the league record, so nothing needs an
// admin's judgment. A few carry points at season end (the bonus stars); the rest are bragging rights.
//
// Badges for a night only count once that night is final, except where noted. Badges that follow
// a person across seasons (Veteran, Champion's Ring, Career Marathon...) are in players.ts.
// Doctor's Orders follows the Love Dr.'s check-up (loveDr.ts checkUp: "Next week, start on X").
import {
  CHALLENGE_CHAMPION_BONUS, GRINDERS_BONUS, HIGH_SCORE_CHAMPION_BONUS, SOCIAL_MEDIA_MASTER_BONUS,
  challengeChampions, countedMachines, gamesRace, highScoreRace, machineBoard, playedWeeks, raceLeaders,
  season, scoringOf, seasonHigh, socialRace, tonightRows
} from './league.js';
import { headToHead, playLabel, playTime } from './stats.js';
import { checkUp } from './loveDr.js';
import { addMinutes, at } from './time.js';
import type { SampleState, SScore, SWeek } from './types.js';

export type BadgeKind = 'bonus' | 'machine' | 'night' | 'challenge' | 'timing' | 'long-haul';

export interface Badge {
  /** Stable id, e.g. "won-week-3" or "grinder-godzilla": new ones are celebrated once. */
  id: string;
  name: string;
  /** What it was for, in a few words. */
  detail: string;
  kind: BadgeKind;
  /** Points at season end, for the bonus stars. */
  points?: number;
  /** For tiers: 1, 2, 3... */
  tier?: number;
}

export const GRINDER_TIERS = [5, 10, 20];
export const MARATHON_TIERS = [25, 50, 100, 200];
const stars = (n: number) => '★'.repeat(n);

const active = (s: SampleState) => s.scores.filter((x) => x.status === 'active');
const finalWeeks = (s: SampleState) => playedWeeks(s).filter((w) => w.state === 'final');
const byTime = (a: SScore, b: SScore) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
/** When a week's night closed: its date at the closing time (extra minutes only apply tonight). */
const closeOf = (s: SampleState, w: SWeek) => at(w.date, s.night.closesAt);

/** The official season rank of every team after each week (week number -> teamId -> rank). */
function ranksAfter(s: SampleState): Map<number, Record<string, number>> {
  const option = scoringOf(s);
  return new Map(season(s).byNight.map((n) => [n.week, n.ranks[option]]));
}

export function teamBadges(s: SampleState, teamId: string): Badge[] {
  const out: Badge[] = [];
  const add = (b: Badge) => out.push(b);
  const scores = active(s);
  const mine = scores.filter((x) => x.teamId === teamId);
  const finals = finalWeeks(s);

  // ---- Bonus stars (points at season end) ----
  if (challengeChampions(s).some((r) => r.team.teamId === teamId)) add({ id: 'challenge-champion', name: 'Challenge Champion', detail: 'Most challenges won', kind: 'bonus', points: CHALLENGE_CHAMPION_BONUS });
  const highs = highScoreRace(s);
  if (raceLeaders(highs).some((r) => r.team.teamId === teamId)) add({ id: 'high-score-champion', name: 'High Score Champion', detail: `Most season highs (${highs[0]!.count})`, kind: 'bonus', points: HIGH_SCORE_CHAMPION_BONUS });
  const games = gamesRace(s);
  if (raceLeaders(games).some((r) => r.team.teamId === teamId)) add({ id: 'grinders', name: 'The Grinders', detail: `Most games this season (${games[0]!.count})`, kind: 'bonus', points: GRINDERS_BONUS });
  const social = socialRace(s);
  if (raceLeaders(social).some((r) => r.team.teamId === teamId)) add({ id: 'social-media-master', name: 'Social Media Master', detail: `Most @POCPBC posts (${social[0]!.count})`, kind: 'bonus', points: SOCIAL_MEDIA_MASTER_BONUS });

  // ---- Machines ----
  for (const m of s.machines) {
    if (seasonHigh(s, m.machineId)?.teamId === teamId) add({ id: `season-high-${m.machineId}`, name: `${m.name} season high`, detail: 'Holds the season high', kind: 'machine' });
    const n = mine.filter((x) => x.machineId === m.machineId).length;
    const tier = GRINDER_TIERS.filter((t) => n >= t).length;
    if (tier) add({ id: `grinder-${m.machineId}-${tier}`, name: `Grinder ${stars(tier)} ${m.name}`, detail: `${n} games on ${m.name}`, kind: 'machine', tier });
    // Longest game (Matt, Nov 5): the longest timed game on the machine this season, once it has 3.
    const everyone = playTime(s).byMachine.get(m.machineId);
    if (everyone && everyone.games >= 3 && everyone.longest?.teamId === teamId) add({ id: `longest-game-${m.machineId}`, name: `Longest game: ${m.name}`, detail: playLabel(everyone.longest.playMs!), kind: 'machine' });
    const topNights = finals.filter((w) => machineBoard(s, w.week, m.machineId)[0]?.team.teamId === teamId).length;
    if (topNights >= 3) add({ id: `owned-it-${m.machineId}`, name: `Owned It: ${m.name}`, detail: `Best on ${m.name} on ${topNights} nights`, kind: 'machine' });
  }
  // Personal Best: a later game beat the team's own earlier best on the same machine.
  const pb = s.machines.find((m) => {
    let best = -1;
    for (const x of mine.filter((y) => y.machineId === m.machineId).sort(byTime)) {
      if (best >= 0 && x.score > best) return true;
      best = Math.max(best, x.score);
    }
    return false;
  });
  if (pb) add({ id: 'personal-best', name: 'Personal Best', detail: `Beat your own best on ${pb.name}`, kind: 'machine' });

  // ---- Nights ----
  const nightTops = finals.map((w) => ({ w, rows: tonightRows(s, w.week), boards: countedMachines(s, w).map((id) => ({ id, rows: machineBoard(s, w.week, id) })) }));
  for (const { w, rows } of nightTops) if (rows[0]?.team.teamId === teamId && rows[0].points > 0) add({ id: `won-week-${w.week}`, name: `Won week ${w.week}`, detail: 'Top of the night', kind: 'night' });
  const wins = nightTops.filter(({ rows }) => rows[0]?.team.teamId === teamId && rows[0].points > 0).length;
  if (wins >= 3) add({ id: 'hat-trick', name: 'Hat Trick', detail: `Won ${wins} nights`, kind: 'night' });
  let streak = 0, best = 0;
  for (const { rows } of nightTops) {
    const r = rows.find((x) => x.team.teamId === teamId);
    streak = r && r.points > 0 && r.rank <= 3 ? streak + 1 : 0;
    best = Math.max(best, streak);
  }
  if (best >= 3) add({ id: 'hot-streak', name: 'Hot Streak', detail: `Top 3 for ${best} nights in a row`, kind: 'night' });
  const ranks = ranksAfter(s);
  const climb = finals.map((w) => {
    const before = ranks.get(w.week - 1)?.[teamId], after = ranks.get(w.week)?.[teamId];
    return before && after ? before - after : 0;
  }).reduce((a, b) => Math.max(a, b), 0);
  if (climb >= 3) add({ id: 'comeback', name: 'Comeback', detail: `Up ${climb} places in one night`, kind: 'night' });
  const t = s.teams.find((x) => x.teamId === teamId);
  const owed = finals.filter((w) => (t?.firstWeek ?? 1) <= w.week);
  const noShows = (s.noShows ?? []).some((n) => n.teamId === teamId && !n.excused);
  if (owed.length >= 3 && !noShows && owed.every((w) => mine.some((x) => x.week === w.week))) add({ id: 'full-house', name: 'Full House', detail: `Every night so far (${owed.length})`, kind: 'night' });
  for (const { w, boards } of nightTops) {
    const playedHere = boards.filter((b) => b.rows.some((r) => r.team.teamId === teamId));
    const firsts = boards.filter((b) => b.rows[0]?.team.teamId === teamId);
    const games = mine.filter((x) => x.week === w.week).length;
    if (firsts.length >= 2) add({ id: `double-trouble-${w.week}`, name: 'Double Trouble', detail: `1st on ${firsts.length} machines, week ${w.week}`, kind: 'night' });
    if (playedHere.length >= 3 && firsts.length === playedHere.length) add({ id: `clean-sweep-${w.week}`, name: 'Clean Sweep', detail: `1st on every machine you played, week ${w.week}`, kind: 'night' });
    if (games >= 10) add({ id: `iron-couple-${w.week}`, name: 'Iron Couple', detail: `${games} games in week ${w.week}`, kind: 'night' });
    if (boards.length >= 3 && playedHere.length === boards.length) add({ id: `wizard-mode-${w.week}`, name: 'Wizard Mode', detail: `Played every machine, week ${w.week}`, kind: 'night' });
    for (const b of firsts) {
      const [first, second] = b.rows;
      if (first && second && second.best.score > 0 && (first.best.score - second.best.score) / second.best.score < 0.01) {
        add({ id: `photo-finish-${w.week}-${b.id}`, name: 'Photo Finish', detail: `1st by under 1%, week ${w.week}`, kind: 'machine' });
      }
    }
  }

  // ---- Challenges ----
  const settled = s.challenges.filter((c) => c.status === 'settled' && c.winnerTeamId);
  const won = settled.filter((c) => c.winnerTeamId === teamId);
  const lost = settled.filter((c) => (c.fromTeamId === teamId || c.toTeamId === teamId) && c.winnerTeamId !== teamId);
  const otherOf = (c: { fromTeamId: string; toTeamId: string }) => (c.fromTeamId === teamId ? c.toTeamId : c.fromTeamId);
  const rankBefore = (week: number, id: string) => ranks.get(week - 1)?.[id];
  if (won.some((c) => rankBefore(c.week, otherOf(c)) === 1)) add({ id: 'giant-slayer', name: 'Giant Slayer', detail: 'Beat the team in 1st in a challenge', kind: 'challenge' });
  if (won.some((c) => c.stake >= 10)) add({ id: 'all-in', name: 'All In', detail: 'Won a 10-point challenge', kind: 'challenge' });
  if (won.length >= 3 && lost.length === 0) add({ id: 'unbeaten', name: 'Unbeaten', detail: `${won.length} challenges won, none lost`, kind: 'challenge' });
  if (won.some((c) => c.fromTeamId === teamId)) add({ id: 'called-it', name: 'Called It', detail: 'Won a challenge you sent', kind: 'challenge' });
  if (won.some((c) => { const me = rankBefore(c.week, teamId), them = rankBefore(c.week, otherOf(c)); return !!me && !!them && them < me; })) add({ id: 'underdog', name: 'Underdog', detail: 'Beat a team above you in a challenge', kind: 'challenge' });
  if (won.some((c) => lost.some((l) => otherOf(l) === otherOf(c) && (l.week < c.week || (l.week === c.week && l.at < c.at))))) add({ id: 'revenge', name: 'Revenge', detail: 'Beat a team that beat you before', kind: 'challenge' });
  const h2h = headToHead(s, teamId);
  if (h2h.some((r) => r.rival)) add({ id: 'rivals', name: 'Rivals', detail: `With ${h2h.filter((r) => r.rival).length === 1 ? 'one team' : `${h2h.filter((r) => r.rival).length} teams`}`, kind: 'challenge' });
  if (h2h.some((r) => r.rival && r.won > r.lost)) add({ id: 'bragging-rights', name: 'Bragging Rights', detail: 'Ahead in the series with a rival', kind: 'challenge' });

  // ---- Timing (the night has to be final) ----
  for (const w of finals) {
    const night = scores.filter((x) => x.week === w.week).sort(byTime);
    if (night[0]?.teamId === teamId) add({ id: `first-on-board-${w.week}`, name: 'First on the Board', detail: `First score of week ${w.week}`, kind: 'timing' });
    if (night[night.length - 1]?.teamId === teamId) add({ id: `buzzer-beater-${w.week}`, name: 'Buzzer Beater', detail: `Last score of week ${w.week}`, kind: 'timing' });
    // Late Steal: in the last 15 minutes, a score that took 1st on a machine from another team.
    const late = addMinutes(closeOf(s, w), -15);
    const counted = new Set(countedMachines(s, w));
    const stole = night.some((x, i) => {
      if (x.teamId !== teamId || x.at < late || !counted.has(x.machineId)) return false;
      const earlier = night.slice(0, i).filter((y) => y.machineId === x.machineId);
      const top = earlier.reduce<SScore | undefined>((a, y) => (!a || y.score > a.score ? y : a), undefined);
      return !!top && top.teamId !== teamId && x.score > top.score;
    });
    if (stole) add({ id: `late-steal-${w.week}`, name: 'Late Steal', detail: `Took 1st in the last 15 minutes, week ${w.week}`, kind: 'timing' });
  }

  // ---- Season highs over time ----
  for (const m of s.machines) {
    const games = scores.filter((x) => x.machineId === m.machineId).sort(byTime);
    let top: SScore | undefined;
    let dethroned = false;
    const holderByWeek = new Map<number, string>();
    for (const x of games) {
      if (!top || x.score > top.score) {
        // Only a high another team had held since an earlier night counts, not the first night's scramble.
        if (top && top.teamId !== teamId && x.teamId === teamId && top.week < x.week) dethroned = true;
        top = x;
      }
      holderByWeek.set(x.week, top.teamId);
    }
    if (dethroned) add({ id: `dethroned-${m.machineId}`, name: 'Dethroned', detail: `Took the ${m.name} season high`, kind: 'machine' });
    // Lockdown: held it at the end of 4 league nights in a row.
    let run = 0, longest = 0, holder: string | undefined;
    for (const w of playedWeeks(s)) {
      holder = holderByWeek.get(w.week) ?? holder;
      run = holder === teamId ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    if (longest >= 4) add({ id: `lockdown-${m.machineId}`, name: 'Lockdown', detail: `Held the ${m.name} season high ${longest} weeks`, kind: 'machine' });
  }

  // ---- Doctor's Orders: the Love Dr. named a machine to work on, and the next week you beat your best on it ----
  for (const w of finals) {
    const tip = checkUp(s, teamId, w.week - 1)?.nextMachineId;
    if (!tip) continue;
    const earlier = Math.max(-1, ...mine.filter((x) => x.machineId === tip && x.week < w.week).map((x) => x.score));
    if (earlier >= 0 && mine.some((x) => x.machineId === tip && x.week === w.week && x.score > earlier)) {
      add({ id: `doctors-orders-${w.week}`, name: "Doctor's Orders", detail: `Beat your best on ${s.machines.find((m) => m.machineId === tip)?.name ?? 'the machine'} in week ${w.week}`, kind: 'machine' });
    }
  }

  // ---- The long haul ----
  // Time on the Glass (Nov 5): the most time playing this season (timed games only, 3 or more).
  const times = s.teams.map((t) => ({ teamId: t.teamId, ...playTime(s, t.teamId).total })).filter((t) => t.games >= 3).sort((a, b) => b.ms - a.ms);
  if (times[0]?.teamId === teamId && times[0].ms > (times[1]?.ms ?? 0)) add({ id: 'time-on-the-glass', name: 'Time on the Glass', detail: `${playLabel(times[0].ms)} of play this season`, kind: 'long-haul' });
  const tier = MARATHON_TIERS.filter((n) => mine.length >= n).length;
  if (tier) add({ id: `marathon-${tier}`, name: `Marathon ${MARATHON_TIERS[tier - 1]}`, detail: `${mine.length} games this season`, kind: 'long-haul', tier });

  return out;
}

/** Badges that could still change hands before the season ends (the bonus stars are "as it stands"). */
export const isProvisional = (b: Badge) => b.kind === 'bonus';


// ---- Badge progress (Matt, Nov 4: "3 games to Grinder ★★") ----
// Only badges with a count to climb, and only once a team has started on them, so the list stays
// short. Bonus stars aren't here: they're races, shown on Standings.

export interface BadgeProgress {
  id: string;
  name: string;
  /** What's left, e.g. "3 more games on Godzilla". */
  detail: string;
  kind: BadgeKind;
  have: number;
  need: number;
}

const more = (n: number, one: string, many: string) => `${n} more ${n === 1 ? one : many}`;

export function teamBadgeProgress(s: SampleState, teamId: string): BadgeProgress[] {
  const out: BadgeProgress[] = [];
  const mine = active(s).filter((x) => x.teamId === teamId);
  const finals = finalWeeks(s);

  // Marathon: the next tier of games this season.
  const next = MARATHON_TIERS.find((n) => mine.length < n);
  if (next && mine.length > 0) out.push({ id: `marathon-${MARATHON_TIERS.indexOf(next) + 1}`, name: `Marathon ${next}`, detail: more(next - mine.length, 'game', 'games') + ' this season', kind: 'long-haul', have: mine.length, need: next });

  // Grinder: the next star on each machine played, closest first (three at most).
  const grind: BadgeProgress[] = [];
  const owned: BadgeProgress[] = [];
  for (const m of s.machines) {
    const n = mine.filter((x) => x.machineId === m.machineId).length;
    const t = GRINDER_TIERS.find((x) => n < x);
    if (t && n > 0) {
      const tier = GRINDER_TIERS.indexOf(t) + 1;
      grind.push({ id: `grinder-${m.machineId}-${tier}`, name: `Grinder ${stars(tier)} ${m.name}`, detail: more(t - n, 'game', 'games') + ` on ${m.name}`, kind: 'machine', have: n, need: t });
    }
    const top = finals.filter((w) => machineBoard(s, w.week, m.machineId)[0]?.team.teamId === teamId).length;
    if (top > 0 && top < 3) owned.push({ id: `owned-it-${m.machineId}`, name: `Owned It: ${m.name}`, detail: `Best on ${m.name} on ${more(3 - top, 'night', 'nights')}`, kind: 'machine', have: top, need: 3 });
  }
  const closest = (a: BadgeProgress, b: BadgeProgress) => (a.need - a.have) - (b.need - b.have) || b.have - a.have;
  out.push(...grind.sort(closest).slice(0, 3), ...owned.sort(closest).slice(0, 1));

  // Nights: Hat Trick, and Hot Streak from the streak going now.
  const nights = finals.map((w) => tonightRows(s, w.week));
  const wins = nights.filter((rows) => rows[0]?.team.teamId === teamId && rows[0].points > 0).length;
  const tops = nights.map((rows) => rows.find((x) => x.team.teamId === teamId));
  if (wins > 0 && wins < 3) out.push({ id: 'hat-trick', name: 'Hat Trick', detail: `Win ${more(3 - wins, 'night', 'nights')}`, kind: 'night', have: wins, need: 3 });
  let streak = 0;
  for (const r of tops) streak = r && r.points > 0 && r.rank <= 3 ? streak + 1 : 0;
  const everStreak = teamBadges(s, teamId).some((b) => b.id === 'hot-streak');
  if (!everStreak && streak > 0) out.push({ id: 'hot-streak', name: 'Hot Streak', detail: `Top 3 ${more(3 - streak, 'night', 'nights')} in a row`, kind: 'night', have: streak, need: 3 });

  // Challenges: Unbeaten, and a rivalry one challenge away.
  const settled = s.challenges.filter((c) => c.status === 'settled' && c.winnerTeamId);
  const won = settled.filter((c) => c.winnerTeamId === teamId).length;
  const lost = settled.filter((c) => (c.fromTeamId === teamId || c.toTeamId === teamId) && c.winnerTeamId !== teamId).length;
  if (won > 0 && won < 3 && lost === 0) out.push({ id: 'unbeaten', name: 'Unbeaten', detail: `Win ${more(3 - won, 'challenge', 'challenges')} without a loss`, kind: 'challenge', have: won, need: 3 });
  const h2h = headToHead(s, teamId);
  const almost = h2h.find((r) => !r.rival && r.played === 1);
  if (almost && !h2h.some((r) => r.rival)) {
    const name = s.teams.find((t) => t.teamId === almost.opponentId)?.teamName ?? 'that team';
    out.push({ id: 'rivals', name: 'Rivals', detail: `One more challenge with ${name}`, kind: 'challenge', have: 1, need: 2 });
  }
  return out;
}
