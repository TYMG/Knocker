// The bonus stars (Matt, Nov 3: "like bonus stars in Mario Party"): four season-end prizes, and
// who leads each right now. They're added to the season totals when the last league night ends.
import { useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChallengeChampionRace from './ChallengeChampionRace';
import { DrTipBox } from '../pages/DrParts';
import { bonusTips, type StarName } from '../sample/loveDr';
import type { BonusRaceRow } from '../../../shared/league/league';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useAppDispatch, useLeague, useLiveOn } from '../hooks';
import {
  CHALLENGE_CHAMPION_BONUS, GRINDERS_BONUS, HIGH_SCORE_CHAMPION_BONUS, SOCIAL_MEDIA_MASTER_BONUS,
  challengeChampions, challengeRace, cleanInstagramUrl, currentWeek, gamesRace, highScoreRace, raceLeaders, seasonOver, socialOf, socialRace
} from '../sample/league';
import { sample } from '../sample/slice';
import { showToast } from '../store';
import Section from './Section';
import Tag from './Tag';
import { BonusRevealDialog, revealSteps } from './BonusReveal';

export default function BonusStars({ myTeamId }: { myTeamId?: string }) {
  const league = useLeague();
  const over = seasonOver(league);
  const liveOn = useLiveOn();
  const [revealing, setRevealing] = useState(false);
  const challenge = challengeChampions(league);
  const cr = challengeRace(league)[0];
  const highs = highScoreRace(league), games = gamesRace(league), social = socialRace(league);
  const tips = bonusTips(league, myTeamId);
  const rows = [
    { name: 'Challenge Champion', points: CHALLENGE_CHAMPION_BONUS, how: 'Most challenges won', leaders: challenge.map((r) => r.team), count: cr ? `${cr.wins} won` : '', race: null as BonusRaceRow[] | null, unit: '' },
    { name: 'High Score Champion', points: HIGH_SCORE_CHAMPION_BONUS, how: 'Most season highs held', leaders: raceLeaders(highs).map((r) => r.team), count: highs[0] ? `${highs[0].count} held` : '', race: highs, unit: 'held' },
    { name: 'The Grinders', points: GRINDERS_BONUS, how: 'Most games played', leaders: raceLeaders(games).map((r) => r.team), count: games[0] ? `${games[0].count} games` : '', race: games, unit: 'games' },
    { name: 'Social Media Master', points: SOCIAL_MEDIA_MASTER_BONUS, how: `Most Instagram Collab posts with ${socialOf(league).handle || 'the league'}`, leaders: raceLeaders(social).map((r) => r.team), count: social[0] ? `${social[0].count} posts` : '', race: social, unit: 'posts' }
  ];
  return (
    <Section title="Bonus stars" aside="Season end">
      <Typography color="textSecondary" sx={{ mb: 1.5 }}>
        {over ? 'The season is over. These points are in the season totals.' : 'Four prizes paid when the last league night ends. Teams level at the top all get the points.'}
      </Typography>
      {(over || !liveOn) && (
        <Button variant="outlined" onClick={() => setRevealing(true)} sx={{ mb: 1.5 }}>
          {over ? 'Watch the reveal' : 'Preview the season-end reveal'}
        </Button>
      )}
      {revealing && <BonusRevealDialog steps={revealSteps(league)} onClose={() => setRevealing(false)} />}
      <Typography variant="body2" color="textSecondary" sx={{ mb: 1 }}>Tap a star to see the race.</Typography>
      <Box>
        {rows.map((r) => {
          const mine = !!myTeamId && r.leaders.some((t) => t.teamId === myTeamId);
          return (
            <Accordion key={r.name} disableGutters slotProps={{ transition: { unmountOnExit: true } }} sx={{ ...(mine && { bgcolor: 'action.selected' }) }}>
              <AccordionSummary expandIcon={<ExpandMoreIcon />} aria-controls={`star-${r.name}`}>
                <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    <Typography sx={{ fontWeight: 700, flexGrow: 1 }}>{r.name}</Typography>
                    <Tag tone={over ? 'live' : 'good'}>+{r.points}</Tag>
                  </Box>
                  <Typography variant="body2" color="textSecondary">{r.how}</Typography>
                  <Typography sx={{ mt: 0.5 }}>
                    {r.leaders.length === 0 ? 'Nobody yet.' : `${over ? 'Won by' : 'Leading'}: ${r.leaders.map((t) => (t.teamId === myTeamId ? 'you' : t.teamName)).join(', ')} (${r.count})`}
                  </Typography>
                </Box>
              </AccordionSummary>
              <AccordionDetails id={`star-${r.name}`}>
                {!over && <DrTipBox tip={tips[r.name as StarName]} mine={!!myTeamId} />}
                {r.race ? <RaceList rows={r.race} unit={r.unit} myTeamId={myTeamId} /> : <ChallengeChampionRace myTeamId={myTeamId} bare />}
                {r.name === 'Social Media Master' && myTeamId && !over && <SendPost myTeamId={myTeamId} />}
              </AccordionDetails>
            </Accordion>
          );
        })}
      </Box>
    </Section>
  );
}

/** The race for one star: every team with at least one, most first. */
function RaceList({ rows, unit, myTeamId }: { rows: BonusRaceRow[]; unit: string; myTeamId?: string }) {
  if (rows.length === 0) return <Typography color="textSecondary">Nobody has one yet.</Typography>;
  return (
    <Box component="ol" sx={{ m: 0, pl: 3 }}>
      {rows.slice(0, 10).map((r) => (
        <li key={r.team.teamId}>
          <Typography sx={{ fontWeight: r.team.teamId === myTeamId ? 700 : 400 }}>{r.team.teamName}{r.team.teamId === myTeamId ? ' (you)' : ''}: {r.count} {unit}</Typography>
        </li>
      ))}
    </Box>
  );
}

/** A team sends in its Collab post's link; an admin counts it. One a league night. */
function SendPost({ myTeamId }: { myTeamId: string }) {
  const league = useLeague();
  const dispatch = useAppDispatch();
  const [url, setUrl] = useState('');
  const week = currentWeek(league).week;
  const mine = (league.socialPosts ?? []).filter((p) => p.teamId === myTeamId);
  const thisWeek = mine.find((p) => p.week === week && p.status !== 'turned-down');
  const counted = mine.filter((p) => p.status === 'counted').length;
  const clean = cleanInstagramUrl(url);
  const handle = socialOf(league).handle || 'the league';
  const send = () => {
    if (!clean) return;
    dispatch(sample.submitSocialPost(clean));
    dispatch(showToast('Sent. An admin counts it once the Collab is accepted.'));
    setUrl('');
  };
  return (
    <Box sx={{ mt: 1.5 }}>
      <Typography variant="body2" sx={{ mb: 1 }}>
        Yours: {counted} counted{mine.some((p) => p.status === 'waiting') ? ', 1 waiting for an admin' : ''}. Post a photo of the two of you at the league as an Instagram Collab with {handle}, then paste the link here. One a league night.
      </Typography>
      {thisWeek ? (
        <Typography variant="body2" color="textSecondary">This week's post is in{thisWeek.status === 'counted' ? ' and counted' : ''}. Send another next week.</Typography>
      ) : (
        <Box component="form" onSubmit={(e) => { e.preventDefault(); send(); }} sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <TextField size="small" label="Instagram post link" placeholder="https://www.instagram.com/p/..." value={url} onChange={(e) => setUrl(e.target.value)}
            error={!!url && !clean} helperText={url && !clean ? 'Paste the link to the post or reel' : ' '} autoComplete="off" slotProps={{ htmlInput: { maxLength: 300, inputMode: 'url' } }} sx={{ flex: '1 1 220px' }} />
          <Button type="submit" variant="contained" disabled={!clean} sx={{ minHeight: 40 }}>Send</Button>
        </Box>
      )}
    </Box>
  );
}
