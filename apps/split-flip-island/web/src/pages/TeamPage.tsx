// A team's public page: where it stands this season, its badges, its best score on each machine
// and how each week went. Reached by tapping a team name anywhere in the app.
// A logged-in team can call the other team out from here.

import { Link as RouterLink, useLocation, useParams } from 'react-router';
import { useState } from 'react';
import Split from '../ui/Split';
import { playersLine } from '../ui/players';
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import Alert from '@mui/material/Alert';
import TextField from '@mui/material/TextField';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { ChangePinSection, TeamPhotoSection } from './Settings';
import { live } from '../live/client';
import { refreshLive } from '../live/sync';
import { sample } from '../sample/slice';
import { showToast } from '../store';
import type { STeam } from '../sample/types';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useAppDispatch, useLeague, useLiveOn, useMe } from '../hooks';
import { areRivals, currentWeek, playLabel, playTime, findTeam, headToHead, nightStatus, seasonLine, shortScore, team as teamOf, teamGames, teamSeason, weekLabel } from '../sample/league';
import { ordinal } from '../sample/time';
import EmptyNote from '../ui/EmptyNote';
import Page from '../ui/Page';
import { Row, RowCard, RowText } from '../ui/Rows';
import ScoreDisplay from '../ui/ScoreDisplay';
import ScorePhoto from '../ui/ScorePhoto';
import Section from '../ui/Section';
import Tag from '../ui/Tag';
import TeamAvatar from '../ui/TeamAvatar';
import TeamRecord from '../ui/TeamRecord';
import BadgeList from '../ui/BadgeList';
import PlayerNames from '../ui/PlayerNames';
import { teamBadgeProgress, teamBadges } from '../../../shared/league/badges';
import BadgeTabs from '../ui/BadgeTabs';
import { groupBadges } from '../ui/BadgeList';
import { DrCouple } from './DrParts';
import { smallLabel } from './lineWords';
import { useTopOfPage } from './useTopOfPage';

/** One of the three numbers under the team's name. */
function Tile({ label, value, under }: { label: string; value: string; under?: string }) {
  return (
    <Card sx={{ px: 1, py: 1.5, textAlign: 'center', minWidth: 0 }}>
      <Typography sx={{ ...smallLabel, fontSize: '0.7rem', letterSpacing: '0.04em' }}>{label}</Typography>
      <Typography sx={{ fontFamily: "'Bungee', sans-serif", fontSize: '1.6rem', lineHeight: 1.2, color: 'primary.main' }}>{value}</Typography>
      {/* Kept even when empty so the three tiles stay the same height. */}
      <Typography variant="body2" sx={{ color: 'text.secondary', minHeight: '1.43em' }}>
        {under}
      </Typography>
    </Card>
  );
}

export default function TeamPage() {
  const { teamId } = useParams();
  useTopOfPage(teamId);
  const league = useLeague();
  const me = useMe();
  const team = findTeam(league, teamId);

  if (!team) {
    return (
      <Page title="Team not found" subtitle="There is no team at this address. It may have been removed, or the link is wrong.">
        <Button component={RouterLink} to="/standings" variant="outlined" sx={{ minHeight: 44 }}>
          See the standings
        </Button>
      </Page>
    );
  }

  const line = seasonLine(league, team.teamId);

  // A sign-up nobody has approved yet is not part of the league, so its page shows nothing else.
  if (team.status === 'pending') {
    return (
      <Page title={team.teamName} subtitle={line}>
        <Link component={RouterLink} to="/standings" sx={{ display: 'inline-block', py: 1.25, fontWeight: 700 }}>
          See the standings
        </Link>
      </Page>
    );
  }

  const night = nightStatus(league);
  const isMine = me.isTeam && me.team.teamId === team.teamId;
  const header = (
    <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
      <TeamAvatar team={team} size={88} mine={isMine} />
      <Box component="span" sx={{ minWidth: 0 }}>
        {team.teamName}
      </Box>
    </Box>
  );
  const who = playersLine(team, ' · ');
  const subtitle = (
    <Box component="span" sx={{ display: 'block', mt: 1 }}>
      {who && <Box component="span" sx={{ display: 'block', fontWeight: 700, mb: 0.5 }}><PlayerNames team={team} /></Box>}
      {line}
    </Box>
  );

  // Approved partway through the season: the team counts from the week after it was approved.
  if (team.firstWeek > currentWeek(league).week) {
    return (
      <Page title={header} subtitle={subtitle}>
        <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
          {isMine && <Tag tone="good">This is your team</Tag>}
          <Typography>
            {team.teamName} plays its first league night in week {team.firstWeek}. Scores, badges and week by week results show up here after that.
          </Typography>
          <Link component={RouterLink} to="/standings" sx={{ py: 1.25, fontWeight: 700 }}>
            See the standings
          </Link>
        </Stack>
      </Page>
    );
  }

  return (
    <Page title={header} subtitle={subtitle} width="split">
      <TeamProfile team={team} isMine={isMine} />
    </Page>
  );
}

/**
 * Everything about a team's season: the team page, and your own home's Season tab (Matt, Nov 5:
 * "the season should just really be the full team page"). The team's own players also get Team
 * settings: name, photo and PIN.
 */
export function TeamProfile({ team, isMine }: { team: STeam; isMine: boolean }) {
  const league = useLeague();
  const me = useMe();
  const night = nightStatus(league);
  const stats = teamSeason(league, team.teamId);
  // Calling out is one approved team to another, and only while a night is open.
  const canChallenge = me.isTeam && !isMine && me.team.status === 'approved';
  const bestWeekOpen = stats.weeks.find((w) => w.week === stats.bestNight?.week)?.open;

  return (
      <Stack spacing={4}>
        <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
          {isMine && <Tag tone="good">This is your team</Tag>}
          {isMine && <TeamSettings />}
          {canChallenge && areRivals(league, me.team.teamId, team.teamId) && <Tag tone="bad">Your rivals</Tag>}
          {canChallenge &&
            (night.open ? (
              <>
                <Button component={RouterLink} to={`/challenges?team=${team.teamId}`} variant="contained" color="secondary" size="large" fullWidth sx={{ maxWidth: { md: 420 } }}>
                  Challenge them
                </Button>
                {!league.checkIns[team.teamId] && (
                  <Typography variant="body2" sx={{ color: 'text.secondary', mt: '8px !important' }}>
                    {team.teamName} has not checked in tonight, so they may not answer.
                  </Typography>
                )}
              </>
            ) : (
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                League night is closed. You can challenge them when the next night opens.
              </Typography>
            ))}
        </Stack>
        {/* Two columns from 900px (Matt, Nov 6): the season in order on the left, badges and machines to browse on the right. */}
        <Split spacing={4}
          left={<>
          <Stack spacing={2}>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 1, width: '100%' }}>
            <Tile label="Games played" value={String(stats.games)} />
            <Tile
              label="Best night"
              value={stats.bestNight ? ordinal(stats.bestNight.rank) : 'None'}
              under={stats.bestNight ? `week ${stats.bestNight.week}${bestWeekOpen ? ', so far' : ''}` : 'yet'}
            />
            <Tile label="Machine wins" value={String(stats.machineWins)} />
          </Box>
          <DrCouple teamId={team.teamId} />
          </Stack>

        <TeamRecord teamId={team.teamId} mine={isMine} />

        <Section title="Week by week">
          {stats.weeks.length === 0 ? (
            <EmptyNote>No league nights yet.</EmptyNote>
          ) : (
            <RowCard>
              {stats.weeks.map((w) => (
                <Row key={w.week} sx={{ minHeight: 48 }}>
                  <Typography sx={{ width: 48, flexShrink: 0, color: 'text.secondary', fontWeight: 700 }}>Wk {w.week}</Typography>
                  <Box sx={{ flexGrow: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    {w.played ? (
                      <Typography sx={{ fontWeight: 700 }}>{ordinal(w.rank)}</Typography>
                    ) : (
                      <Typography sx={{ color: 'text.secondary' }}>{w.open ? 'No games yet' : 'Did not play'}</Typography>
                    )}
                    {w.open && <Tag tone="live">So far</Tag>}
                  </Box>
                  <Typography sx={{ flexShrink: 0, fontWeight: 700, fontVariantNumeric: 'tabular-nums', ...(!w.played && { color: 'text.secondary' }) }}>
                    {w.points} {w.points === 1 ? 'pt' : 'pts'}
                  </Typography>
                </Row>
              ))}
            </RowCard>
          )}
        </Section>

        <HeadToHeadSection teamId={team.teamId} />

          </>}
          right={<>
        <Section title="Badges">
          <TeamBadges teamId={team.teamId} mine={isMine} />
        </Section>

        <MachinesSection team={team} bests={stats.bests} />

          </>}
        />
      </Stack>
  );
}

/**
 * One list of the team's machines (Matt, Nov 5: best score and games together): each machine's
 * best score with its photo, games played, average and time played.
 */
function MachinesSection({ team, bests }: { team: STeam; bests: ReturnType<typeof teamSeason>['bests'] }) {
  const league = useLeague();
  const { total, machines } = teamGames(league, team.teamId);
  const time = playTime(league, team.teamId);
  return (
    <Section title="Machines" aside={`${total} ${total === 1 ? 'game' : 'games'}${time.total.games ? `, ${playLabel(time.total.ms)} played` : ''}`}>
      {machines.length === 0 ? (
        <EmptyNote>No games yet.</EmptyNote>
      ) : (
        <RowCard>
          {machines.map((m) => {
            const best = bests.find((b) => b.machine.machineId === m.machine.machineId);
            const played = time.byMachine.get(m.machine.machineId);
            return (
              // On a phone everything stacks, the best score and photo too (Matt, Nov 5).
              <Row key={m.machine.machineId} sx={{ flexDirection: { xs: 'column', sm: 'row' }, alignItems: { xs: 'flex-start', sm: 'center' }, rowGap: 1 }}>
                <RowText
                  primary={<Link component={RouterLink} to={`/machines/${m.machine.machineId}`} color="inherit">{m.machine.name}</Link>}
                  // Matt, Nov 5: one fact a line, not one long line.
                  secondary={(
                    <>
                      <Box component="span" sx={{ display: 'block' }}>{m.games} {m.games === 1 ? 'game' : 'games'}</Box>
                      <Box component="span" sx={{ display: 'block' }}>Average {shortScore(m.average)} pts</Box>
                      {played && <Box component="span" sx={{ display: 'block' }}>{playLabel(played.ms)} played</Box>}
                      {played && <Box component="span" sx={{ display: 'block' }}>Average time {playLabel(played.ms / played.games)} a game</Box>}
                      {best && <Box component="span" sx={{ display: 'block' }}>Best in {weekLabel(best.week).toLowerCase()}</Box>}
                    </>
                  )}
                />
                {best && (
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, ml: { xs: 0, sm: 'auto' }, flexShrink: 0 }}>
                    <ScoreDisplay value={best.score.score} size="sm" />
                    <ScorePhoto score={best.score} machineName={m.machine.name} teamName={team.teamName} size={44} />
                  </Box>
                )}
              </Row>
            );
          })}
        </RowCard>
      )}
    </Section>
  );
}

/** The team's challenge record against each team it has played (Matt, Nov 3: challenges only). */
function HeadToHeadSection({ teamId }: { teamId: string }) {
  const league = useLeague();
  const rows = headToHead(league, teamId);
  return (
    <Section title="Head to head" aside="Challenges">
      {rows.length === 0 ? (
        <EmptyNote>No challenges played yet. Two challenges against the same team makes you rivals.</EmptyNote>
      ) : (
        <RowCard>
          {rows.map((r) => {
            const other = teamOf(league, r.opponentId);
            const record = `${r.won}–${r.lost}${r.tied ? `–${r.tied}` : ''}`;
            const net = r.net === 0 ? 'even on points' : r.net > 0 ? `up ${r.net} ${r.net === 1 ? 'point' : 'points'}` : `down ${-r.net} ${r.net === -1 ? 'point' : 'points'}`;
            const live = r.played - r.won - r.lost - r.tied;
            return (
              <Row key={r.opponentId}>
                <TeamAvatar team={other} size={36} />
                <RowText
                  primary={
                    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                      <Link component={RouterLink} to={`/teams/${other.teamId}`} color="inherit">{other.teamName}</Link>
                      {r.rival && <Tag tone="bad">Rivals</Tag>}
                    </Box>
                  }
                  secondary={`${r.played} ${r.played === 1 ? 'challenge' : 'challenges'}, ${net}${live ? `, ${live} live tonight` : ''}`}
                />
                <Typography sx={{ fontWeight: 700, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }} aria-label={`Won ${r.won}, lost ${r.lost}${r.tied ? `, tied ${r.tied}` : ''}`}>
                  {record}
                </Typography>
              </Row>
            );
          })}
        </RowCard>
      )}
    </Section>
  );
}

/** Earned and in progress, in two tabs. */
function TeamBadges({ teamId, mine }: { teamId: string; mine: boolean }) {
  const league = useLeague();
  const earned = teamBadges(league, teamId);
  const team = league.teams.find((t) => t.teamId === teamId);
  return <BadgeTabs earned={<BadgeList badges={earned} share={mine && team ? { who: team.teamName, photo: team.photo } : undefined} />} earnedCount={groupBadges(earned).length} progress={teamBadgeProgress(league, teamId)} />;
}

/** The team's own settings (Matt, Nov 5): name (any time; in the league log), photo and PIN. */
function TeamSettings() {
  const { team } = useMe();
  const liveOn = useLiveOn();
  const dispatch = useAppDispatch();
  const { hash } = useLocation();
  const [open, setOpen] = useState(hash === '#team-settings');
  const [name, setName] = useState(team.teamName);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  if (team.status !== 'approved' || team.needsSetup) return null;
  const save = () => {
    const next = name.trim().replace(/\s+/g, ' ');
    if (next.length < 2 || next.length > 30) { setFailed('Team name must be 2 to 30 characters.'); return; }
    setFailed('');
    if (!liveOn) {
      dispatch(sample.renameTeam({ teamName: next, by: 'team' }));
      dispatch(showToast(`You're now ${next}.`));
      return;
    }
    setBusy(true);
    live.renameMyTeam(next).then(async () => { await refreshLive(); dispatch(showToast(`You're now ${next}.`)); }, (e: Error) => setFailed(e.message)).finally(() => setBusy(false));
  };
  return (
    <Accordion id="team-settings" expanded={open} onChange={(_, v) => setOpen(v)} disableGutters sx={{ width: '100%' }}>
      <AccordionSummary expandIcon={<ExpandMoreIcon />} aria-controls="team-settings-content">
        <Typography sx={{ fontWeight: 700 }}>Team settings</Typography>
      </AccordionSummary>
      <AccordionDetails id="team-settings-content">
        <Stack spacing={3}>
          <Section title="Team name">
            <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
              <TextField label="Team name" value={name} onChange={(e) => setName(e.target.value)} size="small" slotProps={{ htmlInput: { maxLength: 30 } }} sx={{ flexGrow: 1 }} />
              <Button variant="contained" onClick={save} disabled={busy || name.trim() === team.teamName} sx={{ minHeight: 40 }}>Save</Button>
            </Stack>
            {failed && <Alert severity="error" sx={{ mt: 1 }}>{failed}</Alert>}
            <Typography variant="body2" color="textSecondary" sx={{ mt: 1 }}>Change it any time. Every rename shows in the league log.</Typography>
          </Section>
          <TeamPhotoSection />
          <ChangePinSection />
        </Stack>
      </AccordionDetails>
    </Accordion>
  );
}
