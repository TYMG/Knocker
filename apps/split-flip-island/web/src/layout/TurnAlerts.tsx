// Turns on a machine line, as alerts:
// - the clock: a team at the front that has not tapped "We started" within 5 minutes forfeits
// - for a team: "You're next", "It's your turn" (with a countdown and "We started"), "Turn forfeited"
// - for an admin: a quick, quiet note when a team starts a game or forfeits, which can be muted
import { useEffect, useRef, useState } from 'react';
import { TeamSeasonTexts } from '../ui/TextsParts';
import { useNavigate } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import CloseIcon from '@mui/icons-material/Close';
import { useAppDispatch, useLeague, useMe } from '../hooks';
import { FORFEIT_LIMIT, forfeitCounts, forgivenTonight, lineFor, NO_SHOW_LIMIT, noShowCount } from '../sample/league';
import { sample, TURN_MS } from '../sample/slice';
import { showToast } from '../store';
import { clock } from '../sample/time';
import { colors } from '../theme';
import { mmss, setBlipsMuted, turnLeft, useBlipsMuted, useNow } from '../ui/turnClock';

export default function TurnAlerts() {
  const me = useMe();
  return (
    <>
      <TurnClock />
      {me.isTeam && <TeamTurn teamId={me.team.teamId} />}
      {me.isTeam && <TeamForfeit teamId={me.team.teamId} />}
      {me.isTeam && <TeamForgiven teamId={me.team.teamId} />}
      {me.isTeam && <TeamNoShow teamId={me.team.teamId} />}
      {me.isTeam && <TeamSeasonTexts teamId={me.team.teamId} />}
      {me.isAdmin && <AdminBlips />}
      {me.isAdmin && <AdminCheckInAlert />}
      {me.isAdmin && <AdminForfeitAlert />}
    </>
  );
}

/** Forfeits any front team whose 5 minutes ran out without a "We started". */
function TurnClock() {
  const league = useLeague();
  const dispatch = useAppDispatch();
  const waiting = league.lines.filter((l) => l.teamIds[0] && l.started === false && l.upAt);
  const now = useNow(waiting.length > 0);
  useEffect(() => {
    for (const l of waiting) {
      if (now - l.upAt! >= TURN_MS) dispatch(sample.forfeitTurn({ machineId: l.machineId, teamId: l.teamIds[0]!, by: 'clock' }));
    }
  });
  return null;
}

function TeamTurn({ teamId }: { teamId: string }) {
  const league = useLeague();
  const dispatch = useAppDispatch();
  const mine = lineFor(league, teamId);
  const name = mine?.machine.name ?? '';

  // "You're next": once, when a team moves up to second.
  const lastPos = useRef(mine?.position);
  useEffect(() => {
    const was = lastPos.current;
    lastPos.current = mine?.position;
    if (mine?.position === 2 && was !== 2) {
      dispatch(showToast(`You're next on ${name}. Head over now: once ${mine.ahead[0]?.teamName ?? 'they'} finish, you have 5 minutes to start.`));
    }
  }, [mine?.position, name, mine?.ahead, dispatch]);

  const up = !!mine && mine.position === 1 && !mine.started && !!mine.upAt;
  const now = useNow(up);
  // "Hide for now" is remembered for this turn, even if the page reloads.
  const [hiddenFor, setHiddenState] = useState<string | undefined>(() => {
    try { return sessionStorage.getItem('sfi-turn-hidden') ?? undefined; } catch { return undefined; }
  });
  const setHiddenFor = (v: string | undefined) => {
    setHiddenState(v);
    try { if (v) sessionStorage.setItem('sfi-turn-hidden', v); else sessionStorage.removeItem('sfi-turn-hidden'); } catch { /* private mode */ }
  };
  if (!up) return null;

  const left = turnLeft(mine.upAt, now);
  const urgent = left < 60_000;
  const start = () => {
    dispatch(sample.startTurn(teamId));
    dispatch(showToast(`Have a great game on ${name}. Submit your score when it ends.`));
  };

  if (hiddenFor && hiddenFor === mine.turnId) {
    // Tucked away: a slim bar that keeps the clock in view.
    return (
      <Box role="status" sx={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 1290, display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 0.75, pt: 'calc(env(safe-area-inset-top) + 6px)', bgcolor: urgent ? colors.coral : colors.lime, color: colors.black }}>
        <Typography sx={{ fontWeight: 700, flex: 1, minWidth: 0 }}>Your turn on {name}: {mmss(left)} to start</Typography>
        <Button size="small" variant="contained" onClick={start} sx={{ bgcolor: colors.black, color: colors.paleYellow, '&:hover': { bgcolor: colors.black } }}>We started</Button>
        <Button size="small" onClick={() => setHiddenFor(undefined)} sx={{ color: colors.black }}>Show</Button>
      </Box>
    );
  }

  return (
    <Dialog open onClose={() => undefined} aria-labelledby="sfi-turn-title" slotProps={{ paper: { sx: { m: 2, p: 3, textAlign: 'center', bgcolor: colors.card, color: colors.paleYellow, border: `3px solid ${urgent ? colors.coral : colors.lime}`, borderRadius: 3, maxWidth: 420 } } }}>
      <Typography sx={{ fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', fontSize: '0.8rem', opacity: 0.8 }}>Your turn</Typography>
      <Typography id="sfi-turn-title" variant="h2" component="h2" sx={{ color: colors.lime, my: 1 }}>{name}</Typography>
      <Typography sx={{ fontFamily: "'Bungee', Impact, sans-serif", fontSize: '3.5rem', lineHeight: 1, color: urgent ? colors.coral : colors.paleYellow, fontVariantNumeric: 'tabular-nums' }} aria-live="off">
        {mmss(left)}
      </Typography>
      <Typography sx={{ mt: 1.5, lineHeight: 1.5 }}>
        Start your game within 5 minutes or you forfeit your turn. Tap below once your first ball is in play.
      </Typography>
      <Button fullWidth size="large" variant="contained" onClick={start} sx={{ mt: 2.5, minHeight: 52, bgcolor: colors.lime, color: colors.black, fontWeight: 700, '&:hover': { bgcolor: colors.lime } }}>
        We started
      </Button>
      <Button fullWidth onClick={() => setHiddenFor(mine.turnId)} sx={{ mt: 1, color: colors.paleYellow }}>
        Hide for now
      </Button>
    </Dialog>
  );
}

function TeamForfeit({ teamId }: { teamId: string }) {
  const league = useLeague();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const f = (league.forfeits ?? []).find((x) => x.teamId === teamId && !x.seen);
  if (!f) return null;
  const machine = league.machines.find((m) => m.machineId === f.machineId);
  const counts = forfeitCounts(league, teamId);
  const done = () => dispatch(sample.forfeitSeen(f.id));

  return (
    <Dialog open onClose={() => undefined} aria-labelledby="sfi-forfeit-title" slotProps={{ paper: { sx: { m: 2, p: 3, bgcolor: colors.card, color: colors.paleYellow, border: `3px solid ${colors.coral}`, borderRadius: 3, maxWidth: 420 } } }}>
      <Typography id="sfi-forfeit-title" variant="h2" component="h2" sx={{ color: colors.coral }}>Turn forfeited</Typography>
      <Typography sx={{ mt: 1.5, lineHeight: 1.5 }}>
        {f.by === 'clock'
          ? `You didn't start on ${machine?.name ?? 'the machine'} within 5 minutes, so you're off the line and the next team is up.`
          : `The admin called it: you weren't at ${machine?.name ?? 'the machine'} for your turn, so you're off the line.`}{' '}
        Want to play it? Sign up again at the back.
      </Typography>
      <Box sx={{ display: 'flex', gap: 1, mt: 2 }}>
        <Box sx={{ flex: 1, p: 1.25, borderRadius: 2, bgcolor: 'rgba(255,255,153,0.06)', textAlign: 'center' }}>
          <Typography sx={{ fontSize: '0.8rem', opacity: 0.8 }}>Tonight</Typography>
          <Typography sx={{ fontWeight: 700, fontSize: '1.4rem' }}>{counts.tonight}</Typography>
        </Box>
        <Box sx={{ flex: 1, p: 1.25, borderRadius: 2, bgcolor: 'rgba(255,255,153,0.06)', textAlign: 'center' }}>
          <Typography sx={{ fontSize: '0.8rem', opacity: 0.8 }}>This season</Typography>
          <Typography sx={{ fontWeight: 700, fontSize: '1.4rem', color: counts.season >= FORFEIT_LIMIT ? colors.coral : undefined }}>{counts.season} of {FORFEIT_LIMIT}</Typography>
        </Box>
      </Box>
      <Typography variant="body2" sx={{ mt: 1.5, opacity: 0.85 }}>
        {counts.season >= FORFEIT_LIMIT ? `That's ${counts.season} forfeits this season. The league will decide a penalty.` : `${FORFEIT_LIMIT} forfeits in a season brings a penalty.`}
      </Typography>
      <Button fullWidth size="large" variant="contained" onClick={() => { done(); navigate(`/lines/join/${f.machineId}`); }} sx={{ mt: 2.5, minHeight: 48, bgcolor: colors.lime, color: colors.black, fontWeight: 700, '&:hover': { bgcolor: colors.lime } }}>
        Sign up again
      </Button>
      <Button fullWidth onClick={done} sx={{ mt: 1, color: colors.paleYellow }}>OK</Button>
    </Dialog>
  );
}

/** Small notes for an admin, top right, gone after a few seconds. Only what happened while open. */
function AdminBlips() {
  const league = useLeague();
  const muted = useBlipsMuted();
  const opened = useRef(Date.now());
  const [gone, setGone] = useState<string[]>([]);
  // Only the small things are quick notes. Check-ins and forfeits get a pop-up (below).
  const fresh = (league.lineEvents ?? []).filter((e) => e.kind === 'started' && e.real > opened.current && !gone.includes(e.id)).slice(0, 3);

  useEffect(() => {
    if (fresh.length === 0) return;
    const timers = fresh.map((e) => window.setTimeout(() => setGone((g) => [...g, e.id]), 4500));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [fresh.map((e) => e.id).join()]);

  if (muted || fresh.length === 0) return null;
  const teamName = (id: string) => league.teams.find((t) => t.teamId === id)?.teamName ?? 'A team';
  const machineName = (id: string) => league.machines.find((m) => m.machineId === id)?.name ?? 'a machine';

  return (
    <Box aria-live="polite" sx={{ position: 'fixed', top: 'calc(env(safe-area-inset-top) + 64px)', right: 12, zIndex: 1280, display: 'grid', gap: 0.75, maxWidth: 300 }}>
      {fresh.map((e) => (
        <Box key={e.id} sx={{ display: 'flex', alignItems: 'center', gap: 1, pl: 1.5, pr: 0.5, py: 0.5, borderRadius: 99, bgcolor: colors.black, color: colors.paleYellow, border: `1px solid ${e.kind === 'started' ? colors.lime : colors.coral}`, boxShadow: '0 4px 14px rgba(0,0,0,0.35)', fontSize: '0.9rem' }}>
          <Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, bgcolor: e.kind === 'started' ? colors.lime : colors.coral }} />
          <Box component="span" sx={{ flex: 1, minWidth: 0 }}>
            <b>{teamName(e.teamId)}</b> {e.kind === 'started' ? 'started on' : 'forfeited on'} {machineName(e.machineId)}
          </Box>
          <Button size="small" onClick={() => setBlipsMuted(true)} sx={{ color: colors.sand, minWidth: 0, px: 0.75, fontSize: '0.75rem' }}>Mute</Button>
          <IconButton size="small" aria-label="Dismiss" onClick={() => setGone((g) => [...g, e.id])} sx={{ color: colors.sand }}><CloseIcon fontSize="small" /></IconButton>
        </Box>
      ))}
    </Box>
  );
}

/**
 * A team tapped "I'm here": a pop-up for the admin, oldest first, with Confirm and Not here.
 * "Later" hides that one request until the team taps again; the Check In page still lists it.
 */
function AdminCheckInAlert() {
  const league = useLeague();
  const dispatch = useAppDispatch();
  const [later, setLater] = useState<string[]>([]);
  const requests = Object.entries(league.checkInRequests ?? {})
    .filter(([teamId, at]) => !league.checkIns[teamId] && !later.includes(`${teamId}@${at}`))
    .sort((a, b) => (a[1] < b[1] ? -1 : 1));
  const first = requests[0];
  if (!first) return null;
  const [teamId, at] = first;
  const t = league.teams.find((x) => x.teamId === teamId);
  if (!t) return null;
  const subs = league.pendingSubs?.[teamId] ?? [];

  return (
    <Dialog open onClose={() => undefined} aria-labelledby="sfi-checkin-title" slotProps={{ paper: { sx: { m: 2, p: 3, bgcolor: colors.card, color: colors.paleYellow, border: `3px solid ${colors.lime}`, borderRadius: 3, maxWidth: 420, width: '100%' } } }}>
      <Typography sx={{ fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', fontSize: '0.8rem', opacity: 0.8 }}>
        Check-in{requests.length > 1 ? ` · ${requests.length} waiting` : ''}
      </Typography>
      <Typography id="sfi-checkin-title" variant="h2" component="h2" sx={{ color: colors.lime, mt: 0.5 }}>{t.teamName}</Typography>
      <Typography sx={{ mt: 1, lineHeight: 1.5 }}>
        {t.players.filter(Boolean).join(' and ')} tapped "I'm here" at {clock(at)}. Confirm once you see them.
      </Typography>
      {subs.map((sub) => (
        <Box key={sub.outPlayer} sx={{ mt: 1.5, p: 1.25, borderRadius: 2, bgcolor: 'rgba(255,255,153,0.08)' }}>
          <Typography sx={{ fontWeight: 700 }}>Sub tonight: {sub.subName} in for {t.players[sub.outPlayer]}</Typography>
          <Typography variant="body2" sx={{ opacity: 0.85 }}>That is {t.players[sub.outPlayer]}'s one sub this season. Check {sub.subName} is not in the league.</Typography>
        </Box>
      ))}
      <Button fullWidth size="large" variant="contained" onClick={() => { dispatch(sample.checkIn(teamId)); dispatch(showToast(`Checked in ${t.teamName}`)); }} sx={{ mt: 2.5, minHeight: 52, bgcolor: colors.lime, color: colors.black, fontWeight: 700, '&:hover': { bgcolor: colors.lime } }}>
        Confirm {t.teamName}
      </Button>
      <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
        <Button fullWidth onClick={() => { dispatch(sample.declineCheckIn(teamId)); dispatch(showToast(`${t.teamName} can tap "I'm here" again when they arrive`)); }} sx={{ color: colors.coral }}>
          Not here
        </Button>
        <Button fullWidth onClick={() => setLater((l) => [...l, `${teamId}@${at}`])} sx={{ color: colors.paleYellow }}>
          Later
        </Button>
      </Box>
    </Dialog>
  );
}

/** A forfeit while the admin has the app open: a pop-up, so it is not missed. */
function AdminForfeitAlert() {
  const league = useLeague();
  const opened = useRef(Date.now());
  const [seen, setSeen] = useState<string[]>([]);
  const e = (league.lineEvents ?? []).filter((x) => x.kind === 'forfeit' && x.real > opened.current && !seen.includes(x.id)).pop();
  if (!e) return null;
  const t = league.teams.find((x) => x.teamId === e.teamId);
  const m = league.machines.find((x) => x.machineId === e.machineId);
  const dispatch = useAppDispatch();
  const f = [...(league.forfeits ?? [])].reverse().find((x) => x.teamId === e.teamId && x.machineId === e.machineId);
  const counts = forfeitCounts(league, e.teamId);
  const over = counts.season >= FORFEIT_LIMIT;
  // One forgiveness per team per night: a foul ball.
  const canForgive = !!f && !f.forgiven && !forgivenTonight(league, e.teamId);
  const done = () => setSeen((x) => [...x, e.id]);

  return (
    <Dialog open onClose={() => undefined} aria-labelledby="sfi-forfeit-admin" slotProps={{ paper: { sx: { m: 2, p: 3, bgcolor: colors.card, color: colors.paleYellow, border: `3px solid ${colors.coral}`, borderRadius: 3, maxWidth: 420, width: '100%' } } }}>
      <Typography sx={{ fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', fontSize: '0.8rem', opacity: 0.8 }}>Turn forfeited</Typography>
      <Typography id="sfi-forfeit-admin" variant="h2" component="h2" sx={{ color: colors.coral, mt: 0.5 }}>{t?.teamName ?? 'A team'}</Typography>
      <Typography sx={{ mt: 1, lineHeight: 1.5 }}>
        {f?.by === 'admin' ? 'Forfeited by an admin' : "Didn't start within 5 minutes"} on {m?.name ?? 'a machine'}. They're off the line and the next team is up.
      </Typography>
      <Typography sx={{ mt: 1.5, fontWeight: 700, color: over ? colors.coral : undefined }}>
        Forfeits: {counts.tonight} tonight, {counts.season} this season{over ? `. That's ${FORFEIT_LIMIT} or more: penalty to decide.` : ''}
      </Typography>
      {f?.forgiven ? (
        <Typography sx={{ mt: 1, color: colors.lime, fontWeight: 700 }}>Forgiven: this one doesn't count toward the {FORFEIT_LIMIT}.</Typography>
      ) : !canForgive ? (
        <Typography variant="body2" sx={{ mt: 1, opacity: 0.85 }}>They've already used tonight's forgiveness.</Typography>
      ) : (
        <Typography variant="body2" sx={{ mt: 1, opacity: 0.85 }}>Each team gets one forgiveness a night, like a foul ball: a forgiven forfeit doesn't count toward the {FORFEIT_LIMIT}. They stay off the line either way.</Typography>
      )}
      {canForgive && (
        <Button fullWidth size="large" variant="contained" onClick={() => { dispatch(sample.forgiveForfeit(f!.id)); dispatch(showToast(`Forgiven. ${t?.teamName ?? 'The team'} used their one forgiveness tonight.`)); done(); }} sx={{ mt: 2.5, minHeight: 48, bgcolor: colors.lime, color: colors.black, fontWeight: 700, '&:hover': { bgcolor: colors.lime } }}>
          Forgive
        </Button>
      )}
      <Button fullWidth size="large" variant={canForgive ? 'text' : 'contained'} onClick={done} sx={{ mt: canForgive ? 1 : 2.5, minHeight: 48, fontWeight: 700, ...(canForgive ? { color: colors.paleYellow } : { bgcolor: colors.coral, color: colors.black, '&:hover': { bgcolor: colors.coral } }) }}>
        Got it
      </Button>
    </Dialog>
  );
}

/** The team's side of a forgiveness: a pop-up saying it doesn't count, and that tonight's is used. */
function TeamForgiven({ teamId }: { teamId: string }) {
  const league = useLeague();
  const dispatch = useAppDispatch();
  // Wait until the team has seen the forfeit itself.
  const f = (league.forfeits ?? []).find((x) => x.teamId === teamId && x.forgiven && x.seen && !x.forgivenSeen);
  if (!f) return null;
  const machine = league.machines.find((m) => m.machineId === f.machineId);
  const counts = forfeitCounts(league, teamId);
  return (
    <Dialog open onClose={() => undefined} aria-labelledby="sfi-forgiven-title" slotProps={{ paper: { sx: { m: 2, p: 3, textAlign: 'center', bgcolor: colors.card, color: colors.paleYellow, border: `3px solid ${colors.lime}`, borderRadius: 3, maxWidth: 420 } } }}>
      <Typography sx={{ fontSize: '2.5rem', lineHeight: 1 }} aria-hidden>⚾</Typography>
      <Typography id="sfi-forgiven-title" variant="h2" component="h2" sx={{ color: colors.lime, mt: 1 }}>Foul ball. You're forgiven</Typography>
      <Typography sx={{ mt: 1.5, lineHeight: 1.5 }}>
        The league admin forgave your forfeit on {machine?.name ?? 'the machine'}. It doesn't count toward the {FORFEIT_LIMIT} for the season.
      </Typography>
      <Typography sx={{ mt: 1, fontWeight: 700 }}>That was your one forgiveness tonight.</Typography>
      <Typography variant="body2" sx={{ mt: 1, opacity: 0.85 }}>
        Forfeits this season: {counts.season} of {FORFEIT_LIMIT}. You're still off the line; sign up again to play {machine?.name ?? 'it'}.
      </Typography>
      <Button fullWidth size="large" variant="contained" onClick={() => dispatch(sample.forgivenSeen(f.id))} sx={{ mt: 2.5, minHeight: 48, bgcolor: colors.lime, color: colors.black, fontWeight: 700, '&:hover': { bgcolor: colors.lime } }}>
        Thanks
      </Button>
    </Dialog>
  );
}

/**
 * No-shows, for the team: a pop-up the next time it opens the app after a night it missed, and a
 * bigger one when a third no-show puts it out of the running.
 */
function TeamNoShow({ teamId }: { teamId: string }) {
  const league = useLeague();
  const dispatch = useAppDispatch();
  const t = league.teams.find((x) => x.teamId === teamId);
  const n = (league.noShows ?? []).find((x) => x.teamId === teamId && !x.seen && !x.excused);
  if (!t) return null;
  const count = noShowCount(league, teamId);
  const paper = (color: string) => ({ paper: { sx: { m: 2, p: 3, bgcolor: colors.card, color: colors.paleYellow, border: `3px solid ${color}`, borderRadius: 3, maxWidth: 420 } } });

  if (n) {
    const left = NO_SHOW_LIMIT - count;
    return (
      <Dialog open onClose={() => undefined} aria-labelledby="sfi-noshow-title" slotProps={paper(colors.coral)}>
        <Typography sx={{ fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', fontSize: '0.8rem', opacity: 0.8 }}>No-show</Typography>
        <Typography id="sfi-noshow-title" variant="h2" component="h2" sx={{ color: colors.coral, mt: 0.5 }}>We missed you in week {n.week}</Typography>
        <Typography sx={{ mt: 1.5, lineHeight: 1.5 }}>
          You weren't checked in when the night closed, so it counts as a no-show. Only one of you there (with your sub already used) counts the same way.
        </Typography>
        <Typography sx={{ mt: 1.5, fontWeight: 700, color: left <= 0 ? colors.coral : undefined }}>
          No-shows this season: {count} of {NO_SHOW_LIMIT} allowed.
        </Typography>
        <Typography variant="body2" sx={{ mt: 0.5, opacity: 0.85 }}>
          {count > NO_SHOW_LIMIT
            ? "That was one too many."
            : left === 0
              ? 'One more and you are out of the running. Each of you still has a sub if you haven\'t used it.'
              : 'Partner can\'t make it next time? Each of you can be subbed out once a season.'}
        </Typography>
        <Button fullWidth size="large" variant="contained" onClick={() => dispatch(sample.noShowSeen(n.id))} sx={{ mt: 2.5, minHeight: 48, bgcolor: colors.coral, color: colors.black, fontWeight: 700, '&:hover': { bgcolor: colors.coral } }}>
          Got it
        </Button>
      </Dialog>
    );
  }

  if (t.eliminated && !t.eliminated.seen) {
    return (
      <Dialog open onClose={() => undefined} aria-labelledby="sfi-out-title" slotProps={paper(colors.coral)}>
        <Typography id="sfi-out-title" variant="h2" component="h2" sx={{ color: colors.coral }}>Out of the running</Typography>
        <Typography sx={{ mt: 1.5, lineHeight: 1.5 }}>
          That was your third no-show this season. You keep the points you earned up to week {t.eliminated.week}, and you're still welcome to come and play for fun, but nothing from here on counts and you can't make the finals or win season prizes.
        </Typography>
        <Typography variant="body2" sx={{ mt: 1, opacity: 0.85 }}>Was there a good reason? Talk to the league admin; they can bring you back.</Typography>
        <Button fullWidth size="large" variant="contained" onClick={() => dispatch(sample.eliminatedSeen(teamId))} sx={{ mt: 2.5, minHeight: 48, bgcolor: colors.coral, color: colors.black, fontWeight: 700, '&:hover': { bgcolor: colors.coral } }}>
          OK
        </Button>
      </Dialog>
    );
  }
  return null;
}
