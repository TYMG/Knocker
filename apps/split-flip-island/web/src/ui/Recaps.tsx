// The weekly recaps (Matt, Nov 3): the public season recap and the private team recap, and the
// pop-up that shows them the first time a team opens the app after a night ends.
import { useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import ShareButton from './ShareButton';
import { revealDue } from './BonusReveal';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { seasonRecap, teamRecap, recapWeeks, type SeasonRecap, type TeamRecap } from '../../../shared/league/recaps';
import { useLeague, useLiveOn, useMe } from '../hooks';
import { nightStatus, shortScore } from '../sample/league';
import { longDate, ordinal } from '../sample/time';
import { groupBadges } from './BadgeList';
import { Mascot } from '../pages/LoveDr';
import Tag from './Tag';

const pts = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Box sx={{ mt: 1.5 }}>
      <Typography variant="overline" color="textSecondary" component="h4" sx={{ lineHeight: 1.6 }}>{title}</Typography>
      {children}
    </Box>
  );
}

/** One week's public recap. */
export function SeasonRecapCard({ r }: { r: SeasonRecap }) {
  return (
    <Card sx={{ p: 2 }} id={`week-${r.week}`} data-testid="season-recap">
      <Typography variant="h4" component="h3">Week {r.week}</Typography>
      <Typography color="textSecondary">{longDate(r.date)} · {r.teams} teams · {r.games} games</Typography>
      {r.podium[0] && (
        <Box sx={{ mt: 1 }}>
          <ShareButton kicker={`Week ${r.week} recap`} title={r.podium[0].team.teamName}
            lines={[`Top of the night, ${pts(r.podium[0].points)}`, r.highs.length ? `${r.highs.length} new season ${r.highs.length === 1 ? 'high' : 'highs'}` : `${r.games} games played`]}
            photo={r.podium[0].team.photo} name={`recap-week-${r.week}`} />
        </Box>
      )}
      {r.podium.length > 0 && (
        <Part title="Top of the night">
          {r.podium.map((p) => <Typography key={p.team.teamId}><b>{ordinal(p.rank)}</b> {p.team.teamName}, {pts(p.points)}</Typography>)}
        </Part>
      )}
      {r.highs.length > 0 && (
        <Part title="New season highs">
          {r.highs.map((h) => <Typography key={h.machine.machineId}><b>{h.machine.name}:</b> {h.team.teamName}, {h.score.score.toLocaleString('en-US')}</Typography>)}
        </Part>
      )}
      {r.machines.length > 0 && (
        <Part title="Best on each machine">
          {r.machines.map((m) => <Typography key={m.machine.machineId}>{m.machine.name}: {m.top.team.teamName}, {shortScore(m.top.best.score)} <Box component="span" sx={{ color: 'text.secondary' }}>({m.games} games)</Box></Typography>)}
        </Part>
      )}
      {r.challenges.length > 0 && (
        <Part title="Challenges">
          {r.challenges.map((c) => {
            const w = c.challenge.winnerTeamId;
            const winner = w === c.from.teamId ? c.from : c.to, loser = w === c.from.teamId ? c.to : c.from;
            return <Typography key={c.challenge.id}>{w ? `${winner.teamName} beat ${loser.teamName} on ${c.machine.name} for ${pts(c.challenge.stake)}` : `${c.from.teamName} and ${c.to.teamName} tied on ${c.machine.name}`}</Typography>;
          })}
        </Part>
      )}
      {r.movers.length > 0 && (
        <Part title="On the move">
          {r.movers.map((m) => <Typography key={m.team.teamId}>{m.team.teamName}: {ordinal(m.from)} to {ordinal(m.to)}</Typography>)}
        </Part>
      )}
      {r.badges.length > 0 && (
        <Part title="Badges earned">
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
            {r.badges.map((b) => <Tag key={`${b.team.teamId}-${b.badge.id}`} tone="good">{b.team.teamName}: {b.badge.name}</Tag>)}
          </Box>
        </Part>
      )}
      <Part title="The season after it">
        {r.leaders.map((l) => <Typography key={l.team.teamId}><b>{ordinal(l.rank)}</b> {l.team.teamName}, {pts(l.points)}</Typography>)}
      </Part>
    </Card>
  );
}

/** One week's private recap for a team, ending with the Love Dr.'s note. */
export function TeamRecapCard({ r, teamName, share }: { r: TeamRecap; teamName?: string; /** Your team: a Share card for the week. */ share?: { teamName: string; photo?: string } }) {
  const move = r.season?.change === undefined || r.season.change === 0 ? '' : r.season.change > 0 ? `, up ${r.season.change}` : `, down ${-r.season.change}`;
  return (
    <Box data-testid="team-recap">
      {teamName && <Typography variant="overline" color="textSecondary">{teamName}</Typography>}
      <Typography sx={{ fontWeight: 700 }}>
        {r.night ? `${ordinal(r.night.rank)} of ${r.night.of} with ${pts(r.night.points)}, ${r.night.games} games.` : "You didn't play this night."}
        {r.season ? ` ${ordinal(r.season.rank)} in the season${move}.` : ''}
      </Typography>
      {share && r.night && (
        <Box sx={{ mt: 1 }}>
          <ShareButton kicker={`Week ${r.week}`} title={share.teamName}
            lines={[`${ordinal(r.night.rank)} of ${r.night.of} tonight, ${pts(r.night.points)}`, r.season ? `${ordinal(r.season.rank)} in the season` : `${r.night.games} games`]}
            photo={share.photo} name={`week-${r.week}-${share.teamName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`} />
        </Box>
      )}
      {r.machines.length > 0 && (
        <Part title="Your machines">
          {r.machines.map((m) => <Typography key={m.machine.machineId}>{m.machine.name}: {ordinal(m.rank)}, best {shortScore(m.best.score)} ({m.games} {m.games === 1 ? 'game' : 'games'})</Typography>)}
        </Part>
      )}
      {r.challenges.length > 0 && (
        <Part title="Challenges">
          {r.challenges.map((c) => <Typography key={c.challenge.id}>{c.result === 'won' ? 'Beat' : c.result === 'lost' ? 'Lost to' : 'Tied'} {c.other.teamName} on {c.machine.name}{c.result === 'tied' ? '' : `, ${c.result === 'won' ? '+' : '−'}${pts(c.challenge.stake)}`}</Typography>)}
        </Part>
      )}
      {r.badges.length > 0 && (
        <Part title="Badges you earned">
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
            {groupBadges(r.badges).map((g) => <Tag key={g.badge.name} tone="good">{g.badge.name}{g.details.length > 1 ? ` ×${g.details.length}` : ''}</Tag>)}
          </Box>
        </Part>
      )}
      {r.dr && (
        <Card variant="outlined" sx={{ p: 1.5, mt: 2 }}>
          <Stack direction="row" spacing={1.25} sx={{ alignItems: 'flex-start' }}>
            <Mascot size={40} />
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="overline" color="textSecondary" sx={{ lineHeight: 1.4 }}>The Love Dr.</Typography>
              {r.dr.earned.map((e) => <Typography key={e.phrase}><b>{e.phrase}.</b> {e.text}</Typography>)}
              {r.dr.worst && <Typography>{r.dr.worst}</Typography>}
              <Typography sx={{ fontWeight: 700, mt: 0.5 }}>{r.dr.next}</Typography>
            </Box>
          </Stack>
        </Card>
      )}
    </Box>
  );
}

/** Every week's team recap, newest first, on team home's Season tab. */
export function TeamRecapList({ teamId }: { teamId: string }) {
  const league = useLeague();
  const recaps = useMemo(() => recapWeeks(league).map((w) => teamRecap(league, teamId, w)).filter((r): r is TeamRecap => !!r), [league, teamId]);
  const [open, setOpen] = useState<number | null>(recaps[0]?.week ?? null);
  const team = league.teams.find((t) => t.teamId === teamId);
  if (recaps.length === 0) return null;
  return (
    <Box component="section" aria-labelledby="team-recaps">
      <Typography variant="h3" component="h2" id="team-recaps" sx={{ mb: 0.5 }}>Your weekly recaps</Typography>
      <Typography variant="body2" color="textSecondary" sx={{ mb: 1.5 }}>Only your team sees these.</Typography>
      <Stack spacing={1}>
        {recaps.map((r) => (
          <Card key={r.week} sx={{ p: 0 }}>
            <Button fullWidth onClick={() => setOpen(open === r.week ? null : r.week)} aria-expanded={open === r.week}
              sx={{ justifyContent: 'space-between', px: 2, py: 1.25, textTransform: 'none', color: 'text.primary' }}>
              <span><b>Week {r.week}</b> · {r.night ? `${ordinal(r.night.rank)} that night` : 'Did not play'}</span>
              <span aria-hidden>{open === r.week ? '−' : '+'}</span>
            </Button>
            {open === r.week && <Box sx={{ px: 2, pb: 2 }}><TeamRecapCard r={r} share={team && { teamName: team.teamName, photo: team.photo }} /></Box>}
          </Card>
        ))}
      </Stack>
    </Box>
  );
}

const seenKey = (who: string, week: number) => `sfi-recap-seen:${who}:${week}`;

/**
 * The pop-up the first time someone opens the app after a night ends, until the next night opens
 * (live league only).
 * A team sees its own recap with a link to the season recap; an admin with no team sees the
 * season recap.
 */
export function RecapPopup() {
  const league = useLeague();
  const me = useMe();
  // The live league only: the sample is a frozen demo that people close and reopen nights in.
  const liveOn = useLiveOn();
  const night = nightStatus(league);
  const week = recapWeeks(league)[0];
  const teamId = me.isTeam && me.team.status === 'approved' ? me.team.teamId : undefined;
  const who = teamId ?? (me.isAdmin ? 'admin' : undefined);
  const [closed, setClosed] = useState(false);
  const due = useMemo(() => {
    if (!liveOn || !who || week === undefined || night.open || league.outsider) return false;
    // At season end the bonus stars reveal comes first; the recap waits for the next visit.
    if (revealDue(league, liveOn)) return false;
    try { return !localStorage.getItem(seenKey(who, week)); } catch { return false; }
  }, [liveOn, who, week, night.open, league.outsider]);
  const team = useMemo(() => (due && teamId && week !== undefined ? teamRecap(league, teamId, week) : undefined), [due, teamId, week, league]);
  const pub = useMemo(() => (due && !teamId && week !== undefined ? seasonRecap(league, week) : undefined), [due, teamId, week, league]);
  if (!due || closed || (!team && !pub) || week === undefined || !who) return null;
  const close = () => {
    try { localStorage.setItem(seenKey(who, week), '1'); } catch { /* private mode */ }
    setClosed(true);
  };
  return (
    <Dialog open onClose={close} fullWidth maxWidth="sm" aria-labelledby="recap-title" scroll="paper">
      <DialogTitle id="recap-title">Week {week} recap</DialogTitle>
      <DialogContent dividers>
        {team ? <TeamRecapCard r={team} /> : pub && <SeasonRecapCard r={pub} />}
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.5, justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
        <Link component={RouterLink} to={`/standings/season#week-${week}`} onClick={close} sx={{ fontWeight: 700 }}>The whole league's week</Link>
        <Button variant="contained" onClick={close}>Got it</Button>
      </DialogActions>
    </Dialog>
  );
}

/** The latest week's recap, for the team's Tonight tab (Matt, Nov 5); older ones are on Recaps. */
export function LatestRecap({ teamId }: { teamId: string }) {
  const league = useLeague();
  const week = recapWeeks(league)[0];
  const r = useMemo(() => (week === undefined ? undefined : teamRecap(league, teamId, week)), [league, teamId, week]);
  const team = league.teams.find((t) => t.teamId === teamId);
  if (!r) return null;
  return (
    <Box component="section" aria-labelledby="latest-recap">
      <Typography variant="h3" component="h2" id="latest-recap" sx={{ mb: 1 }}>Week {r.week} recap</Typography>
      <Card sx={{ p: 2 }}>
        <TeamRecapCard r={r} share={team && { teamName: team.teamName, photo: team.photo }} />
      </Card>
    </Box>
  );
}
