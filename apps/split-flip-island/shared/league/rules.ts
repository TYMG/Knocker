// The league's rule book: every change anyone can make to a league, as one function per action.
// The same code runs in two places (decided Oct 27, "one rule book"):
//   - the web app's sample league (web/src/sample/slice.ts), on a made-up league in the browser
//   - the league server, which applies each action to the real league and saves it in order
// So the rules can never disagree. Each action changes the league in place (via Immer) and
// writes to the league log; an action that breaks a rule simply changes nothing.
//
// Who is acting comes from the league itself: myTeamId (the team), adminName, role and now.
// The server sets those for each request before applying an action.

import { downtime, dueToPull, isDown, playableNow, inTheRunning, NO_SHOW_LIMIT, noShowCount, teamsIn, alreadyChallenged, canPlayTonight, challengeView, currentWeek, finalsPool, subProblem, subsUsed, finalsStep, finalsUsed, machine, season, seasonHigh, team, tonightRows, weekOf, type Bracket, type SeasonOption, scoringOf, cleanHandle, cleanHashtag, socialOf, cleanGuideUrl, cleanInstagramUrl } from './league.js';
import { teamPhoto } from './art.js';
import { addMinutes as plusMinutes, at, clockLabel, easternDate, longDate, ordinal } from './time.js';
import { slowGame } from './stats.js';
import type { SampleState, SFinal, SLine, SScore, SWaitlistEntry, MachineProblem, SPlayer } from './types.js';
import { MACHINE_PROBLEMS } from './types.js';
import { fits, readTraits, readWants } from './match.js';

/** An action's payload (the same shape Redux uses). */
export interface PayloadAction<P = void> { type?: string; payload: P }
/** Takes a plain snapshot of a draft (Immer's current), passed in so this file needs no packages. */
export type Current = <T>(value: T) => T;

export const nextId = (s: SampleState, prefix: string) => `${prefix}${++s.seq}`;

/** Adds or updates a player's public profile: never more than a name, pronouns and the private switch. */
export function upsertPlayer(s: SampleState, p: SPlayer) {
  const clean: SPlayer = { playerId: String(p.playerId), name: String(p.name ?? '').slice(0, 40), ...(p.pronouns ? { pronouns: String(p.pronouns).slice(0, 30) } : {}), ...(p.private ? { private: true } : {}) };
  const list = s.players ?? [];
  const i = list.findIndex((x) => x.playerId === clean.playerId);
  s.players = i < 0 ? [...list, clean] : list.map((x, k) => (k === i ? clean : x));
}

export function addLog(s: SampleState, kind: 'score' | 'admin' | 'league' | 'line', action: string, reason?: string) {
  s.log.unshift({ id: nextId(s, 'l'), at: s.now, kind, action, reason: reason?.trim() || undefined });
}

export const slug = (name: string, taken: string[]) => {
  const base = name.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'team';
  let idValue = base;
  for (let n = 2; taken.includes(idValue); n++) idValue = `${base}-${n}`;
  return idValue;
};

/** A team at the front of a line has this long to start its game. */
export const TURN_MS = 5 * 60 * 1000;
/** The longest message to everyone, and the longest machine or location name. */
export const MESSAGE_MAX = 280;
export const NAME_MAX = 40;
/** The longest reason an admin gives for a change. */
export const REASON_MAX = 200;

/**
 * Starts the clock for whoever is now at the front of each line. Lines from the seed have no
 * record yet: their front team is taken to be playing already, so nobody is forfeited on load.
 */
export function refreshTurns(s: SampleState) {
  for (const line of s.lines) {
    const head = line.teamIds[0];
    // '' means "nobody up", which is different from a seed line that has no record at all.
    if (!head) { line.upTeamId = ''; line.upAt = undefined; line.started = undefined; line.startedAt = undefined; continue; }
    if (line.upTeamId === head) continue;
    if (line.upTeamId === undefined) {
      line.upTeamId = head; line.started = true; continue;
    }
    line.upTeamId = head; line.upAt = Date.now(); line.started = false; line.startedAt = undefined; line.turnId = nextId(s, 't');
  }
}

/**
 * The line a team can post a score from (Matt, Nov 5): it is at the front and tapped "We started".
 * Every team and sub: sign up for the machine's line (even an empty one), play, then post.
 */
export function scoreTurn(s: SampleState, teamId: string): SLine | undefined {
  return s.lines.find((l) => l.teamIds[0] === teamId && l.started);
}

export function lineEvent(s: SampleState, kind: 'started' | 'forfeit', teamId: string, machineId: string) {
  s.lineEvents = [{ id: nextId(s, 'e'), kind, teamId, machineId, real: Date.now() }, ...(s.lineEvents ?? [])].slice(0, 20);
}

// ---- Finals, run by an admin ----

/** Keeps the public "Game N is on" panel in step with the play order and the scores in. */
export function syncLive(f: SFinal) {
  const i = f.games.length - 1;
  const g = f.games[i];
  if (!g || g.places || !g.order || !g.machineId) { f.live = undefined; return; }
  const scores = g.scores ?? {};
  const waiting = g.order.filter((id) => scores[id] === undefined);
  f.live = { game: i, scores: { ...scores }, playing: waiting[0], next: waiting[1] };
}

/** Places for one game: the higher score is better; equal scores share the better place. */
export function placesFor(order: string[], scores: Record<string, number>): Record<string, number> {
  const places: Record<string, number> = {};
  for (const id of order) places[id] = 1 + order.filter((o) => scores[o]! > scores[id]!).length;
  return places;
}

export function leaveLines(s: SampleState, teamId: string, onlyMachineId?: string) {
  for (const line of s.lines) {
    if (onlyMachineId && line.machineId !== onlyMachineId) continue;
    line.teamIds = line.teamIds.filter((id) => id !== teamId);
    line.notify = line.notify.filter((id) => id !== teamId);
    delete line.joinedAt[teamId];
  }
  refreshTurns(s);
}

export function lineOf(s: SampleState, machineId: string) {
  let line = s.lines.find((l) => l.machineId === machineId);
  if (!line) s.lines.push((line = { machineId, teamIds: [], joinedAt: {}, notify: [], upTeamId: '' }));
  return line;
}

/** A team that joins now plays from this week: the current week if it has not opened yet, otherwise the next. */
export const startWeek = (s: SampleState) => {
  const w = currentWeek(s);
  return w.state === 'upcoming' ? w.week : w.week + 1;
};

export const names = (s: SampleState, x: { teamId: string; machineId: string }) => ({ who: team(s, x.teamId).teamName, what: machine(s, x.machineId).name });
export const fmt = (n: number) => n.toLocaleString('en-US');

/**
 * The rules, ready for Redux Toolkit's createSlice or for Immer's produce.
 * fallbackTeamId: who "you" become when your own sign-up is removed (the sample's own team).
 */
/** Two waiting solo players (the first is you unless named) who fit each other. */
function soloPair(s: SampleState, fromId: string | undefined, toId: string): [SWaitlistEntry, SWaitlistEntry] | null {
  const from = s.waitlist.find((w) => w.id === (fromId ?? s.mySoloId));
  const to = s.waitlist.find((w) => w.id === toId);
  if (!from || !to || from === to || !from.traits || !to.traits || !fits(from, to)) return null;
  return [from, to];
}
const isMatch = (a: SWaitlistEntry, b: SWaitlistEntry) => !!a.likes?.includes(b.id) && !!b.likes?.includes(a.id);

/** Both said yes: the asker and the one who accepted become a team, which then sets itself up. */
function pairUpSolos(s: SampleState, asker: SWaitlistEntry, other: SWaitlistEntry) {
  const made = soloTeam(s, [asker, other], { needsSetup: true });
  if (!made) return;
  addLog(s, 'league', `Two solo players paired up: ${made.teamName}`);
  if (s.mySoloId === asker.id || s.mySoloId === other.id) { s.mySoloId = undefined; s.myTeamId = made.teamId; s.role = 'team'; }
}

/** Takes solo players off the waitlist, and out of everyone's picks. */
function dropSolos(s: SampleState, ids: string[]) {
  s.waitlist = s.waitlist.filter((w) => !ids.includes(w.id));
  // Asks to sub that are still open go too (a yes already given stands for tonight).
  if (s.subAsks) s.subAsks = s.subAsks.filter((x) => !ids.includes(x.soloId) || x.answer === 'yes');
  for (const w of s.waitlist) {
    if (w.likes?.some((x) => ids.includes(x))) w.likes = w.likes.filter((x) => !ids.includes(x));
    if (w.passes?.some((x) => ids.includes(x))) w.passes = w.passes.filter((x) => !ids.includes(x));
    if (w.asked && ids.includes(w.asked)) w.asked = undefined;
  }
}

/**
 * Two solo players become an approved team, "Rosa & Theo" (a number added if that name is taken).
 * The server adds their phones and PIN in the same write.
 */
export function soloTeam(s: SampleState, [one, two]: [SWaitlistEntry, SWaitlistEntry], o: { sample?: boolean; texts?: [boolean, boolean]; needsSetup?: boolean }) {
  const base = `${one.name} & ${two.name}`;
  const taken = (n: string) => s.teams.some((t) => t.teamName.toLowerCase() === n.toLowerCase());
  let teamName = base;
  for (let n = 2; taken(teamName); n++) { if (n > 9) return null; teamName = `${base} ${n}`; }
  const teamId = slug(teamName, s.teams.map((t) => t.teamId));
  s.teams.push({
    teamId, teamName, players: [one.name, two.name],
    pronouns: [one.pronouns ?? '', two.pronouns ?? ''],
    phone1: o.sample ? '(202) 555-0150' : '', phone2: o.sample ? '(202) 555-0151' : '', ...(o.texts ? { texts: o.texts } : {}),
    photo: teamPhoto(teamName), status: 'approved', createdAt: s.now, firstWeek: startWeek(s),
    ...(o.needsSetup ? { needsSetup: true } : {}),
    // Solos who joined with a player account (Nov 4) bring it to the team, so it counts on their careers.
    ...(one.playerId || two.playerId ? { playerIds: [one.playerId ?? null, two.playerId ?? null] as [string | null, string | null] } : {})
  });
  for (const w of [one, two]) if (w.playerId && !(s.players ?? []).some((x) => x.playerId === w.playerId)) upsertPlayer(s, { playerId: w.playerId, name: w.name, ...(w.pronouns ? { pronouns: w.pronouns } : {}) });
  dropSolos(s, [one.id, two.id]);
  return { teamId, teamName };
}

export function makeLeagueRules(current: Current, fallbackTeamId = '') {
  return {
      /** A new team waits for an admin, and is deleted if nobody approves it in 24 hours. */
      signUp(s: SampleState, a: PayloadAction<{ teamName: string; players: [{ name: string; pronouns: string }, { name: string; pronouns: string }]; phone1: string; phone2: string; texts: [boolean, boolean]; photo?: string; pendingHours?: number; playerIds?: [string | null, string | null]; profiles?: SPlayer[] }>) {
        if (s.paused) return;
        const teamName = a.payload.teamName.trim().replace(/\s+/g, ' ');
        const teamId = slug(teamName, s.teams.map((t) => t.teamId));
        s.teams.push({
          teamId, teamName, players: [a.payload.players[0].name, a.payload.players[1].name], pronouns: [a.payload.players[0].pronouns, a.payload.players[1].pronouns], phone1: a.payload.phone1, phone2: a.payload.phone2, photo: a.payload.photo ?? teamPhoto(teamName), texts: a.payload.texts,
          status: 'pending', createdAt: s.now, expiresAt: plusMinutes(s.now, (a.payload.pendingHours ?? 24) * 60), firstWeek: startWeek(s),
          ...(a.payload.playerIds?.some(Boolean) ? { playerIds: a.payload.playerIds } : {})
        });
        // Player accounts on the team: their public profiles (name, pronouns, private) join the league's.
        for (const p of a.payload.profiles ?? []) upsertPlayer(s, p);
        s.myTeamId = teamId;
        s.role = 'team';
        addLog(s, 'league', 'A new team signed up and is waiting for approval');
      },
      /** Server only: a player's public profile changed (name, pronouns, private). */
      playerProfile(s: SampleState, a: PayloadAction<SPlayer>) {
        if (!(s.players ?? []).some((p) => p.playerId === a.payload.playerId)) return;
        upsertPlayer(s, a.payload);
      },
      /** Server only: a player deleted their account. Their seats become "team only". */
      forgetPlayer(s: SampleState, a: PayloadAction<string>) {
        s.players = (s.players ?? []).filter((p) => p.playerId !== a.payload);
        for (const t of s.teams) if (t.playerIds?.includes(a.payload)) t.playerIds = t.playerIds.map((id) => (id === a.payload ? null : id)) as [string | null, string | null];
      },
      /** Server only: an admin reset a player's password at the bar (the log says so, never the password). */
      playerPasswordReset(s: SampleState, a: PayloadAction<{ name: string }>) {
        addLog(s, 'admin', `Admin reset ${String(a.payload?.name ?? 'a player').slice(0, 40)}'s password`);
      },
      /** Server only: an admin removed a player's account. Their seats become "team only". */
      playerRemoved(s: SampleState, a: PayloadAction<{ playerId: string; name: string; reason?: string }>) {
        s.players = (s.players ?? []).filter((p) => p.playerId !== a.payload.playerId);
        for (const t of s.teams) if (t.playerIds?.includes(a.payload.playerId)) t.playerIds = t.playerIds.map((id) => (id === a.payload.playerId ? null : id)) as [string | null, string | null];
        addLog(s, 'admin', `Admin removed ${String(a.payload.name).slice(0, 40)}'s player account`, a.payload.reason);
      },
      /**
       * Admin: a team-only seat becomes a player's account (they made one later), so this season
       * counts on their career. The seat takes the account's name and pronouns.
       */
      linkSeat(s: SampleState, a: PayloadAction<{ teamId: string; seat: 0 | 1; profile: SPlayer }>) {
        const t = s.teams.find((x) => x.teamId === a.payload?.teamId);
        const seat = a.payload?.seat;
        if (!t || (seat !== 0 && seat !== 1) || !a.payload.profile?.playerId) return;
        if (t.playerIds?.[seat]) return; // already an account there
        if (s.teams.some((x) => x.status !== 'withdrawn' && x.playerIds?.includes(a.payload.profile.playerId))) throw new RangeError('That player is already on a team this season.');
        const ids: [string | null, string | null] = t.playerIds ? [...t.playerIds] : [null, null];
        ids[seat] = a.payload.profile.playerId;
        t.playerIds = ids;
        const was = t.players[seat];
        t.players[seat] = a.payload.profile.name.slice(0, 20);
        t.pronouns = (t.pronouns ? [...t.pronouns] : ['', '']) as [string, string];
        t.pronouns[seat] = a.payload.profile.pronouns ?? '';
        upsertPlayer(s, a.payload.profile);
        addLog(s, 'admin', `Admin linked ${t.teamName}'s ${was || `player ${seat + 1}`} to ${a.payload.profile.name}'s player account`);
      },
      /** A solo player waits to be paired. Their phone stays private (on the server, in its own record). */
      joinWaitlist(s: SampleState, a: PayloadAction<string | { name: string; pronouns?: string; traits?: unknown; wants?: unknown; playerId?: string }>) {
        if (s.paused) return;
        const p = typeof a.payload === 'string' ? { name: a.payload } : a.payload;
        const traits = 'traits' in p ? readTraits(p.traits) : null;
        const wants = 'wants' in p ? readWants(p.wants) : null;
        const id = nextId(s, 'w');
        s.waitlist.push({
          id, name: p.name.trim() || 'Solo player', ...(p.pronouns ? { pronouns: p.pronouns } : {}), at: s.now,
          ...('playerId' in p && typeof p.playerId === 'string' && p.playerId ? { playerId: p.playerId } : {}),
          ...(traits ? { traits, wants: wants ?? 'anyone', likes: [], passes: [] } : {})
        });
        // The one who joined is now that solo player (the server sets this per request instead).
        if (traits) s.mySoloId = id;
      },
      /** Swipe right (like) or left (pass) on another solo player who fits. Right on both sides is a match. */
      swipe(s: SampleState, a: PayloadAction<{ toId: string; like: boolean; fromId?: string }>) {
        const pair = soloPair(s, a.payload.fromId, a.payload.toId);
        if (!pair) return;
        const [from, to] = pair;
        const likes = from.likes ?? [], passes = from.passes ?? [];
        if (a.payload.like ? likes.includes(to.id) : passes.includes(to.id)) return;
        from.likes = a.payload.like ? [...likes, to.id] : likes.filter((x) => x !== to.id);
        from.passes = a.payload.like ? passes.filter((x) => x !== to.id) : [...passes, to.id];
        // Un-liking a match ends any pairing request between them.
        if (!a.payload.like) { if (from.asked === to.id) from.asked = undefined; if (to.asked === from.id) to.asked = undefined; }
      },
      /** Ask a match to pair up. If they've already asked you, you've both said yes: you're a team. */
      askToPair(s: SampleState, a: PayloadAction<{ toId: string; fromId?: string }>) {
        const pair = soloPair(s, a.payload.fromId, a.payload.toId);
        if (!pair || !isMatch(pair[0], pair[1]) || pair[0].asked === pair[1].id) return;
        const [from, to] = pair;
        from.asked = to.id;
        if (to.asked === from.id) pairUpSolos(s, to, from);
      },
      /** Take back a pairing request that hasn't been answered. */
      cancelAsk(s: SampleState, a: PayloadAction<{ fromId?: string } | undefined>) {
        const from = s.waitlist.find((w) => w.id === (a.payload?.fromId ?? s.mySoloId));
        if (!from?.asked) return;
        from.asked = undefined;
      },
      /** Answer a match who asked to pair up: yes makes the team (both have agreed), no clears the request. */
      // ---- The sub list: solo players who'd sub for a team tonight (Matt, Nov 2) ----

      /** A solo player joins or leaves the sub list. */
      setSubbing(s: SampleState, a: PayloadAction<{ on: boolean; meId?: string }>) {
        const me = s.waitlist.find((w) => w.id === (a.payload.meId ?? s.mySoloId));
        if (!me || !!me.subbing === !!a.payload.on) return;
        me.subbing = !!a.payload.on;
        // Off the list: any open asks to them go away.
        if (!me.subbing) s.subAsks = (s.subAsks ?? []).filter((x) => x.soloId !== me.id || x.answer);
      },
      /** A team asks a player on the sub list to play in for one partner tonight. */
      askSub(s: SampleState, a: PayloadAction<{ soloId: string; outPlayer: 0 | 1; teamId?: string }>) {
        const teamId = a.payload.teamId ?? s.myTeamId;
        const t = s.teams.find((x) => x.teamId === teamId && x.status === 'approved');
        const solo = s.waitlist.find((w) => w.id === a.payload.soloId && w.subbing);
        const { outPlayer } = a.payload;
        if (!t || !solo || (outPlayer !== 0 && outPlayer !== 1) || s.checkIns[teamId]) return;
        const snap = current(s);
        if (subsUsed(snap, teamId)[outPlayer]) return;
        const week = currentWeek(snap).week;
        // Already subbing for someone tonight.
        if ((s.subAsks ?? []).some((x) => x.soloId === solo.id && x.week === week && x.answer === 'yes')) return;
        // One ask per partner: a new one replaces the last. Old weeks' asks are cleared out.
        s.subAsks = (s.subAsks ?? []).filter((x) => x.week === week && !(x.teamId === teamId && x.outPlayer === outPlayer));
        s.subAsks.push({ id: nextId(s, 'k'), teamId, soloId: solo.id, outPlayer, week, at: s.now });
      },
      /** A team takes back its ask for one partner (found another sub, or the partner made it). */
      cancelSubAsk(s: SampleState, a: PayloadAction<{ outPlayer: 0 | 1; teamId?: string }>) {
        const teamId = a.payload.teamId ?? s.myTeamId;
        s.subAsks = (s.subAsks ?? []).filter((x) => !(x.teamId === teamId && x.outPlayer === a.payload.outPlayer));
      },
      /** The solo player answers. Yes fills in their name as the team's sub; one team a night. */
      answerSubAsk(s: SampleState, a: PayloadAction<{ askId: string; yes: boolean; meId?: string }>) {
        const meId = a.payload.meId ?? s.mySoloId;
        const ask = (s.subAsks ?? []).find((x) => x.id === a.payload.askId && x.soloId === meId);
        if (!ask || ask.answer) return;
        if (a.payload.yes && (s.subAsks ?? []).some((x) => x.soloId === meId && x.week === ask.week && x.answer === 'yes')) return;
        ask.answer = a.payload.yes ? 'yes' : 'no';
      },
      answerPair(s: SampleState, a: PayloadAction<{ fromId: string; accept: boolean; meId?: string }>) {
        const pair = soloPair(s, a.payload.meId, a.payload.fromId);
        if (!pair) return;
        const [me, asker] = pair;
        if (asker.asked !== me.id || !isMatch(me, asker)) return;
        if (a.payload.accept) pairUpSolos(s, asker, me);
        else asker.asked = undefined;
      },
      /** A solo player leaves the waitlist (their own, or any one for an admin). */
      leaveWaitlist(s: SampleState, a: PayloadAction<string | undefined>) {
        const id = a.payload ?? s.mySoloId;
        const w = s.waitlist.find((x) => x.id === id);
        if (!w) return;
        dropSolos(s, [w.id]);
        if (s.mySoloId === w.id) s.mySoloId = undefined;
        addLog(s, s.role === 'admin' ? 'admin' : 'league', s.role === 'admin' ? `Admin took ${w.name} off the waitlist` : 'A solo player left the waitlist');
      },
      /** A team paired from the waitlist finishes setting up: its own name (if changed) and photo. */
      finishTeamSetup(s: SampleState, a: PayloadAction<{ teamId?: string; teamName?: string; photo?: string }>) {
        const t = s.teams.find((x) => x.teamId === (a.payload.teamId ?? s.myTeamId));
        if (!t?.needsSetup) return;
        const name = a.payload.teamName?.trim().replace(/\s+/g, ' ');
        if (name && name.toLowerCase() !== t.teamName.toLowerCase()) {
          if (name.length < 2 || name.length > 30 || s.teams.some((x) => x !== t && x.teamName.toLowerCase() === name.toLowerCase())) return;
          addLog(s, 'league', `${t.teamName} is now ${name}`);
          t.teamName = name;
          if (!a.payload.photo && t.photo.startsWith('data:')) t.photo = teamPhoto(name);
        }
        if (a.payload.photo) t.photo = a.payload.photo;
        t.needsSetup = undefined;
      },

      // ---- Lines ----

      /** One line at a time: joining one leaves any other. */
      joinLine(s: SampleState, a: PayloadAction<{ machineId: string; notify: boolean; teamId?: string }>) {
        const teamId = a.payload.teamId ?? s.myTeamId;
        // Check in first: no lines for a team that has not said it is here.
        if (!canPlayTonight(current(s), teamId)) return;
        if (!playableNow(currentWeek(s), a.payload.machineId)) return; // down or pulled: no line
        leaveLines(s, teamId);
        const line = lineOf(s, a.payload.machineId);
        line.teamIds.push(teamId);
        line.joinedAt[teamId] = s.now;
        if (a.payload.notify) line.notify.push(teamId);
        refreshTurns(s);
        const { who, what } = names(s, { teamId, machineId: a.payload.machineId });
        addLog(s, 'line', `${who} got in line for ${what}`);
      },
      leaveLine(s: SampleState, a: PayloadAction<string | undefined>) {
        const teamId = a.payload ?? s.myTeamId;
        const from = s.lines.find((l) => l.teamIds.includes(teamId));
        leaveLines(s, teamId);
        if (from) { const { who, what } = names(s, { teamId, machineId: from.machineId }); addLog(s, 'line', `${who} left the ${what} line`); }
      },
      /** Admin: the team was not at the machine when its turn came. */
      lineToBack(s: SampleState, a: PayloadAction<{ machineId: string; teamId: string }>) {
        const line = lineOf(s, a.payload.machineId);
        if (!line.teamIds.includes(a.payload.teamId)) return;
        line.teamIds = [...line.teamIds.filter((id) => id !== a.payload.teamId), a.payload.teamId];
        refreshTurns(s);
      },
      /** The team at the front tapped "We started": the honor system. */
      startTurn(s: SampleState, a: PayloadAction<string | undefined>) {
        const teamId = a.payload ?? s.myTeamId;
        const line = s.lines.find((l) => l.teamIds[0] === teamId);
        if (!line || line.started) return;
        line.started = true;
        line.startedAt = Date.now();
        lineEvent(s, 'started', teamId, line.machineId);
        const { who, what } = names(s, { teamId, machineId: line.machineId });
        addLog(s, 'line', `${who} started a game on ${what}`);
      },
      /** Out of time (the clock), or an admin's call. The team comes off the line; the next team is up. */
      forfeitTurn(s: SampleState, a: PayloadAction<{ machineId: string; teamId: string; by: 'clock' | 'admin' }>) {
        const { machineId, teamId, by } = a.payload;
        const line = lineOf(s, machineId);
        if (line.teamIds[0] !== teamId) return;
        // The clock stops while the league is paused.
        if (by === 'clock' && (s.paused || line.started || !line.upAt || Date.now() - line.upAt < TURN_MS)) return;
        const week = currentWeek(s).week;
        s.forfeits = [...(s.forfeits ?? []), { id: nextId(s, 'x'), teamId, machineId, week, at: s.now, by }];
        lineEvent(s, 'forfeit', teamId, machineId);
        const who = s.teams.find((t) => t.teamId === teamId)?.teamName ?? 'A team';
        const what = s.machines.find((m) => m.machineId === machineId)?.name ?? 'a machine';
        addLog(s, by === 'clock' ? 'line' : 'admin', `${who} forfeited their turn on ${what}`, by === 'clock' ? 'Did not start within 5 minutes' : 'Admin call: not at the machine');
        leaveLines(s, teamId, machineId);
      },
      /** Admin: forgive a forfeit, once per team per night. It stops counting; the team stays off the line. */
      forgiveForfeit(s: SampleState, a: PayloadAction<string>) {
        const f = s.forfeits?.find((x) => x.id === a.payload);
        if (!f || f.forgiven) return;
        if ((s.forfeits ?? []).some((x) => x.teamId === f.teamId && x.forgiven && x.week === f.week)) return;
        f.forgiven = true;
        const who = s.teams.find((t) => t.teamId === f.teamId)?.teamName ?? 'A team';
        const what = s.machines.find((m) => m.machineId === f.machineId)?.name ?? 'a machine';
        addLog(s, 'admin', `Admin forgave ${who}'s forfeit on ${what} (one forgiveness per night)`);
      },
      forgivenSeen(s: SampleState, a: PayloadAction<string>) {
        const f = s.forfeits?.find((x) => x.id === a.payload);
        if (f) f.forgivenSeen = true;
      },
      forfeitSeen(s: SampleState, a: PayloadAction<string>) {
        const f = s.forfeits?.find((x) => x.id === a.payload);
        if (f) f.seen = true;
      },
      lineRemove(s: SampleState, a: PayloadAction<{ machineId: string; teamId: string }>) {
        leaveLines(s, a.payload.teamId, a.payload.machineId);
      },

      // ---- Finals ----

      /** Lock in the four teams for a final, seeded from the season standings. */
      finalsLock(s: SampleState, a: PayloadAction<{ bracket: Bracket; option: SeasonOption }>) {
        if (!(a.payload.bracket in s.finals) || (a.payload.option !== 'option1' && a.payload.option !== 'option2')) return;
        const rows = season(current(s))[a.payload.option].filter((r) => inTheRunning(r.team));
        const [from, to] = a.payload.bracket === 'championship' ? [0, 4] : [4, 8];
        const teamIds = rows.slice(from, to).map((r) => r.team.teamId);
        if (teamIds.length < 4) return;
        const f = s.finals[a.payload.bracket];
        f.teamIds = teamIds; f.games = []; f.live = undefined; f.locked = true; f.winnerId = undefined; f.playoff = undefined;
        addLog(s, 'admin', `Admin locked in the ${f.title.toLowerCase()}: ${teamIds.map((id) => team(current(s), id).teamName).join(', ')}`);
      },
      /** The team whose turn it is picks the machine, or (games 2 and 3) a spot in the play order. */
      finalsChoose(s: SampleState, a: PayloadAction<{ bracket: Bracket; machineId?: string; spot?: number }>) {
        const f = s.finals[a.payload.bracket];
        if (!f.locked) return;
        const step = finalsStep(current(f) as SFinal);
        if (step.kind !== 'choose') return;
        const { machineId, spot } = a.payload;
        if (machineId) {
          if (finalsUsed(f).includes(machineId) || !finalsPool(current(s)).some((m) => m.machineId === machineId)) return;
        } else if (!spot || !step.canSpot || !step.spotsLeft.includes(spot)) return;
        if (step.mustMachine && !machineId) return;
        if (machineId && f.games[step.game]?.machineId) return;
        if (step.game === f.games.length) f.games.push({ machineId: '', places: null, picks: [] });
        const g = f.games[step.game]!;
        const picks = (g.picks ??= []);
        if (machineId) { g.machineId = machineId; picks.push({ teamId: step.teamId, pick: 'machine' }); }
        else picks.push({ teamId: step.teamId, pick: spot! });
        const name = team(current(s), step.teamId).teamName;
        if (step.game === 0) {
          // Game 1: the 1st seed picks the machine and everyone plays in seed order.
          g.order = [...f.teamIds];
        } else if (picks.length === f.teamIds.length) {
          // Everyone has chosen: the machine picker takes the spot nobody picked.
          const order: string[] = [];
          for (const n of [1, 2, 3, 4]) order.push(picks.find((p) => p.pick === n)?.teamId ?? picks.find((p) => p.pick === 'machine')!.teamId);
          g.order = order;
        }
        if (machineId) addLog(s, 'league', `${f.title}, game ${step.game + 1}: ${name} picked ${machine(current(s), machineId).name}`);
        syncLive(f);
      },
      /** The admin enters (or corrects) a team's score for the game being played. */
      finalsScore(s: SampleState, a: PayloadAction<{ bracket: Bracket; teamId: string; score: number; photo: string; thumb?: string }>) {
        const f = s.finals[a.payload.bracket];
        const g = f.games[f.games.length - 1];
        if (!f.locked || !g || g.places || !g.order) return;
        // Only a team playing this game, and a real score.
        if (!g.order.includes(a.payload.teamId) || !Number.isSafeInteger(a.payload.score) || a.payload.score < 0) return;
        // Every finals score comes with a photo of the display (Matt, Nov 2).
        if (typeof a.payload.photo !== 'string' || !a.payload.photo) throw new TypeError('A finals score needs a photo.');
        g.scores = { ...(g.scores ?? {}), [a.payload.teamId]: a.payload.score };
        g.photos = { ...(g.photos ?? {}), [a.payload.teamId]: { photo: a.payload.photo, ...(a.payload.thumb ? { thumb: a.payload.thumb } : {}) } };
        const snap = current(s);
        if (g.order.every((id) => g.scores![id] !== undefined)) {
          g.places = placesFor(g.order, g.scores);
          const first = g.order.find((id) => g.places![id] === 1)!;
          addLog(s, 'league', `${f.title}, game ${f.games.length}: ${team(snap, first).teamName} won ${machine(snap, g.machineId).name}`);
          const step = finalsStep(current(f) as SFinal);
          if (f.games.length === 3 && step.kind === 'done') {
            const totals = f.teamIds.map((id) => ({ id, t: f.games.reduce((sum, gm) => sum + (gm.places ? 5 - (gm.places[id] ?? 5) : 0), 0) }));
            f.winnerId = totals.sort((x, y) => y.t - x.t)[0]!.id;
            addLog(s, 'league', `${team(snap, f.winnerId).teamName} won the ${f.title.toLowerCase()}`);
          }
        }
        syncLive(f);
      },
      /**
       * A tie at the top after game 3: each tied team plays one ball, and its score goes in with
       * a photo. The highest takes the final; level again, they play another ball.
       */
      finalsPlayoffScore(s: SampleState, a: PayloadAction<{ bracket: Bracket; teamId: string; score: number; photo: string; thumb?: string }>) {
        const f = s.finals[a.payload.bracket];
        if (!f) return;
        const step = finalsStep(current(f) as SFinal);
        if (step.kind !== 'playoff' || !step.tied.includes(a.payload.teamId)) return;
        if (!Number.isSafeInteger(a.payload.score) || a.payload.score < 0) return;
        if (typeof a.payload.photo !== 'string' || !a.payload.photo) throw new TypeError('A playoff score needs a photo.');
        const p = (f.playoff ??= { round: 1, scores: {}, photos: {} });
        p.scores[a.payload.teamId] = a.payload.score;
        p.photos[a.payload.teamId] = { photo: a.payload.photo, ...(a.payload.thumb ? { thumb: a.payload.thumb } : {}) };
        if (!step.tied.every((id) => p.scores[id] !== undefined)) return;
        const top = Math.max(...step.tied.map((id) => p.scores[id]!));
        const best = step.tied.filter((id) => p.scores[id] === top);
        const snap = current(s);
        if (best.length === 1) {
          f.winnerId = best[0]!;
          addLog(s, 'league', `${team(snap, f.winnerId).teamName} won the one-ball playoff and the ${f.title.toLowerCase()}`);
        } else {
          addLog(s, 'league', `${f.title}: the one-ball playoff was level again, so they play another ball`);
          f.playoff = { round: p.round + 1, scores: {}, photos: {} };
        }
      },
      /** A tie at the top after game 3, settled by a one-ball playoff (kept for old records; the app enters playoff scores now). */
      finalsPlayoff(s: SampleState, a: PayloadAction<{ bracket: Bracket; winnerId: string }>) {
        const f = s.finals[a.payload.bracket];
        const step = finalsStep(current(f) as SFinal);
        if (step.kind !== 'playoff' || !step.tied.includes(a.payload.winnerId)) return;
        f.winnerId = a.payload.winnerId;
        addLog(s, 'league', `${team(current(s), f.winnerId).teamName} won the one-ball playoff and the ${f.title.toLowerCase()}`);
      },
      /** Start a final over: back to locking in the teams. */
      finalsReset(s: SampleState, a: PayloadAction<Bracket>) {
        const f = s.finals[a.payload];
        f.games = []; f.live = undefined; f.locked = false; f.winnerId = undefined; f.playoff = undefined;
        addLog(s, 'admin', `Admin started the ${f.title.toLowerCase()} over`);
      },

      // ---- Scores ----

      /** A team posts a score. It counts right away and waits for an admin to check it. */
      submitScore(s: SampleState, a: PayloadAction<{ machineId: string; score: number; photoSource: 'camera' | 'library'; photo?: string; thumb?: string }>) {
        const week = currentWeek(s);
        const teamId = s.myTeamId;
        if (!canPlayTonight(current(s), teamId)) return;
        const { machineId, score, photoSource, photo, thumb } = a.payload;
        // Scores only through a line (Matt, Nov 5): sign up, start your turn, play, then post.
        const turn = scoreTurn(s, teamId);
        if (turn?.machineId !== machineId) return;
        const playMs = turn.startedAt ? Math.max(0, Date.now() - turn.startedAt) : undefined;
        const { who, what } = names(s, { teamId, machineId });
        const before = tonightRows(current(s)).find((r) => r.team.teamId === teamId)?.rank;
        const high = seasonHigh(current(s), machineId)?.score;
        // Stalling (Nov 5): a score far below what that much playing time usually makes here.
        const flag = high && score > high * 1.5 ? "Far above this machine's best this season"
          : playMs ? slowGame(s.scores, { scoreId: '', machineId, score, playMs, status: 'active' } as SScore) : undefined;
        const history = [{ at: s.now, text: `${who} submitted ${fmt(score)}` }];
        if (flag) history.push({ at: s.now, text: `Flagged on its own: ${flag.charAt(0).toLowerCase()}${flag.slice(1)}` });
        s.scores.push({
          scoreId: nextId(s, 's'), week: week.week, teamId, machineId, score, at: s.now, enteredBy: 'team', photoSource, photo, thumb,
          check: flag ? 'flagged' : 'unchecked', flag, status: 'active', history, ...(playMs !== undefined ? { playMs } : {})
        });
        leaveLines(s, teamId, machineId);
        addLog(s, 'score', `${who} submitted a score on ${what}${playMs !== undefined ? ` after a ${Math.max(1, Math.round(playMs / 60000))}-minute game` : ''}`);
        const after = tonightRows(current(s)).find((r) => r.team.teamId === teamId)?.rank;
        if (before && after && after < before) {
          s.feed.unshift({ id: nextId(s, 'f'), teamId, at: s.now, text: `You moved up to ${ordinal(after)} tonight.`, to: '/standings', linkLabel: 'See the standings' });
        }
      },
      /** Admin: a team's phone died, so the admin types the score in for them. */
      adminEnterScore(s: SampleState, a: PayloadAction<{ teamId: string; machineId: string; score: number; reason: string; noPhoto: boolean; photo?: string; thumb?: string; photoSource?: 'camera' | 'library' }>) {
        const { teamId, machineId, score, reason, noPhoto } = a.payload;
        const { who, what } = names(s, a.payload);
        s.scores.push({
          scoreId: nextId(s, 's'), week: currentWeek(s).week, teamId, machineId, score, at: s.now, enteredBy: 'admin', photoSource: noPhoto ? 'none' : (a.payload.photoSource ?? 'camera'), photo: noPhoto ? undefined : a.payload.photo, thumb: noPhoto ? undefined : a.payload.thumb,
          check: 'checked', checkedBy: s.adminName, status: 'active', reason,
          history: [{ at: s.now, text: `Entered by ${s.adminName} for ${who}: ${fmt(score)}. ${reason}` }]
        });
        leaveLines(s, teamId, machineId);
        addLog(s, 'admin', `Admin entered a score for ${who} on ${what}`, reason);
      },
      markChecked(s: SampleState, a: PayloadAction<string>) {
        const x = s.scores.find((y) => y.scoreId === a.payload);
        if (!x || x.status === 'voided' || x.check === 'checked') return;
        check(s, x);
        const { who, what } = names(s, x);
        addLog(s, 'admin', `Admin checked ${who}'s ${what} score`);
      },
      /** Checks every not-yet-checked score for a team in a week. Scores that need a look are left alone. */
      markAllChecked(s: SampleState, a: PayloadAction<{ teamId: string; week: number }>) {
        const list = s.scores.filter((x) => x.teamId === a.payload.teamId && x.week === a.payload.week && x.status === 'active' && x.check === 'unchecked');
        if (list.length === 0) return;
        for (const x of list) check(s, x);
        addLog(s, 'admin', `Admin checked ${list.length} of ${team(s, a.payload.teamId).teamName}'s scores`);
      },
      correctScore(s: SampleState, a: PayloadAction<{ scoreId: string; score: number; reason: string }>) {
        const x = s.scores.find((y) => y.scoreId === a.payload.scoreId);
        const reason = String(a.payload.reason ?? '').trim();
        // Always with a reason, and a real score.
        if (!x || !reason || reason.length > REASON_MAX || !Number.isSafeInteger(a.payload.score) || a.payload.score <= 0) return;
        const { who, what } = names(s, x);
        x.history.push({ at: s.now, text: `Changed by ${s.adminName} from ${fmt(x.score)} to ${fmt(a.payload.score)}: ${reason}` });
        x.score = a.payload.score;
        x.reason = reason;
        x.check = 'checked';
        x.checkedBy = s.adminName;
        addLog(s, 'admin', `Admin changed ${who}'s ${what} score`, reason);
      },
      /** A team reports a score's photo (offensive, or not a score). It goes on the admin's needs-a-look list. */
      reportScorePhoto(s: SampleState, a: PayloadAction<string>) {
        const x = s.scores.find((y) => y.scoreId === a.payload);
        if (!x || x.photoHidden || !s.myTeamId || (x.reportedBy ?? []).includes(s.myTeamId)) return;
        x.reportedBy = [...(x.reportedBy ?? []), s.myTeamId];
        x.check = 'flagged';
        x.flag = 'A team reported the photo';
        x.history.push({ at: s.now, text: 'A team reported the photo' });
      },
      /** Admin: take a score's photo down. The score itself stays (void it separately if needed). */
      hideScorePhoto(s: SampleState, a: PayloadAction<{ scoreId: string; reason: string }>) {
        const x = s.scores.find((y) => y.scoreId === a.payload.scoreId);
        const reason = String(a.payload.reason ?? '').trim();
        if (!x || x.photoHidden || !reason || reason.length > REASON_MAX) return;
        x.photoHidden = true;
        x.history.push({ at: s.now, text: `Photo taken down by ${s.adminName}: ${reason}` });
        const { who, what } = names(s, x);
        addLog(s, 'admin', `Admin took down the photo of ${who}'s ${what} score`, reason);
      },
      /** Admin: take a team's photo down; the drawn stand-in shows instead. */
      /** An approved team changes its photo (Settings). Admins can still take it down. */
      setTeamPhoto(s: SampleState, a: PayloadAction<{ photo: string; teamId?: string }>) {
        const t = s.teams.find((x) => x.teamId === (a.payload.teamId ?? s.myTeamId) && x.status === 'approved');
        if (!t || typeof a.payload.photo !== 'string' || !a.payload.photo || t.photo === a.payload.photo) return;
        t.photo = a.payload.photo;
        addLog(s, 'league', `${t.teamName} changed their team photo`);
      },
      hideTeamPhoto(s: SampleState, a: PayloadAction<{ teamId: string; reason: string }>) {
        const t = s.teams.find((x) => x.teamId === a.payload.teamId);
        const reason = String(a.payload.reason ?? '').trim();
        if (!t || !reason || reason.length > REASON_MAX || t.photo === teamPhoto(t.teamName)) return;
        t.photo = teamPhoto(t.teamName);
        addLog(s, 'admin', `Admin took down ${t.teamName}'s photo`, reason);
      },
      /**
       * Rename a team (the server moves its name claim in the same write). An admin gives a reason;
       * a team renames itself any time (Matt, Nov 5), and every rename is in the league log.
       */
      renameTeam(s: SampleState, a: PayloadAction<{ teamId?: string; teamName: string; reason?: string; by?: 'team' }>) {
        const byTeam = a.payload.by === 'team';
        const t = s.teams.find((x) => x.teamId === (a.payload.teamId ?? s.myTeamId));
        const name = String(a.payload.teamName ?? '').trim().replace(/\s+/g, ' ');
        const reason = byTeam ? 'Renamed by the team' : String(a.payload.reason ?? '').trim();
        if (!t || !reason || reason.length > REASON_MAX || name.length < 2 || name.length > 30 || name === t.teamName) return;
        if (s.teams.some((x) => x !== t && x.teamName.toLowerCase() === name.toLowerCase())) return;
        const old = t.teamName;
        if (t.photo === teamPhoto(old)) t.photo = teamPhoto(name);
        t.teamName = name;
        if (byTeam) addLog(s, 'league', `${old} renamed their team to ${name}`);
        else addLog(s, 'admin', `Admin renamed ${old} to ${name}`, reason);
      },
      /** A voided score stays on record and stops counting. Nothing is ever deleted. */
      voidScore(s: SampleState, a: PayloadAction<{ scoreId: string; reason: string }>) {
        const x = s.scores.find((y) => y.scoreId === a.payload.scoreId);
        const reason = String(a.payload.reason ?? '').trim();
        if (!x || x.status === 'voided' || !reason || reason.length > REASON_MAX) return;
        const { who, what } = names(s, x);
        x.status = 'voided';
        x.reason = reason;
        x.history.push({ at: s.now, text: `Voided by ${s.adminName}: ${reason}` });
        addLog(s, 'admin', `Admin voided ${who}'s ${what} score`, reason);
      },

      // ---- Running the night ----

      /** A team taps "I'm here". It waits on the admin's Check In page until confirmed. */
      /** A team taps "I'm here", saying which partner (if any) has a sub tonight. */
      requestCheckIn(s: SampleState, a: PayloadAction<string | { teamId?: string; subs?: { outPlayer: 0 | 1; subName: string }[] } | undefined>) {
        const p = a.payload && typeof a.payload === 'object' ? a.payload : { teamId: a.payload || undefined };
        const teamId = p.teamId ?? s.myTeamId;
        if (s.checkIns[teamId] || !s.teams.some((t) => t.teamId === teamId)) return;
        const snap = current(s);
        const used = subsUsed(snap, teamId);
        // One sub per player per season, and never someone in the league. Both partners can be
        // out the same night, with two different subs; that uses both subs for the season
        // (Matt, Nov 2: missing a night should take a big reason, since subs exist for it).
        const asked = Array.isArray(p.subs) ? p.subs : [];
        const subs: { outPlayer: 0 | 1; subName: string }[] = [];
        for (const x of asked) {
          if (!x || (x.outPlayer !== 0 && x.outPlayer !== 1) || typeof x.subName !== 'string' || x.subName.trim().length > 20) continue;
          if (used[x.outPlayer] || subProblem(snap, x.subName)) continue;
          if (subs.some((y) => y.outPlayer === x.outPlayer || y.subName.trim().toLowerCase() === x.subName.trim().toLowerCase())) continue;
          subs.push(x);
        }
        (s.checkInRequests ??= {})[teamId] = s.now;
        // A sub who said yes from the sub list with a player account: their career lists the night.
        const fromList = (name: string) => (s.subAsks ?? []).find((x) => x.teamId === teamId && x.answer === 'yes' && s.waitlist.find((w) => w.id === x.soloId)?.name.trim().toLowerCase() === name.trim().toLowerCase());
        if (subs.length) (s.pendingSubs ??= {})[teamId] = subs.map((x) => {
          const ask = fromList(x.subName);
          const pid = ask ? s.waitlist.find((w) => w.id === ask.soloId)?.playerId : undefined;
          return { outPlayer: x.outPlayer, subName: x.subName.trim(), ...(pid ? { subPlayerId: pid } : {}) };
        });
        else delete s.pendingSubs?.[teamId];
        addLog(s, 'league', `${team(s, teamId).teamName} says they are here${subs.length === 2 ? ' with two subs' : subs.length ? ' with a sub' : ''}`);
      },
      cancelCheckInRequest(s: SampleState, a: PayloadAction<string | undefined>) {
        const teamId = a.payload ?? s.myTeamId;
        delete s.checkInRequests?.[teamId];
        delete s.pendingSubs?.[teamId];
      },
      /** The admin checks a team in, from a request or by hand at the door. A requested sub is used now. */
      checkIn(s: SampleState, a: PayloadAction<string>) {
        const teamId = a.payload;
        s.checkIns[teamId] = s.now;
        delete s.checkInRequests?.[teamId];
        const week = currentWeek(s).week;
        for (const x of s.pendingSubs?.[teamId] ?? []) {
          s.subs = [...(s.subs ?? []), { id: nextId(s, 'u'), teamId, week, outPlayer: x.outPlayer, subName: x.subName, ...(x.subPlayerId ? { subPlayerId: x.subPlayerId } : {}), at: s.now }];
          if (x.subPlayerId) { const w = s.waitlist.find((y) => y.playerId === x.subPlayerId); if (w && !(s.players ?? []).some((p) => p.playerId === x.subPlayerId)) upsertPlayer(s, { playerId: x.subPlayerId, name: w.name, ...(w.pronouns ? { pronouns: w.pronouns } : {}) }); }
          const out = team(current(s), teamId).players[x.outPlayer];
          addLog(s, 'league', `${team(current(s), teamId).teamName} play with a sub tonight: ${x.subName} in for ${out}`);
        }
        delete s.pendingSubs?.[teamId];
      },
      /** The admin could not find the team: the request goes away and the team can tap again. */
      declineCheckIn(s: SampleState, a: PayloadAction<string>) {
        delete s.checkInRequests?.[a.payload];
        delete s.pendingSubs?.[a.payload];
      },
      /** Admin: excuse a no-show for a good reason. It stops counting; if that brings the team back under the limit, it is back in the running. */
      excuseNoShow(s: SampleState, a: PayloadAction<string>) {
        const n = s.noShows?.find((x) => x.id === a.payload);
        if (!n || n.excused) return;
        n.excused = true;
        const t = s.teams.find((x) => x.teamId === n.teamId);
        if (!t) return;
        addLog(s, 'admin', `Admin excused ${t.teamName}'s no-show in week ${n.week}`);
        if (t.eliminated && noShowCount(current(s), t.teamId) <= NO_SHOW_LIMIT) {
          t.eliminated = undefined;
          addLog(s, 'admin', `${t.teamName} are back in the running`);
        }
      },
      noShowSeen(s: SampleState, a: PayloadAction<string>) {
        const n = s.noShows?.find((x) => x.id === a.payload);
        if (n) n.seen = true;
      },
      /** Team: turn one player's check-in reminder texts on or off. */
      setSmsOptIn(s: SampleState, a: PayloadAction<{ teamId: string; player: 0 | 1; optIn: boolean }>) {
        const t = s.teams.find((x) => x.teamId === a.payload.teamId);
        if (!t) return;
        const texts: [boolean, boolean] = [...(t.texts ?? [false, false])] as [boolean, boolean];
        texts[a.payload.player] = a.payload.optIn;
        t.texts = texts;
      },
      /** Team: answered the end-of-season question about keeping the texts. */
      answerSeasonTexts(s: SampleState, a: PayloadAction<{ teamId: string; keep: boolean }>) {
        const t = s.teams.find((x) => x.teamId === a.payload.teamId);
        if (!t) return;
        t.smsSeasonAsked = true;
        if (!a.payload.keep) t.texts = [false, false];
      },
      eliminatedSeen(s: SampleState, a: PayloadAction<string>) {
        const t = s.teams.find((x) => x.teamId === a.payload);
        if (t?.eliminated) t.eliminated.seen = true;
      },
      /** Admin: work the season standings out again (after removing or adding teams). */
      recalculateSeason(s: SampleState) {
        // The sample works standings out from the scores every time, so this records the request;
        // the real server re-runs every closed night here.
        addLog(s, 'admin', 'Admin recalculated the season standings');
      },
      /** Admin: a team leaves mid-season. Its scores stop counting, so every night is worked out again without it. */
      withdrawTeam(s: SampleState, a: PayloadAction<{ teamId: string; reason: string }>) {
        const t = s.teams.find((x) => x.teamId === a.payload.teamId);
        if (!t || t.status !== 'approved') return;
        t.status = 'withdrawn';
        t.withdrawn = { at: s.now, week: currentWeek(s).week, reason: a.payload.reason.trim() };
        leaveLines(s, t.teamId);
        delete s.checkIns[t.teamId];
        delete s.checkInRequests?.[t.teamId];
        for (const c of s.challenges) if ((c.fromTeamId === t.teamId || c.toTeamId === t.teamId) && (c.status === 'waiting' || c.status === 'live')) c.status = 'passed';
        addLog(s, 'admin', `Admin withdrew ${t.teamName}. Every night is worked out again without them`, a.payload.reason);
      },
      /** Admin: undo a withdrawal made by mistake. */
      reinstateTeam(s: SampleState, a: PayloadAction<string>) {
        const t = s.teams.find((x) => x.teamId === a.payload);
        if (!t || t.status !== 'withdrawn') return;
        t.status = 'approved';
        t.withdrawn = undefined;
        addLog(s, 'admin', `Admin brought ${t.teamName} back into the league`);
      },
      undoCheckIn(s: SampleState, a: PayloadAction<string>) {
        delete s.checkIns[a.payload];
      },
      postMessage(s: SampleState, a: PayloadAction<string>) {
        const text = String(a.payload ?? '').trim();
        if (!text || text.length > MESSAGE_MAX) return;
        s.message = { text, postedAt: s.now, by: s.adminName };
        addLog(s, 'admin', 'Admin posted a message to everyone');
      },
      takeDownMessage(s: SampleState) {
        if (!s.message) return;
        s.message = null;
        addLog(s, 'admin', 'Admin took down the message');
      },
      addMinutes(s: SampleState, a: PayloadAction<number>) {
        // Only while a night is open, a few minutes at a time, and never more than 2 hours in all.
        const n = Number(a.payload);
        if (!s.weeks.some((w) => w.state === 'open') || !Number.isInteger(n) || n < 1 || n > 60 || s.night.extraMinutes + n > 120) return;
        s.night.extraMinutes += n;
        addLog(s, 'admin', `Admin added ${a.payload} minutes to tonight`);
      },
      /** Opening and closing times for every league night, as "19:00". */
      setNightTimes(s: SampleState, a: PayloadAction<{ opensAt?: string; closesAt?: string }>) {
        const clockTime = /^([01]\d|2[0-3]):[0-5]\d$/;
        const opensAt = a.payload.opensAt ?? s.night.opensAt;
        const closesAt = a.payload.closesAt ?? s.night.closesAt;
        // "19:00" style times compare correctly as text. Opening stays before closing.
        if (!clockTime.test(opensAt) || !clockTime.test(closesAt) || opensAt >= closesAt) return;
        if (opensAt === s.night.opensAt && closesAt === s.night.closesAt) return;
        s.night.opensAt = opensAt;
        s.night.closesAt = closesAt;
        addLog(s, 'admin', `Admin set league nights to run ${clockLabel(s.night.opensAt)} to ${clockLabel(s.night.closesAt)}`);
      },
      /** Locks in the open week's points, empties the lines and settles tonight's challenges. */
      closeNight(s: SampleState, a: PayloadAction<{ by?: 'league' } | undefined>) {
        const week = s.weeks.find((w) => w.state === 'open');
        if (!week) return;
        // On its own (the league clock), only once its closing time, plus any added minutes, has
        // passed, and never while the league is paused. An admin can close it any time.
        if (a?.payload?.by === 'league') {
          if (s.paused) return;
          const closesAt = Date.parse(at(week.date, s.night.closesAt)) + s.night.extraMinutes * 60_000;
          if (Date.parse(s.now) < closesAt) return;
        }
        const snapshot = current(s);
        const settledNow: string[] = [];
        for (const c of s.challenges) {
          if (c.week !== week.week) continue;
          if (c.status === 'waiting') c.status = 'passed';
          if (c.status === 'live') {
            const view = challengeView(snapshot, c);
            c.status = 'settled';
            // No leader means a tie, or neither team posted a score: nobody wins and no points move.
            c.winnerTeamId = view.leader?.teamId;
            if (view.leader) {
              const loser = view.leader.teamId === c.fromTeamId ? view.to : view.from;
              settledNow.push(`${view.leader.teamName} won ${c.stake} ${c.stake === 1 ? 'point' : 'points'} from ${loser.teamName} on ${view.machine.name}`);
            } else {
              settledNow.push(`${view.from.teamName} and ${view.to.teamName} tied on ${view.machine.name}. No points moved.`);
            }
          }
        }
        for (const line of s.lines) {
          line.teamIds = [];
          line.notify = [];
          line.joinedAt = {};
        }
        refreshTurns(s);
        // No-shows: every team in the running that wasn't checked in. The third one eliminates it.
        const snap = current(s);
        for (const t of teamsIn(snap, week.week)) {
          if (t.eliminated || s.checkIns[t.teamId]) continue;
          // A night reopened and closed again doesn't count the same no-show twice.
          if ((s.noShows ?? []).some((x) => x.teamId === t.teamId && x.week === week.week)) continue;
          s.noShows = [...(s.noShows ?? []), { id: nextId(s, 'n'), teamId: t.teamId, week: week.week, at: s.now }];
          const n = noShowCount(current(s), t.teamId);
          addLog(s, 'league', `${t.teamName} did not check in for week ${week.week} (no-show ${n} of ${NO_SHOW_LIMIT} allowed)`);
          if (n > NO_SHOW_LIMIT) {
            const live = s.teams.find((x) => x.teamId === t.teamId)!;
            live.eliminated = { at: s.now, week: week.week };
            addLog(s, 'league', `${t.teamName} are out of the running after a third no-show. Their points so far stay; nothing after week ${week.week} counts`);
          }
        }
        week.state = 'final';
        s.checkInRequests = {};
        for (const line of settledNow) addLog(s, 'league', line);
        // Challenge points move in the season standings, not in the night's own points, so the night's winner is who played best.
        const winner = tonightRows(current(s), week.week)[0];
        addLog(s, 'league', winner && winner.points > 0 ? `Week ${week.week} closed. ${winner.team.teamName} won the night with ${winner.points} points.` : `Week ${week.week} closed.`);
      },
      /**
       * Opens the next league night: only on its own date (Eastern), only from 30 minutes before
       * it starts, and only when no other night is open. The server does this by itself at the
       * opening time; an admin can also do it.
       */
      openNight(s: SampleState, a: PayloadAction<{ by?: 'admin' } | undefined>) {
        if (s.paused) return;
        const week = s.weeks.find((w) => w.state === 'upcoming');
        if (!week || s.weeks.some((w) => w.state === 'open')) return;
        if (easternDate(s.now) !== week.date) return;
        // An admin may open it early (any time that day); on its own it opens 30 minutes before.
        const early = Date.parse(s.now) < Date.parse(at(week.date, s.night.opensAt)) - 30 * 60_000;
        const byAdmin = a?.payload?.by === 'admin';
        if (early && !byAdmin) return;
        week.state = 'open';
        s.night.extraMinutes = 0;
        addLog(s, byAdmin ? 'admin' : 'league', byAdmin ? `Admin opened week ${week.week}` : `Week ${week.week} opened`);
      },
      /** Admin: pause or resume the league (see SampleState.paused). */
      setPaused(s: SampleState, a: PayloadAction<boolean>) {
        if (!!s.paused === a.payload) return;
        s.paused = a.payload;
        // Back from a pause: a team waiting to start gets a fresh 5 minutes.
        if (!a.payload) for (const line of s.lines) if (line.teamIds[0] && line.upAt && !line.started) line.upAt = Date.now();
        addLog(s, 'admin', a.payload ? 'Admin paused the league' : 'Admin resumed the league');
      },
      /** The official season scoring (League setup). Every page and the finals follow it. */
      setScoring(s: SampleState, a: PayloadAction<'option1' | 'option2'>) {
        if (a.payload !== 'option1' && a.payload !== 'option2') throw new TypeError('Pick option1 or option2.');
        if (scoringOf(s) === a.payload) return;
        s.scoring = a.payload;
        addLog(s, 'admin', `Admin set the season scoring to ${a.payload === 'option1' ? 'Option 1, machine points add up' : 'Option 2, rank the night'}`);
      },
      /** The league's account and hashtag for Share cards (League setup). Cleaned, so any text is safe. */
      setSocial(s: SampleState, a: PayloadAction<{ handle: string; hashtag: string }>) {
        if (typeof a.payload?.handle !== 'string' || typeof a.payload?.hashtag !== 'string') throw new TypeError('Send a handle and a hashtag.');
        const next = { handle: cleanHandle(a.payload.handle), hashtag: cleanHashtag(a.payload.hashtag) };
        const now = socialOf(s);
        if (now.handle === next.handle && now.hashtag === next.hashtag) return;
        s.social = next;
        addLog(s, 'admin', `Admin set the share cards to ${[next.handle, next.hashtag].filter(Boolean).join(' ') || 'no account or hashtag'}`);
      },
      /** For a night closed by mistake. Only when no other night is open. */
      reopenNight(s: SampleState, a: PayloadAction<number>) {
        const week = weekOf(s, a.payload);
        if (!week || week.state !== 'final' || s.weeks.some((w) => w.state === 'open')) return;
        week.state = 'open';
        addLog(s, 'admin', `Admin reopened week ${week.week}`, 'closed by mistake');
      },
      /** No league night that date. That week and every later one move back seven days. */
      skipWeek(s: SampleState, a: PayloadAction<number>) {
        const week = weekOf(s, a.payload);
        if (!week || week.state !== 'upcoming') return;
        s.skippedDates.push(week.date);
        addLog(s, 'admin', `Admin skipped ${longDate(week.date)}. Later weeks move back one week.`);
        for (const w of s.weeks) {
          if (w.week < week.week) continue;
          const d = new Date(`${w.date}T12:00:00.000Z`);
          d.setUTCDate(d.getUTCDate() + 7);
          w.date = d.toISOString().slice(0, 10);
        }
      },

      // ---- Machines ----

      /**
       * Puts a machine in or out for a week. For the open week, "out" means it broke: it stays on the
       * list, its line empties and its scores stop counting. For a later week it is simply picked or not.
       */
      setMachineInPlay(s: SampleState, a: PayloadAction<{ week: number; machineId: string; inPlay: boolean; reason?: string }>) {
        const week = weekOf(s, a.payload.week);
        if (!week || week.state === 'final') return;
        const { machineId, inPlay } = a.payload;
        const name = machine(s, machineId).name;
        if (week.state === 'upcoming') {
          week.machineIds = inPlay ? [...new Set([...week.machineIds, machineId])] : week.machineIds.filter((id) => id !== machineId);
          return;
        }
        if (!inPlay) {
          // Down (Matt, Nov 5): the line empties and the downtime clock starts. Its scores still
          // count unless it's pulled (half the night down in one go, or an admin's call).
          if (!week.machineIds.includes(machineId) || week.out[machineId] || isDown(week, machineId)) return;
          const reason = a.payload.reason?.trim() || 'out of order';
          week.down = { ...(week.down ?? {}), [machineId]: [...(week.down?.[machineId] ?? []), { from: s.now, reason }] };
          const line = lineOf(s, machineId);
          line.teamIds = [];
          line.notify = [];
          line.joinedAt = {};
          refreshTurns(s);
          addLog(s, 'admin', `Admin took ${name} down`, reason);
        } else if (week.out[machineId] || isDown(week, machineId)) {
          const wasPulled = !!week.out[machineId];
          delete week.out[machineId];
          for (const p of week.down?.[machineId] ?? []) if (!p.to) p.to = s.now;
          addLog(s, 'admin', wasPulled ? `Admin put ${name} back in play (its scores count again)` : `Admin put ${name} back in play`);
        } else if (!week.machineIds.includes(machineId)) {
          week.machineIds.push(machineId);
          addLog(s, 'admin', `Admin added ${name} to tonight's machines`);
        }
      },
      /**
       * Pulls a machine from tonight's points (Matt, Nov 5): its scores stop counting. The league
       * clock does it once one outage reaches half the night; an admin can decide it any time.
       */
      pullMachine(s: SampleState, a: PayloadAction<{ machineId: string; by: 'admin' | 'clock'; reason?: string }>) {
        const week = currentWeek(s);
        const { machineId, by } = a.payload;
        if (week.state !== 'open' || !week.machineIds.includes(machineId) || week.out[machineId]) return;
        if (by === 'clock' && !dueToPull(s).includes(machineId)) return;
        const d = downtime(week, machineId, s.now);
        const reason = by === 'clock' ? `Down ${d.current} minutes in one go: half the night` : (a.payload.reason?.trim() || `Down ${d.total} minutes tonight`);
        week.out[machineId] = { at: s.now, reason };
        if (!isDown(week, machineId)) {
          const line = lineOf(s, machineId);
          line.teamIds = []; line.notify = []; line.joinedAt = {};
          refreshTurns(s);
        }
        addLog(s, by === 'clock' ? 'league' : 'admin', `${by === 'clock' ? 'The league' : 'Admin'} pulled ${machine(s, machineId).name} from tonight's points`, reason);
      },
      addMachine(s: SampleState, a: PayloadAction<{ name: string; locationId: string }>) {
        const name = String(a.payload.name ?? '').trim().replace(/\s+/g, ' ');
        if (!name || name.length > NAME_MAX || !s.locations.some((l) => l.locationId === a.payload.locationId)) return;
        if (s.machines.some((m) => !m.removed && m.name.toLowerCase() === name.toLowerCase())) return;
        s.machines.push({ machineId: slug(name, s.machines.map((m) => m.machineId)), name, locationId: a.payload.locationId, removed: false });
        addLog(s, 'admin', `Admin added ${name} to the machines`);
      },
      /**
       * A team sends in its Instagram Collab post with @POCPBC. One a league night, so the count
       * can't be run up in a sitting. An admin counts it once @POCPBC has accepted the Collab.
       */
      submitSocialPost(s: SampleState, a: PayloadAction<string>) {
        const t = s.teams.find((x) => x.teamId === s.myTeamId && x.status === 'approved');
        if (!t) return;
        if (typeof a.payload !== 'string') throw new TypeError('Send the post address.');
        const url = cleanInstagramUrl(a.payload);
        if (!url) throw new RangeError('That is not an Instagram post address.');
        const posts = s.socialPosts ?? [];
        if (posts.some((p) => p.url === url)) return;
        const week = currentWeek(s).week;
        if (posts.some((p) => p.teamId === t.teamId && p.week === week && p.status !== 'turned-down')) return;
        s.socialPosts = [...posts, { id: nextId(s, 'post'), teamId: t.teamId, url, week, at: s.now, status: 'waiting' }];
        addLog(s, 'league', `${t.teamName} sent in an Instagram post for Social Media Master`);
      },
      /** Admin: count a post (it's a Collab with @POCPBC) or turn it down. */
      judgeSocialPost(s: SampleState, a: PayloadAction<{ id: string; count: boolean; reason?: string }>) {
        const p = (s.socialPosts ?? []).find((x) => x.id === a.payload?.id);
        if (!p || p.status !== 'waiting') return;
        const reason = typeof a.payload.reason === 'string' ? a.payload.reason.trim().slice(0, REASON_MAX) : '';
        p.status = a.payload.count ? 'counted' : 'turned-down';
        const name = s.teams.find((x) => x.teamId === p.teamId)?.teamName ?? 'A team';
        addLog(s, 'admin', a.payload.count ? `Admin counted ${name}'s Instagram post` : `Admin turned down ${name}'s Instagram post`, reason || undefined);
      },
      /** A team reports a problem with a machine. One open report per team per machine. */
      reportMachine(s: SampleState, a: PayloadAction<{ machineId: string; problem: MachineProblem; note?: string }>) {
        const m = s.machines.find((x) => x.machineId === a.payload?.machineId);
        const t = s.teams.find((x) => x.teamId === s.myTeamId && x.status === 'approved');
        if (!m || m.removed || !t) return;
        if (!(MACHINE_PROBLEMS as readonly string[]).includes(a.payload.problem)) throw new TypeError('Pick one of the problems.');
        const note = typeof a.payload.note === 'string' ? a.payload.note.trim().replace(/\s+/g, ' ').slice(0, 120) : '';
        if ((m.reports ?? []).some((r) => r.teamId === t.teamId)) return;
        m.reports = [...(m.reports ?? []), { id: nextId(s, 'report'), teamId: t.teamId, problem: a.payload.problem, ...(note ? { note } : {}), at: s.now }];
        addLog(s, 'league', `${t.teamName} reported a problem with ${m.name}: ${a.payload.problem.toLowerCase()}`, note || undefined);
      },
      /** Admin: the problem is fixed (or wasn't one). Clears every open report on the machine. */
      clearMachineReports(s: SampleState, a: PayloadAction<string>) {
        const m = s.machines.find((x) => x.machineId === a.payload);
        if (!m?.reports?.length) return;
        delete m.reports;
        addLog(s, 'admin', `Admin cleared the problem reports on ${m.name}`);
      },
      /** A machine's rule sheet and YouTube tutorial. An empty box clears that link. */
      setMachineGuide(s: SampleState, a: PayloadAction<{ machineId: string; rules: string; video: string }>) {
        const m = s.machines.find((x) => x.machineId === a.payload?.machineId);
        if (!m) throw new TypeError('No such machine.');
        if (typeof a.payload.rules !== 'string' || typeof a.payload.video !== 'string') throw new TypeError('Send a rules link and a video link.');
        const rules = cleanGuideUrl(a.payload.rules, 'rules');
        const video = cleanGuideUrl(a.payload.video, 'video');
        if (rules === undefined) throw new TypeError('The rule sheet link is not a web address.');
        if (video === undefined) throw new TypeError('The video link must be a YouTube address.');
        const next = { ...(rules ? { rules } : {}), ...(video ? { video } : {}) };
        if ((m.guide?.rules ?? '') === (next.rules ?? '') && (m.guide?.video ?? '') === (next.video ?? '')) return;
        if (next.rules || next.video) m.guide = next; else delete m.guide;
        addLog(s, 'admin', `Admin updated the guide for ${m.name}`);
      },
      /** Keeps the machine's old scores. It just can't be picked for a week any more. */
      removeMachine(s: SampleState, a: PayloadAction<string>) {
        const m = s.machines.find((x) => x.machineId === a.payload);
        if (!m) return;
        if (m.removed) return;
        m.removed = true;
        for (const w of s.weeks) if (w.state === 'upcoming') w.machineIds = w.machineIds.filter((id) => id !== m.machineId);
        addLog(s, 'admin', `Admin took ${m.name} off the machine list`);
      },
      restoreMachine(s: SampleState, a: PayloadAction<string>) {
        const m = s.machines.find((x) => x.machineId === a.payload);
        if (!m?.removed) return;
        m.removed = false;
        addLog(s, 'admin', `Admin put ${m.name} back on the machine list`);
      },
      addLocation(s: SampleState, a: PayloadAction<string>) {
        const name = String(a.payload ?? '').trim().replace(/\s+/g, ' ');
        if (!name || name.length > NAME_MAX || s.locations.some((l) => l.name.toLowerCase() === name.toLowerCase())) return;
        s.locations.push({ locationId: slug(name, s.locations.map((l) => l.locationId)), name });
        addLog(s, 'admin', `Admin added the location ${name}`);
      },

      // ---- Teams ----

      /** A newly approved team starts counting the week after the current one. */
      approveTeam(s: SampleState, a: PayloadAction<string>) {
        const t = s.teams.find((x) => x.teamId === a.payload);
        if (!t || t.status === 'approved') return;
        t.status = 'approved';
        t.expiresAt = undefined;
        t.firstWeek = startWeek(s);
        addLog(s, 'admin', `Admin approved a new team: ${t.teamName}`);
      },
      removeSignUp(s: SampleState, a: PayloadAction<{ teamId: string; reason: string }>) {
        const t = s.teams.find((x) => x.teamId === a.payload.teamId);
        if (!t || t.status !== 'pending') return;
        s.teams = s.teams.filter((x) => x.teamId !== t.teamId);
        if (s.myTeamId === t.teamId) {
          s.myTeamId = fallbackTeamId;
          if (s.role === 'team') s.role = 'visitor';
        }
        addLog(s, 'admin', 'Admin removed a sign-up', a.payload.reason);
      },
      /** Makes one team out of two solo players from the waitlist. */
      /**
       * Admin: two solo players become a team, approved at once. On the server their phones and
       * text choices move to the new team's private record; here the team only gets names.
       */
      pairWaitlist(s: SampleState, a: PayloadAction<[string, string] | { ids: [string, string]; texts?: [boolean, boolean] }>) {
        const p = Array.isArray(a.payload) ? { ids: a.payload, texts: undefined, sample: true } : { ...a.payload, sample: false };
        const pair = p.ids.map((idValue) => s.waitlist.find((w) => w.id === idValue));
        const [one, two] = pair;
        if (!one || !two || one === two) return;
        const made = soloTeam(s, [one, two], { sample: p.sample, texts: p.texts });
        if (!made) return;
        addLog(s, 'admin', `Admin paired two solo players into a new team: ${made.teamName}`);
      },
      /** The server's own note in the league log (for example, reminder texts sent). Not for pages. */
      leagueNote(s: SampleState, a: PayloadAction<string>) {
        addLog(s, 'league', a.payload);
      },
      /** A sign-up nobody approved in time. Same as removing it, with the reason the league gives. */
      expireSignUp(s: SampleState, a: PayloadAction<string>) {
        const t = s.teams.find((x) => x.teamId === a.payload);
        if (!t || t.status !== 'pending') return;
        s.teams = s.teams.filter((x) => x.teamId !== t.teamId);
        addLog(s, 'league', 'A sign-up expired without approval');
      },
      resetPin(s: SampleState, a: PayloadAction<string>) {
        const t = s.teams.find((x) => x.teamId === a.payload);
        if (!t) return;
        // A lost or stolen phone stops working: every phone has to log in with the new PIN.
        t.signedOutAt = s.now;
        addLog(s, 'admin', `Admin reset ${t.teamName}'s PIN`);
      },

      // ---- Challenges ----

      /**
       * A team puts up to 10 of its own points on beating another team on one machine tonight.
       * Two teams get one challenge a night between them; they can go again next week.
       */
      challenge(s: SampleState, a: PayloadAction<{ toTeamId: string; machineId: string; stake: number }>) {
        if (a.payload.toTeamId === s.myTeamId || !Number.isFinite(Number(a.payload.stake))) return;
        if (!s.machines.some((m) => m.machineId === a.payload.machineId)) return;
        if (alreadyChallenged(s, s.myTeamId, a.payload.toTeamId)) return;
        // An eliminated team is out of the running: no challenges either way.
        const pair = [s.myTeamId, a.payload.toTeamId].map((id) => s.teams.find((t) => t.teamId === id));
        if (pair.some((t) => !t || !inTheRunning(t))) return;
        const stake = Math.min(Math.max(Math.round(a.payload.stake), 1), 10);
        const { who } = names(s, { teamId: s.myTeamId, machineId: a.payload.machineId });
        const { who: them, what } = names(s, { teamId: a.payload.toTeamId, machineId: a.payload.machineId });
        s.challenges.unshift({ id: nextId(s, 'c'), week: currentWeek(s).week, machineId: a.payload.machineId, fromTeamId: s.myTeamId, toTeamId: a.payload.toTeamId, at: s.now, stake, status: 'waiting' });
        addLog(s, 'league', `${who} challenged ${them} on ${what} for ${stake} ${stake === 1 ? 'point' : 'points'}`);
      },
      answerChallenge(s: SampleState, a: PayloadAction<{ id: string; accept: boolean }>) {
        const c = s.challenges.find((x) => x.id === a.payload.id);
        if (!c || c.status !== 'waiting') return;
        c.status = a.payload.accept ? 'live' : 'passed';
        const { who, what } = names(s, { teamId: c.toTeamId, machineId: c.machineId });
        addLog(s, 'league', `${who} ${a.payload.accept ? 'accepted' : 'passed on'} ${team(s, c.fromTeamId).teamName}'s challenge on ${what}`);
      },
  };
}

export type LeagueRules = ReturnType<typeof makeLeagueRules>;
export type LeagueActionName = keyof LeagueRules;

export function check(s: SampleState, x: SScore) {
  x.check = 'checked';
  x.checkedBy = s.adminName;
  x.history.push({ at: s.now, text: `Checked by ${s.adminName}` });
}


