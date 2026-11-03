// Past seasons (Matt, Nov 2): every season is kept, for anyone to look back on, until the owner
// deletes it. /seasons lists them; /seasons/:id shows one: the champions and their photo, the
// final standings, the finals, challenges, season highs, score photos and the league log.
// On the sample league there is one made-up past season to show how it looks.
import ShareButton from '../ui/ShareButton';
import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import EmojiEventsIcon from '@mui/icons-material/EmojiEvents';
import { useLiveOn } from '../hooks';
import { live, type SeasonSummary } from '../live/client';
import { buildSeed } from '../sample/seed';
import { challengeRace, finalTable, machine as machineOf, scoringOf, seasonHighBonuses, standingsOf, team as teamOf } from '../sample/league';
import { longDate } from '../sample/time';
import type { SampleState, SFinal } from '../sample/types';
import EmptyNote from '../ui/EmptyNote';
import Page from '../ui/Page';
import PhotoViewer from '../ui/PhotoViewer';
import { Row, RowCard } from '../ui/Rows';
import Section from '../ui/Section';
import StandingsTable from '../ui/StandingsTable';
import TeamAvatar from '../ui/TeamAvatar';
import SeasonDownloads from '../ui/SeasonDownloads';

/** The sample league's one past season: the demo league, finished. */
function samplePast(): { season: SeasonSummary; league: SampleState } {
  const league = buildSeed();
  league.weeks = league.weeks.map((w) => (w.week <= 5 ? { ...w, state: 'final' } : w));
  // Both finals played out: game 3 decides them.
  const { championship: c, secondChance: sc } = league.finals;
  c.games[2] = { machineId: 'south-park', places: { 'tilt-me-tender': 1, 'nudge-nudge': 2, 'left-and-right': 3, 'outlane-lovers': 4 } };
  sc.games[2] = { machineId: 'south-park', places: { 'flip-city': 1, 'drain-gang': 2, 'extra-ballers': 3, 'slam-tilt': 4 } };
  c.live = undefined; sc.live = undefined;
  c.winnerId = 'tilt-me-tender';
  sc.winnerId = 'flip-city';
  league.lines = []; league.checkIns = {};
  const season: SeasonSummary = {
    seasonId: league.weeks[0]!.date, title: 'Fall 2026 season (sample)', startDate: league.weeks[0]!.date, endDate: league.weeks.at(-1)!.date,
    teams: league.teams.filter((t) => t.status === 'approved').length,
    champion: { teamId: 'tilt-me-tender', teamName: 'Tilt Me Tender' }, secondChance: { teamId: 'flip-city', teamName: 'Flip City' },
    archivedAt: league.now
  };
  return { season, league };
}

function useSeasons() {
  const on = useLiveOn();
  const [data, setData] = useState<{ seasons: SeasonSummary[]; trash?: SeasonSummary[] } | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!on) { setData({ seasons: [samplePast().season] }); return; }
    let alive = true;
    live.seasons().then((d) => alive && setData(d)).catch((e: Error) => alive && setError(e.message));
    return () => { alive = false; };
  }, [on, tick]);
  return { data, error, reload: () => setTick((t) => t + 1) };
}

export function ChampionPhoto({ season, size = 'thumb' }: { season: SeasonSummary; size?: 'thumb' | 'full' }) {
  const src = size === 'thumb' ? season.championThumb ?? season.championPhoto : season.championPhoto;
  if (!src) {
    return (
      <Box sx={{ aspectRatio: '4 / 3', display: 'grid', placeItems: 'center', bgcolor: 'action.hover', borderRadius: 2 }}>
        <EmojiEventsIcon sx={{ fontSize: 56, color: 'primary.main' }} />
      </Box>
    );
  }
  return <Box component="img" src={src} alt={`${season.champion?.teamName ?? 'The champions'}, ${season.title}`} sx={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: 2, display: 'block' }} />;
}

export default function PastSeasons() {
  const { data, error } = useSeasons();
  return (
    <Page title="Past seasons" subtitle="Every season of Split Flipper Island: the champions, the standings and the photos.">
      {error && <Typography color="error">{error}</Typography>}
      {data && data.seasons.length === 0 && <EmptyNote>No season has finished yet. The first one shows up here when it ends.</EmptyNote>}
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' } }}>
        {data?.seasons.map((x) => (
          <Card key={x.seasonId} component={RouterLink} to={`/seasons/${x.seasonId}`} sx={{ p: 1.5, textDecoration: 'none', color: 'inherit' }}>
            <ChampionPhoto season={x} />
            <Typography variant="h4" component="h2" sx={{ mt: 1.25 }}>{x.title}</Typography>
            <Typography color="textSecondary" variant="body2">{longDate(x.startDate)} to {longDate(x.endDate)} · {x.teams} teams</Typography>
            <Typography sx={{ mt: 0.5, fontWeight: 700 }}>{x.champion ? `Champions: ${x.champion.teamName}` : 'No champion crowned'}</Typography>
          </Card>
        ))}
      </Box>
    </Page>
  );
}

export function PastSeason() {
  const { seasonId = '' } = useParams();
  const on = useLiveOn();
  const [data, setData] = useState<{ season: SeasonSummary; league: SampleState } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!on) { setData(samplePast()); return; }
    let alive = true;
    live.pastSeason(seasonId).then((d) => alive && setData(d)).catch((e: Error) => alive && setError(e.message));
    return () => { alive = false; };
  }, [on, seasonId]);
  if (error) return <Page title="Season not found" subtitle={error}><Button component={RouterLink} to="/seasons" variant="outlined">All past seasons</Button></Page>;
  if (!data) return <Page title="Past season"><Typography color="textSecondary">Loading…</Typography></Page>;
  return <SeasonRecord season={data.season} league={data.league} />;
}

function SeasonRecord({ season, league }: { season: SeasonSummary; league: SampleState }) {
  const rows = useMemo(() => standingsOf(league), [league]);
  const race = challengeRace(league);
  const highs = seasonHighBonuses(league);
  const [open, setOpen] = useState<string | null>(null);
  const [allLog, setAllLog] = useState(false);
  const champ = season.champion ? league.teams.find((t) => t.teamId === season.champion!.teamId) : undefined;
  const option = scoringOf(league);
  return (
    <Page title={season.title} subtitle={`${longDate(season.startDate)} to ${longDate(season.endDate)} · ${season.teams} teams · scored by ${option === 'option1' ? 'machine points added up' : 'ranking each night'}`}>
      <Stack spacing={4}>
        <Card sx={{ p: 2, border: 2, borderColor: 'primary.main' }}>
          <Box component={season.championPhoto ? 'button' : 'div'} type="button" onClick={() => season.championPhoto && setOpen(season.championPhoto)}
            sx={{ p: 0, border: 0, bgcolor: 'transparent', width: '100%', cursor: season.championPhoto ? 'zoom-in' : 'default' }} aria-label={season.championPhoto ? 'Open the champions photo' : undefined}>
            <ChampionPhoto season={season} size="full" />
          </Box>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mt: 1.5 }}>
            {champ && <TeamAvatar team={champ} size={56} />}
            <div>
              <Typography variant="overline" color="textSecondary">Champions</Typography>
              <Typography variant="h3" component="p">{season.champion?.teamName ?? 'Not crowned'}</Typography>
              {champ && <Typography color="textSecondary">{champ.players.filter(Boolean).join(' and ')}</Typography>}
            </div>
          </Stack>
          {season.secondChance && <Typography sx={{ mt: 1 }}>Second-chance final: <b>{season.secondChance.teamName}</b></Typography>}
          {season.champion && (
            <Box sx={{ mt: 1.5 }}>
              <ShareButton label="Share the champions" kicker="League champions" title={season.champion.teamName}
                lines={[season.title, champ ? champ.players.filter(Boolean).join(' and ') : ''].filter(Boolean)}
                photo={season.championPhoto ?? champ?.photo} name={`champions-${season.startDate}`} />
            </Box>
          )}
        </Card>

        <Section title="Final standings">
          <StandingsTable rows={rows} plainNames showChange={false} />
        </Section>

        <PastFinals league={league} onPhoto={setOpen} />

        {race[0] && race[0].wins > 0 && (
          <Section title="Challenge Champion">
            <Typography><b>{race[0].team.teamName}</b> won the most challenges: {race[0].wins} won, {race[0].losses} lost.</Typography>
          </Section>
        )}

        {highs.length > 0 && (
          <Section title="Season highs">
            <RowCard>
              {highs.map((h) => (
                <Row key={h.machine.machineId}>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 700 }}>{h.machine.name}</Typography>
                    <Typography variant="body2" color="textSecondary">{h.team.teamName}, week {h.score.week}</Typography>
                  </Box>
                  <Typography sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{h.score.score.toLocaleString('en-US')}</Typography>
                </Row>
              ))}
            </RowCard>
          </Section>
        )}

        <Section title="League log" aside={`${league.log.length} entries`}>
          <RowCard>
            {(allLog ? league.log : league.log.slice(0, 15)).map((e) => (
              <Row key={e.id}>
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2">{e.action}{e.reason ? ` (${e.reason})` : ''}</Typography>
                  <Typography variant="caption" color="textSecondary">{longDate(e.at.slice(0, 10))}</Typography>
                </Box>
              </Row>
            ))}
          </RowCard>
          {league.log.length > 15 && !allLog && <Button onClick={() => setAllLog(true)} sx={{ mt: 1 }}>Show all {league.log.length}</Button>}
        </Section>

        <Section title="Download this season">
          <SeasonDownloads league={league} name={season.title} />
        </Section>

        <Button component={RouterLink} to="/seasons" variant="outlined" sx={{ alignSelf: 'flex-start' }}>All past seasons</Button>
      </Stack>
      <PhotoViewer src={open} onClose={() => setOpen(null)} alt="Photo" />
    </Page>
  );
}

/** Both finals: each team's points per game, and every score photo. */
function PastFinals({ league, onPhoto }: { league: SampleState; onPhoto: (src: string) => void }) {
  const finals = [league.finals.championship, league.finals.secondChance].filter((f) => f.teamIds.length > 0);
  if (finals.length === 0) return null;
  const photos = (f: SFinal) => f.games.flatMap((g, i) => Object.entries(g.photos ?? {}).map(([teamId, p]) => ({ key: `${i}-${teamId}`, teamId, game: i + 1, machine: g.machineId, p })));
  return (
    <Section title="Finals">
      <Stack spacing={2}>
        {finals.map((f) => (
          <Card key={f.title} sx={{ p: 2 }}>
            <Typography variant="h4" component="h3">{f.title}</Typography>
            <Typography color="textSecondary" variant="body2" sx={{ mb: 1 }}>
              {f.winnerId ? `Won by ${teamOf(league, f.winnerId).teamName}` : 'Not finished'}
            </Typography>
            {finalTable(league, f).sort((a, b) => b.total - a.total).map((r) => (
              <Typography key={r.team.teamId}>{r.team.teamName}: {r.total} pts {r.games.some((g) => g !== undefined) ? `(${r.games.map((g) => g ?? '–').join(', ')})` : ''}</Typography>
            ))}
            {photos(f).length > 0 && (
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 1, mt: 1.5 }}>
                {photos(f).map((x) => (
                  <Box key={x.key} component="button" type="button" onClick={() => onPhoto(x.p.photo)} aria-label={`${teamOf(league, x.teamId).teamName}, game ${x.game}: open the photo`}
                    sx={{ p: 0, border: 1, borderColor: 'divider', borderRadius: 1.5, overflow: 'hidden', bgcolor: 'background.paper', cursor: 'zoom-in' }}>
                    <Box component="img" src={x.p.thumb ?? x.p.photo} alt="" loading="lazy" sx={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', display: 'block' }} />
                    <Typography variant="caption" sx={{ display: 'block', p: 0.5, color: 'text.secondary' }} noWrap>{teamOf(league, x.teamId).teamName} · {machineOf(league, x.machine).name}</Typography>
                  </Box>
                ))}
              </Box>
            )}
          </Card>
        ))}
      </Stack>
    </Section>
  );
}
