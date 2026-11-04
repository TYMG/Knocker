// The bar TV's challenge moments (Matt, Nov 3): the whole bar should know when a challenge is on.
//   thrown   a challenge is accepted: "X challenges Y", two fists slam together
//   clash    both teams have a score on the machine: their names and photos crash into an
//            explosion and only the leader is left standing (again whenever the lead changes)
//   victory  the night closes and the challenge is settled: "X is victorious"
//   first    a team takes over 1st on a machine tonight: their photo pops in, the old leader drops
//            away (Matt, Nov 4)
//   record   a new season high on a machine: the same, bigger, "NEW SEASON HIGH" (it replaces
//            "first" when one score does both)
// Each plays for a few seconds over the TV, one at a time. Calm mode (Effects off) or the
// screen's reduce-motion setting shows the same cards without the movement.
// Open /tv?moments to play the sample's live challenge through all three and both 1st moments,
// or /tv?first for just the 1st moments.
import { useEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import { keyframes } from '@mui/material/styles';
import { areRivals, challengeView, countedMachines, currentWeek, machineBoard, seasonHigh } from '../sample/league';
import { formatScore } from '../lib/format';
import type { SampleState, STeam } from '../sample/types';
import { colors } from '../theme';
import { useCalm } from '../hooks';

type Moment =
  | { kind: 'thrown'; id: string; from: STeam; to: STeam; machine: string; stake: number; rivals: boolean }
  | { kind: 'clash'; id: string; leader: STeam; other: STeam; machine: string; stake: number; rivals: boolean }
  | { kind: 'victory'; id: string; winner?: STeam; a: STeam; b: STeam; machine: string; stake: number; rivals: boolean }
  | { kind: 'first' | 'record'; id: string; team: STeam; was?: STeam; machine: string; score: number };

const SHOW_MS = 6500;
const u = (n: number) => `calc(var(--u) * ${n})`;
const display = "'Bungee', Impact, sans-serif";

/** What each challenge, tonight's machine boards and the season highs look like now, to compare with last time. */
function snapshot(s: SampleState) {
  const challenges = new Map(s.challenges.map((c) => {
    const v = challengeView(s, c);
    const both = v.fromBest !== undefined && v.toBest !== undefined;
    return [c.id, { status: c.status, leader: both ? v.leader?.teamId : undefined }];
  }));
  const week = currentWeek(s);
  const tops = new Map<string, string | undefined>();
  const highs = new Map<string, { teamId: string; score: number } | undefined>();
  for (const id of week.state === 'open' ? countedMachines(s, week) : []) {
    tops.set(id, machineBoard(s, week.week, id)[0]?.team.teamId);
    const h = seasonHigh(s, id);
    highs.set(id, h && { teamId: h.teamId, score: h.score });
  }
  return { challenges, week: week.week, tops, highs };
}

/** A team took over 1st on a machine tonight, or set a new season high (only once there was one to beat). */
function firstsBetween(s: SampleState, before: ReturnType<typeof snapshot>): Moment[] {
  const out: Moment[] = [];
  const week = currentWeek(s);
  if (week.week !== before.week || week.state !== 'open') return out;
  const teamOf = (id?: string) => s.teams.find((t) => t.teamId === id);
  for (const id of countedMachines(s, week)) {
    const name = s.machines.find((m) => m.machineId === id)?.name ?? id;
    const high = seasonHigh(s, id), wasHigh = before.highs.get(id);
    const rows = machineBoard(s, week.week, id), wasTop = before.tops.get(id);
    if (high && wasHigh && high.score > wasHigh.score && teamOf(high.teamId)) {
      out.push({ kind: 'record', id: `record-${id}-${high.score}`, team: teamOf(high.teamId)!, was: high.teamId === wasHigh.teamId ? undefined : teamOf(wasHigh.teamId), machine: name, score: high.score });
    } else if (rows[0] && wasTop && rows[0].team.teamId !== wasTop) {
      out.push({ kind: 'first', id: `first-${week.week}-${id}-${rows[0].best.score}`, team: rows[0].team, was: teamOf(wasTop), machine: name, score: rows[0].best.score });
    }
  }
  return out;
}

function momentsBetween(s: SampleState, snap: ReturnType<typeof snapshot>): Moment[] {
  const out: Moment[] = [];
  const before = snap.challenges;
  for (const c of s.challenges) {
    const was = before.get(c.id);
    const v = challengeView(s, c);
    const base = { machine: v.machine.name, stake: c.stake, rivals: areRivals(s, c.fromTeamId, c.toTeamId) };
    if (c.status === 'live' && was?.status !== 'live' && was?.status !== 'settled') out.push({ kind: 'thrown', id: `${c.id}-thrown`, from: v.from, to: v.to, ...base });
    const both = v.fromBest !== undefined && v.toBest !== undefined;
    const leader = both ? v.leader : undefined;
    if (c.status === 'live' && leader && leader.teamId !== was?.leader) {
      out.push({ kind: 'clash', id: `${c.id}-clash-${leader.teamId}-${v.fromBest}-${v.toBest}`, leader, other: leader.teamId === v.from.teamId ? v.to : v.from, ...base });
    }
    if (c.status === 'settled' && was && was.status !== 'settled') {
      const winner = c.winnerTeamId ? (c.winnerTeamId === v.from.teamId ? v.from : v.to) : undefined;
      out.push({ kind: 'victory', id: `${c.id}-won`, winner, a: v.from, b: v.to, ...base });
    }
  }
  return [...out, ...firstsBetween(s, snap)];
}

/** A demo of both 1st moments on tonight's (or the last) board. */
function demoFirsts(s: SampleState): Moment[] {
  const week = currentWeek(s);
  const out: Moment[] = [];
  for (const id of countedMachines(s, week)) {
    const rows = machineBoard(s, week.week, id);
    const name = s.machines.find((m) => m.machineId === id)?.name ?? id;
    if (rows.length >= 2 && !out.some((m) => m.kind === 'first')) out.push({ kind: 'first', id: 'demo-first', team: rows[0]!.team, was: rows[1]!.team, machine: name, score: rows[0]!.best.score });
    const high = seasonHigh(s, id);
    const runnerUp = s.scores.filter((x) => x.machineId === id && x.status === 'active' && x.teamId !== high?.teamId).sort((a, b) => b.score - a.score)[0];
    const team = s.teams.find((t) => t.teamId === high?.teamId);
    if (high && team && !out.some((m) => m.kind === 'record')) out.push({ kind: 'record', id: 'demo-record', team, was: s.teams.find((t) => t.teamId === runnerUp?.teamId), machine: name, score: high.score });
  }
  return out;
}

/** A demo run of all three moments on the first live challenge (sample, /tv?moments). */
function demoMoments(s: SampleState): Moment[] {
  // A rivalry makes the best show, so a live challenge between rivals goes first.
  const live = s.challenges.filter((x) => x.status === 'live');
  const c = live.find((x) => areRivals(s, x.fromTeamId, x.toTeamId)) ?? live[0] ?? s.challenges[0];
  if (!c) return [];
  const v = challengeView(s, c);
  const base = { machine: v.machine.name, stake: c.stake, rivals: areRivals(s, c.fromTeamId, c.toTeamId) };
  const leader = v.leader ?? v.from;
  const other = leader.teamId === v.from.teamId ? v.to : v.from;
  return [
    { kind: 'thrown', id: 'demo-thrown', from: v.from, to: v.to, ...base },
    { kind: 'clash', id: 'demo-clash', leader, other, ...base },
    { kind: 'victory', id: 'demo-won', winner: leader, a: v.from, b: v.to, ...base }
  ];
}

export default function TvMoments({ league }: { league: SampleState }) {
  const calm = useCalm();
  const last = useRef<ReturnType<typeof snapshot> | null>(null);
  const [queue, setQueue] = useState<Moment[]>(() => {
    const q = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : undefined;
    return q?.has('moments') ? [...demoMoments(league), ...demoFirsts(league)] : q?.has('first') ? demoFirsts(league) : [];
  });
  useEffect(() => {
    const now = snapshot(league);
    // The first look only remembers: nothing that happened before the TV was turned on plays.
    if (last.current) {
      const fresh = momentsBetween(league, last.current);
      if (fresh.length) setQueue((q) => [...q, ...fresh.filter((m) => !q.some((x) => x.id === m.id))]);
    }
    last.current = now;
  }, [league]);
  const current = queue[0];
  useEffect(() => {
    if (!current) return;
    const id = window.setTimeout(() => setQueue((q) => q.slice(1)), SHOW_MS);
    return () => window.clearTimeout(id);
  }, [current]);
  if (!current) return null;
  return (
    <Box role="alert" aria-live="assertive" data-testid="tv-moment" key={current.id}
      sx={{ position: 'absolute', inset: 0, zIndex: 20, display: 'grid', placeItems: 'center', bgcolor: 'rgba(0,0,0,0.88)', color: colors.paleYellow, overflow: 'hidden', animation: calm ? undefined : `${fade} ${SHOW_MS}ms ease both` }}>
      {current.kind === 'thrown' && <Thrown m={current} calm={calm} />}
      {current.kind === 'clash' && <Clash m={current} calm={calm} />}
      {current.kind === 'victory' && <Victory m={current} calm={calm} />}
      {(current.kind === 'first' || current.kind === 'record') && <TakesFirst m={current} calm={calm} />}
    </Box>
  );
}

// ---- Animations ----
const fade = keyframes({ '0%': { opacity: 0 }, '6%': { opacity: 1 }, '92%': { opacity: 1 }, '100%': { opacity: 0 } });
const fromLeft = keyframes({ '0%': { transform: 'translateX(-60vw) rotate(-8deg)' }, '35%': { transform: 'translateX(0) rotate(0)' }, '42%': { transform: 'translateX(-2vw)' }, '100%': { transform: 'translateX(0)' } });
const fromRight = keyframes({ '0%': { transform: 'translateX(60vw) rotate(8deg) scaleX(-1)' }, '35%': { transform: 'translateX(0) scaleX(-1)' }, '42%': { transform: 'translateX(2vw) scaleX(-1)' }, '100%': { transform: 'translateX(0) scaleX(-1)' } });
const slam = keyframes({ '0%, 33%': { transform: 'scale(0)', opacity: 0 }, '38%': { transform: 'scale(1.3)', opacity: 1 }, '60%': { transform: 'scale(1)', opacity: 0.9 }, '100%': { transform: 'scale(1)', opacity: 0 } });
const pop = keyframes({ '0%': { transform: 'scale(0.4)', opacity: 0 }, '60%': { transform: 'scale(1.08)', opacity: 1 }, '100%': { transform: 'scale(1)', opacity: 1 } });
const shake = keyframes({ '0%, 100%': { transform: 'translate(0,0)' }, '20%': { transform: 'translate(-1%, 1%)' }, '40%': { transform: 'translate(1%, -1%)' }, '60%': { transform: 'translate(-1%, 0)' }, '80%': { transform: 'translate(1%, 1%)' } });
const leftIn = keyframes({ '0%': { transform: 'translateX(-55vw)' }, '30%, 100%': { transform: 'translateX(0)' } });
const rightIn = keyframes({ '0%': { transform: 'translateX(55vw)' }, '30%, 100%': { transform: 'translateX(0)' } });
const loserOut = keyframes({ '0%, 40%': { transform: 'translateY(0) rotate(0)', opacity: 1 }, '70%, 100%': { transform: 'translateY(40vh) rotate(25deg)', opacity: 0 } });
const winnerUp = keyframes({ '0%, 40%': { transform: 'scale(1)' }, '60%': { transform: 'scale(1.25)' }, '100%': { transform: 'scale(1.15)' } });
const boom = keyframes({ '0%, 28%': { transform: 'scale(0) rotate(0)', opacity: 0 }, '34%': { transform: 'scale(1.4) rotate(20deg)', opacity: 1 }, '55%': { transform: 'scale(1.8) rotate(35deg)', opacity: 0 }, '100%': { opacity: 0 } });

const anim = (calm: boolean, a: ReturnType<typeof keyframes>, ms = 1800, extra = '') => (calm ? undefined : `${a} ${ms}ms cubic-bezier(.2,.9,.3,1.2) ${extra} both`);

function Fist({ color }: { color: string }) {
  // A fist seen from the side, knuckles to the right: four fingers curled over a palm, and a thumb.
  return (
    <Box component="svg" viewBox="0 0 120 100" aria-hidden sx={{ width: u(26), height: 'auto', display: 'block', filter: `drop-shadow(0 0 ${u(1.5)} ${color})` }}>
      <rect x="6" y="38" width="40" height="34" rx="8" fill={color} opacity="0.85" />
      <rect x="34" y="14" width="66" height="72" rx="18" fill={color} />
      {[20, 36, 52, 68].map((y) => <rect key={y} x="84" y={y} width="28" height="16" rx="8" fill={color} stroke={colors.black} strokeWidth="3" />)}
      <path d="M40 60 Q60 50 82 62" stroke={colors.black} strokeWidth="4" fill="none" strokeLinecap="round" />
    </Box>
  );
}

function Burst({ calm }: { calm: boolean }) {
  const points = Array.from({ length: 24 }, (_, i) => {
    const r = i % 2 ? 22 : 50, a = (i / 24) * Math.PI * 2;
    return `${50 + r * Math.cos(a)},${50 + r * Math.sin(a)}`;
  }).join(' ');
  return (
    <Box component="svg" viewBox="0 0 100 100" aria-hidden sx={{ position: 'absolute', width: u(60), height: u(60), left: '50%', top: '50%', ml: u(-30), mt: u(-30), animation: anim(calm, boom, 2600), opacity: calm ? 0 : undefined }}>
      <polygon points={points} fill={colors.coral} />
      <circle cx="50" cy="50" r="16" fill={colors.paleYellow} />
    </Box>
  );
}

function Avatar({ team, size }: { team: STeam; size: number }) {
  return <Box component="img" src={team.photo} alt="" sx={{ width: u(size), height: u(size), borderRadius: '50%', objectFit: 'cover', border: `${u(0.6)} solid ${colors.lime}`, bgcolor: colors.card, display: 'block', mx: 'auto' }} />;
}

const Big = ({ children, color = colors.paleYellow, size = 7 }: { children: React.ReactNode; color?: string; size?: number }) => (
  <Box sx={{ fontFamily: display, fontSize: u(size), lineHeight: 1.05, color, textAlign: 'center', textTransform: 'uppercase', px: u(2) }}>{children}</Box>
);
const Small = ({ children }: { children: React.ReactNode }) => (
  <Box sx={{ fontSize: u(3.4), fontWeight: 700, textAlign: 'center', mt: u(1.5) }}>{children}</Box>
);
const RivalTag = ({ show }: { show: boolean }) => (show ? <Box sx={{ mx: 'auto', mb: u(2), width: 'fit-content', px: u(2), py: u(0.6), bgcolor: colors.coral, color: colors.black, fontFamily: display, fontSize: u(3.2), borderRadius: u(1) }}>Rivals</Box> : null);
const pts = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;

function Thrown({ m, calm }: { m: Extract<Moment, { kind: 'thrown' }>; calm: boolean }) {
  return (
    <Box sx={{ width: '100%' }}>
      <RivalTag show={m.rivals} />
      <Box sx={{ position: 'relative', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 0, mb: u(3), animation: calm ? undefined : `${shake} 300ms 650ms 2 both` }}>
        <Box sx={{ animation: anim(calm, fromLeft) }}><Fist color={colors.lime} /></Box>
        <Box sx={{ animation: anim(calm, fromRight), transform: calm ? 'scaleX(-1)' : undefined }}><Fist color={colors.coral} /></Box>
        <Box aria-hidden sx={{ position: 'absolute', width: u(20), height: u(20), borderRadius: '50%', bgcolor: colors.paleYellow, filter: 'blur(8px)', animation: anim(calm, slam, 1800), opacity: calm ? 0 : undefined }} />
      </Box>
      <Box sx={{ animation: anim(calm, pop, 700, '600ms') }}>
        <Big color={colors.lime}>{m.from.teamName}</Big>
        <Big size={4.5}>challenges</Big>
        <Big color={colors.coral}>{m.to.teamName}</Big>
        <Small>On {m.machine}, for {pts(m.stake)}. Best score tonight wins.</Small>
      </Box>
    </Box>
  );
}

function Clash({ m, calm }: { m: Extract<Moment, { kind: 'clash' }>; calm: boolean }) {
  return (
    <Box sx={{ width: '100%', position: 'relative' }}>
      <RivalTag show={m.rivals} />
      <Box sx={{ position: 'relative', display: 'grid', gridTemplateColumns: '1fr 1fr', alignItems: 'center', gap: u(4), px: u(6), minHeight: u(40) }}>
        <Burst calm={calm} />
        <Box sx={{ animation: calm ? undefined : `${leftIn} 2600ms ease-out both, ${winnerUp} 2600ms ease-out both`, zIndex: 1 }}>
          <Avatar team={m.leader} size={22} />
          <Big color={colors.lime} size={5}>{m.leader.teamName}</Big>
        </Box>
        <Box sx={{ animation: calm ? undefined : `${rightIn} 2600ms ease-out both, ${loserOut} 2600ms ease-in both`, opacity: calm ? 0.35 : undefined, zIndex: 1 }}>
          <Avatar team={m.other} size={22} />
          <Big color={colors.coral} size={5}>{m.other.teamName}</Big>
        </Box>
      </Box>
      <Box sx={{ animation: anim(calm, pop, 700, '1500ms') }}>
        <Big color={colors.lime} size={6}>{m.leader.teamName} leads</Big>
        <Small>{m.machine}, {pts(m.stake)} on the line. It's not over until the night closes.</Small>
      </Box>
    </Box>
  );
}

function Victory({ m, calm }: { m: Extract<Moment, { kind: 'victory' }>; calm: boolean }) {
  return (
    <Box sx={{ width: '100%', animation: anim(calm, pop, 900) }}>
      <RivalTag show={m.rivals} />
      {m.winner ? (
        <>
          <Avatar team={m.winner} size={30} />
          <Box sx={{ mt: u(2) }}><Big color={colors.lime} size={8}>{m.winner.teamName}</Big></Box>
          <Big size={5}>is victorious</Big>
          <Small>Won {pts(m.stake)} from {(m.winner.teamId === m.a.teamId ? m.b : m.a).teamName} on {m.machine}.</Small>
        </>
      ) : (
        <>
          <Big size={8}>A draw</Big>
          <Small>{m.a.teamName} and {m.b.teamName} tied on {m.machine}. No points move.</Small>
        </>
      )}
    </Box>
  );
}

const crown = keyframes({ '0%, 30%': { transform: 'translateY(-30vh) rotate(-20deg)', opacity: 0 }, '45%': { transform: 'translateY(0) rotate(6deg)', opacity: 1 }, '55%, 100%': { transform: 'translateY(0) rotate(0)', opacity: 1 } });
const dropAway = keyframes({ '0%, 35%': { transform: 'translate(0,0) rotate(0)', opacity: 0.9 }, '70%, 100%': { transform: 'translate(8vw, 40vh) rotate(30deg)', opacity: 0 } });

function Crown({ color }: { color: string }) {
  return (
    <Box component="svg" viewBox="0 0 100 60" aria-hidden sx={{ width: u(16), height: 'auto', display: 'block', mx: 'auto', mb: u(-2), filter: `drop-shadow(0 0 ${u(1.5)} ${color})` }}>
      <path d="M6 54 L10 14 L30 34 L50 6 L70 34 L90 14 L94 54 Z" fill={color} stroke="#000" strokeWidth="3" strokeLinejoin="round" />
      {[10, 50, 90].map((x, i) => <circle key={x} cx={x} cy={[14, 6, 14][i]} r="5" fill={colors.paleYellow} />)}
    </Box>
  );
}

/** A team takes 1st on a machine tonight, or (bigger) sets a new season high. */
function TakesFirst({ m, calm }: { m: Extract<Moment, { kind: 'first' | 'record' }>; calm: boolean }) {
  const record = m.kind === 'record';
  const color = record ? colors.coral : colors.lime;
  return (
    <Box sx={{ width: '100%', position: 'relative' }}>
      {record && <Burst calm={calm} />}
      <Box sx={{ position: 'relative', display: 'flex', justifyContent: 'center', alignItems: 'flex-end', gap: u(6), minHeight: u(record ? 44 : 36), zIndex: 1 }}>
        <Box sx={{ animation: anim(calm, pop, 900) }}>
          <Box sx={{ animation: anim(calm, crown, 1600) }}><Crown color={color} /></Box>
          <Avatar team={m.team} size={record ? 32 : 26} />
        </Box>
        {m.was && (
          <Box sx={{ animation: calm ? undefined : `${dropAway} 2600ms ease-in both`, opacity: calm ? 0.35 : undefined }}>
            <Avatar team={m.was} size={14} />
          </Box>
        )}
      </Box>
      <Box sx={{ animation: anim(calm, pop, 700, '900ms'), position: 'relative', zIndex: 1 }}>
        {record && <Big color={colors.coral} size={8}>New season high</Big>}
        <Box sx={{ mt: u(1) }}><Big color={colors.lime} size={record ? 6 : 7}>{m.team.teamName}</Big></Box>
        <Big size={4.5}>{record ? `on ${m.machine}` : `takes 1st on ${m.machine}`}</Big>
        <Small>
          {formatScore(m.score)}
          {m.was ? (record ? `. The best all season, over ${m.was.teamName}.` : `. ${m.was.teamName} drops to 2nd.`) : record ? '. The best all season.' : '.'}
        </Small>
      </Box>
    </Box>
  );
}
