// The bonus stars reveal (Matt, Nov 4, "like bonus stars in Mario Party"): when the season's last
// night ends, each season-end bonus is revealed one at a time (Social Media Master, The Grinders,
// High Score Champion, then Challenge Champion), and then the final standings.
//   Phones: once, the first time the app is opened after the season ends (live league), as a
//           full-screen card with Next. "Watch the reveal" on Standings > Season plays it again.
//   Bar TV: plays by itself when the last night closes, 7 seconds a card. /tv?reveal shows it.
// Calm mode (Effects off) shows the same cards without the movement.
import { useEffect, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import { keyframes } from '@mui/material/styles';
import {
  CHALLENGE_CHAMPION_BONUS, GRINDERS_BONUS, HIGH_SCORE_CHAMPION_BONUS, SOCIAL_MEDIA_MASTER_BONUS,
  challengeChampions, challengeRace, gamesRace, highScoreRace, raceLeaders, scoringOf, season, seasonOver, socialOf, socialRace
} from '../sample/league';
import type { SampleState, STeam } from '../sample/types';
import { colors } from '../theme';
import { useCalm, useLeague, useLiveOn } from '../hooks';
import { celebrate } from './celebrate';

export interface RevealStar { kind: 'star'; name: string; points: number; how: string; winners: STeam[] }
export interface RevealFinal { kind: 'final'; top: { team: STeam; rank: number; points: number }[]; /** False in a preview before the season ends. */ over: boolean }
export type RevealStep = RevealStar | RevealFinal;

/** The cards, smallest prize first and the final standings last. */
export function revealSteps(s: SampleState): RevealStep[] {
  const highs = highScoreRace(s), games = gamesRace(s), social = socialRace(s), cr = challengeRace(s)[0];
  const stars: RevealStar[] = [
    { kind: 'star', name: 'Social Media Master', points: SOCIAL_MEDIA_MASTER_BONUS, how: `Most ${socialOf(s).handle || 'league'} posts${social[0] ? `: ${social[0].count}` : ''}`, winners: raceLeaders(social).map((r) => r.team) },
    { kind: 'star', name: 'The Grinders', points: GRINDERS_BONUS, how: games[0] ? `Most games: ${games[0].count}` : 'Most games', winners: raceLeaders(games).map((r) => r.team) },
    { kind: 'star', name: 'High Score Champion', points: HIGH_SCORE_CHAMPION_BONUS, how: highs[0] ? `Most season highs: ${highs[0].count}` : 'Most season highs', winners: raceLeaders(highs).map((r) => r.team) },
    { kind: 'star', name: 'Challenge Champion', points: CHALLENGE_CHAMPION_BONUS, how: cr ? `Most challenges won: ${cr.wins}` : 'Most challenges won', winners: challengeChampions(s).map((r) => r.team) }
  ];
  const rows = season(s)[scoringOf(s)].filter((r) => r.rank <= 3).slice(0, 5);
  return [...stars.filter((x) => x.winners.length > 0), { kind: 'final', over: seasonOver(s), top: rows.map((r) => ({ team: r.team, rank: r.rank, points: r.points })) }];
}

const spin = keyframes({ '0%': { transform: 'scale(0) rotate(-180deg)', opacity: 0 }, '55%': { transform: 'scale(1.25) rotate(20deg)', opacity: 1 }, '100%': { transform: 'scale(1) rotate(0)', opacity: 1 } });
const rise = keyframes({ '0%': { transform: 'translateY(30px)', opacity: 0 }, '100%': { transform: 'translateY(0)', opacity: 1 } });
const display = "'Bungee', Impact, sans-serif";

function Star({ calm, size }: { calm: boolean; size: string }) {
  const pts = Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 19 : 48, a = -Math.PI / 2 + (i / 10) * Math.PI * 2; return `${50 + r * Math.cos(a)},${50 + r * Math.sin(a)}`; }).join(' ');
  return (
    <Box component="svg" viewBox="0 0 100 100" aria-hidden sx={{ width: size, height: size, display: 'block', mx: 'auto', filter: `drop-shadow(0 0 18px ${colors.lime})`, animation: calm ? undefined : `${spin} 1100ms cubic-bezier(.2,.9,.3,1.3) both` }}>
      <polygon points={pts} fill={colors.lime} stroke="#000" strokeWidth="3" strokeLinejoin="round" />
      <circle cx="40" cy="45" r="4" fill="#000" /><circle cx="60" cy="45" r="4" fill="#000" />
    </Box>
  );
}

const later = (calm: boolean, ms: number) => (calm ? undefined : `${rise} 600ms ease-out ${ms}ms both`);

/** One card. `big` is the bar TV (sizes follow the screen). */
export function RevealCard({ step, big = false }: { step: RevealStep; big?: boolean }) {
  const calm = useCalm();
  const u = (n: number) => (big ? `calc(var(--u, 1vh) * ${n})` : `${n * 6}px`);
  const photo = (t: STeam, n: number) => <Box component="img" src={t.photo} alt="" sx={{ width: u(n), height: u(n), borderRadius: '50%', objectFit: 'cover', border: `3px solid ${colors.lime}`, display: 'block', mx: 'auto' }} />;
  const title = (text: string, color: string, n: number) => <Box sx={{ fontFamily: display, fontSize: u(n), lineHeight: 1.05, color, textAlign: 'center', textTransform: 'uppercase' }}>{text}</Box>;
  if (step.kind === 'star') {
    return (
      <Box data-testid="reveal-card" sx={{ textAlign: 'center', color: colors.paleYellow }}>
        {title('Bonus star', colors.coral, 3.2)}
        <Box sx={{ my: u(1.5) }}><Star calm={calm} size={u(16)} /></Box>
        {title(step.name, colors.paleYellow, 5)}
        <Box sx={{ fontWeight: 700, fontSize: u(2.6), mt: u(0.75) }}>{step.how}. +{step.points} points.</Box>
        <Box sx={{ animation: later(calm, 1800), mt: u(3) }}>
          <Box sx={{ fontSize: u(2.4), fontWeight: 700, mb: u(1) }}>And the star goes to…</Box>
          <Box sx={{ display: 'flex', justifyContent: 'center', gap: u(3), flexWrap: 'wrap' }}>
            {step.winners.map((t) => <Box key={t.teamId}>{photo(t, 12)}<Box sx={{ mt: u(1) }}>{title(t.teamName, colors.lime, 3.6)}</Box></Box>)}
          </Box>
        </Box>
      </Box>
    );
  }
  return (
    <Box data-testid="reveal-card" sx={{ textAlign: 'center', color: colors.paleYellow }}>
      {title(step.over ? 'Final standings' : 'If it ended now', colors.coral, 4.5)}
      <Box sx={{ fontWeight: 700, fontSize: u(2.4), mb: u(3) }}>{step.over ? 'With every bonus star counted' : 'The standings so far. Bonus stars are added when the season ends.'}</Box>
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'flex-end', gap: u(2.5) }}>
        {[1, 0, 2].map((i) => step.top[i]).filter(Boolean).map((r) => (
          <Box key={r!.team.teamId} sx={{ animation: later(calm, 500 + (3 - r!.rank) * 600), width: u(16) }}>
            {photo(r!.team, r!.rank === 1 ? 14 : 10)}
            <Box sx={{ mt: u(1) }}>{title(r!.team.teamName, r!.rank === 1 ? colors.lime : colors.paleYellow, r!.rank === 1 ? 3.2 : 2.4)}</Box>
            <Box sx={{ fontWeight: 700, fontSize: u(2.2) }}>{r!.points} pts</Box>
            <Box sx={{ mt: u(1), height: u(r!.rank === 1 ? 14 : r!.rank === 2 ? 10 : 7), bgcolor: r!.rank === 1 ? colors.lime : colors.coral, color: '#000', fontFamily: display, fontSize: u(4), display: 'grid', placeItems: 'center', borderRadius: `${u(1)} ${u(1)} 0 0` }}>{r!.rank}</Box>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

/** The phone version: a full-screen card with Next. */
export function BonusRevealDialog({ steps, onClose }: { steps: RevealStep[]; onClose: () => void }) {
  const [i, setI] = useState(0);
  const step = steps[i];
  useEffect(() => { if (step?.kind === 'final') celebrate('first'); }, [step]);
  if (!step) return null;
  const last = i === steps.length - 1;
  return (
    <Dialog open fullScreen onClose={onClose} aria-labelledby="bonus-reveal-title" slotProps={{ paper: { sx: { bgcolor: colors.black, display: 'grid', placeItems: 'center', p: 2 } } }}>
      <Box component="h2" id="bonus-reveal-title" sx={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', m: 0 }}>Bonus stars reveal</Box>
      <Box key={i} sx={{ width: '100%', maxWidth: 520 }}>
        <RevealCard step={step} />
        <Box sx={{ display: 'flex', gap: 1, justifyContent: 'center', mt: 4 }}>
          <Button variant="contained" color="secondary" size="large" onClick={() => (last ? onClose() : setI(i + 1))}>{last ? 'Done' : 'Next'}</Button>
          {!last && <Button size="large" onClick={onClose} sx={{ color: colors.paleYellow }}>Skip</Button>}
        </Box>
        <Box sx={{ textAlign: 'center', color: colors.paleYellow, opacity: 0.7, mt: 1.5, fontSize: 14 }}>{i + 1} of {steps.length}</Box>
      </Box>
    </Dialog>
  );
}

const seenKey = (s: SampleState) => `sfi-bonus-reveal:${s.weeks[0]?.date ?? 'season'}`;

/** Once a season, after the last night ends (live league). Until then the recap pop-up waits. */
export function revealDue(s: SampleState, liveOn: boolean): boolean {
  if (!liveOn || !seasonOver(s) || s.outsider) return false;
  try { return !localStorage.getItem(seenKey(s)); } catch { return false; }
}

export function BonusRevealPopup() {
  const league = useLeague();
  const liveOn = useLiveOn();
  const [closed, setClosed] = useState(false);
  const due = useMemo(() => revealDue(league, liveOn), [league, liveOn]);
  const steps = useMemo(() => (due ? revealSteps(league) : []), [due, league]);
  if (!due || closed || steps.length === 0) return null;
  return <BonusRevealDialog steps={steps} onClose={() => { try { localStorage.setItem(seenKey(league), '1'); } catch { /* private mode */ } setClosed(true); }} />;
}

/** The bar TV: plays when the season's last night closes while it's on, or at /tv?reveal. */
export function TvBonusReveal({ league }: { league: SampleState }) {
  const over = seasonOver(league);
  const [playing, setPlaying] = useState<RevealStep[] | null>(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('reveal') ? revealSteps(league) : null);
  const [wasOver, setWasOver] = useState(over);
  const [i, setI] = useState(0);
  useEffect(() => {
    if (over && !wasOver) { setPlaying(revealSteps(league)); setI(0); }
    setWasOver(over);
  }, [over, wasOver, league]);
  useEffect(() => {
    if (!playing) return;
    const id = window.setTimeout(() => (i + 1 < playing.length ? setI(i + 1) : setPlaying(null)), playing[i]?.kind === 'final' ? 15000 : 7000);
    return () => window.clearTimeout(id);
  }, [playing, i]);
  const step = playing?.[i];
  if (!step) return null;
  return (
    <Box role="alert" aria-live="assertive" data-testid="tv-reveal" key={i} sx={{ position: 'absolute', inset: 0, zIndex: 30, display: 'grid', placeItems: 'center', bgcolor: 'rgba(0,0,0,0.92)' }}>
      <RevealCard step={step} big />
    </Box>
  );
}
