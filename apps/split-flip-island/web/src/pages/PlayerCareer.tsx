// A player's career (/players/:playerId), Matt, Nov 4: their own history across teams and
// seasons, which follows them when partners change. Anyone in the league can open it, unless the
// player made it private. Never a phone number. A season's numbers are the team's, credited to
// both partners; subbing for another team is listed, not counted.
import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router';
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { playerCareer, type Career } from '../../../shared/league/players';
import { useLeague, useLiveOn } from '../hooks';
import { live } from '../live/client';
import { shortScore } from '../sample/league';
import { samplePast } from '../sample/pastSeason';
import { ordinal } from '../sample/time';
import BadgeList, { groupBadges } from '../ui/BadgeList';
import BadgeTabs from '../ui/BadgeTabs';
import EmptyNote from '../ui/EmptyNote';
import Page from '../ui/Page';
import { Row, RowCard, RowText } from '../ui/Rows';
import Section from '../ui/Section';
import Split from '../ui/Split';
import Tag from '../ui/Tag';
import { useTopOfPage } from './useTopOfPage';

/** The career: worked out here from the sample's two seasons, or asked of the server. */
function useCareer(playerId: string) {
  const league = useLeague();
  const liveOn = useLiveOn();
  const sample = useMemo(() => (liveOn ? undefined : playerCareer([
    { seasonId: 'now', title: 'This season', current: true, league },
    { seasonId: samplePast().season.seasonId, title: samplePast().season.title, current: false, league: samplePast().league }
  ], playerId)), [liveOn, league, playerId]);
  const [fetched, setFetched] = useState<{ career?: Career; error?: string } | null>(null);
  useEffect(() => {
    if (!liveOn) return;
    let alive = true;
    setFetched(null);
    live.player(playerId).then((career) => alive && setFetched({ career }), (e: Error) => alive && setFetched({ error: e.message }));
    return () => { alive = false; };
  }, [liveOn, playerId]);
  return liveOn ? { career: fetched?.career, error: fetched?.error, loading: !fetched } : { career: sample, error: sample ? undefined : 'No player by that name in this league.', loading: false };
}

const Tile = ({ label, value }: { label: string; value: string }) => (
  <Card sx={{ p: 1.5, textAlign: 'center' }}>
    <Typography variant="overline" color="textSecondary" sx={{ lineHeight: 1.4 }}>{label}</Typography>
    <Typography variant="h3" component="p">{value}</Typography>
  </Card>
);

export default function PlayerCareer() {
  useTopOfPage();
  const { playerId = '' } = useParams();
  const league = useLeague();
  const { career, error, loading } = useCareer(playerId);
  const mine = league.myPlayerId === playerId;

  if (loading) return <Page title="Player"><Typography color="textSecondary">Loading…</Typography></Page>;
  if (!career) return <Page title="Player"><EmptyNote>{error ?? 'No player found.'}</EmptyNote></Page>;
  const { player, seasons, totals, machines, subs, careerBadges, progress } = career;
  const withBadges = seasons.filter((x) => x.badges.length > 0);
  const earnedCount = groupBadges(careerBadges).length + withBadges.reduce((n, x) => n + groupBadges(x.badges).length, 0);
  const pronouns = player.pronouns ? ` (${player.pronouns})` : '';

  return (
    <Page width="split" title={`${player.name}${pronouns}`} subtitle={mine ? 'Your career. It follows you to every team and season.' : 'Their career across teams and seasons.'}>
      <Stack spacing={4}>
        {player.private && <Tag tone="warn">Private: only {mine ? 'you' : 'they'} can see this</Tag>}
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 1 }}>
          <Tile label="Seasons" value={String(totals.seasons)} />
          <Tile label="Games" value={String(totals.games)} />
          <Tile label="Titles" value={String(totals.titles)} />
        </Box>

        <Split
          spacing={4}
          left={<>
        <Section title="Seasons">
          {seasons.length === 0 ? <EmptyNote>No seasons yet.</EmptyNote> : (
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', xl: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5 }}>
              {seasons.map((x) => (
                <Card key={`${x.seasonId}-${x.teamId}`} sx={{ p: 2 }} data-testid="career-season">
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1 }}>
                    <Box component="img" src={x.teamPhoto} alt="" sx={{ width: 44, height: 44, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                    <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                      <Typography variant="overline" color="textSecondary" sx={{ lineHeight: 1.4 }}>{x.title}</Typography>
                      <Link component={RouterLink} to={x.current ? `/teams/${x.teamId}` : `/seasons/${x.seasonId}`} sx={{ display: 'block', fontWeight: 700 }}>{x.teamName}</Link>
                    </Box>
                    {x.finish && <Tag tone={x.finish === 'Champions' ? 'live' : 'good'}>{x.finish}</Tag>}
                  </Box>
                  <Typography>
                    {x.partner ? `With ${x.partner}. ` : ''}
                    {x.rank ? `${ordinal(x.rank)} of ${x.of}${x.current ? ' so far' : ''}, ${x.points} points. ` : ''}
                    {x.games} {x.games === 1 ? 'game' : 'games'}.
                  </Typography>
                </Card>
              ))}
            </Box>
          )}
        </Section>
        {subs.length > 0 && (
          <Section title="Subbed for">
            {subs.map((x, i) => <Typography key={i}>{x.teamName}, week {x.week} ({x.title})</Typography>)}
            <Typography variant="body2" color="textSecondary" sx={{ mt: 0.5 }}>Listed, not counted: the night belongs to the team.</Typography>
          </Section>
        )}
          </>}
          right={<>
        <Section title="Badges">
          <BadgeTabs
            earnedCount={earnedCount}
            progress={progress}
            earned={(
              <Stack spacing={2}>
                <Box data-testid="career-badges">
                  <Typography variant="overline" color="textSecondary">Career</Typography>
                  <BadgeList badges={careerBadges} final share={mine ? { who: player.name, photo: seasons[0]?.teamPhoto } : undefined} />
                </Box>
                {/* A team's badges belong to the team: each set says which team, which season. */}
                {withBadges.map((x) => (
                  <Box key={`${x.seasonId}-${x.teamId}`} data-testid="team-badges">
                    <Typography variant="overline" color="textSecondary">With {x.teamName} · {x.title}</Typography>
                    <BadgeList badges={x.badges} compact final={!x.current} limit={6} />
                  </Box>
                ))}
              </Stack>
            )}
          />
        </Section>
        {machines.length > 0 && (
          <Section title="Machines, every season">
            <RowCard>
              {machines.map((m) => (
                <Row key={m.name}>
                  <RowText primary={m.name} secondary={`Best ${shortScore(m.best)}, ${m.season}`} />
                  <Typography sx={{ fontWeight: 700, flexShrink: 0 }}>{m.games} {m.games === 1 ? 'game' : 'games'}</Typography>
                </Row>
              ))}
            </RowCard>
            <Typography variant="body2" color="textSecondary" sx={{ mt: 1 }}>The team's games, credited to both partners.</Typography>
          </Section>
        )}
          </>}
          phone={<>
        <Section title="Badges">
          <BadgeTabs
            earnedCount={earnedCount}
            progress={progress}
            earned={(
              <Stack spacing={2}>
                <Box data-testid="career-badges">
                  <Typography variant="overline" color="textSecondary">Career</Typography>
                  <BadgeList badges={careerBadges} final share={mine ? { who: player.name, photo: seasons[0]?.teamPhoto } : undefined} />
                </Box>
                {/* A team's badges belong to the team: each set says which team, which season. */}
                {withBadges.map((x) => (
                  <Box key={`${x.seasonId}-${x.teamId}`} data-testid="team-badges">
                    <Typography variant="overline" color="textSecondary">With {x.teamName} · {x.title}</Typography>
                    <BadgeList badges={x.badges} compact final={!x.current} limit={6} />
                  </Box>
                ))}
              </Stack>
            )}
          />
        </Section>
        <Section title="Seasons">
          {seasons.length === 0 ? <EmptyNote>No seasons yet.</EmptyNote> : (
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', xl: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5 }}>
              {seasons.map((x) => (
                <Card key={`${x.seasonId}-${x.teamId}`} sx={{ p: 2 }} data-testid="career-season">
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1 }}>
                    <Box component="img" src={x.teamPhoto} alt="" sx={{ width: 44, height: 44, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                    <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                      <Typography variant="overline" color="textSecondary" sx={{ lineHeight: 1.4 }}>{x.title}</Typography>
                      <Link component={RouterLink} to={x.current ? `/teams/${x.teamId}` : `/seasons/${x.seasonId}`} sx={{ display: 'block', fontWeight: 700 }}>{x.teamName}</Link>
                    </Box>
                    {x.finish && <Tag tone={x.finish === 'Champions' ? 'live' : 'good'}>{x.finish}</Tag>}
                  </Box>
                  <Typography>
                    {x.partner ? `With ${x.partner}. ` : ''}
                    {x.rank ? `${ordinal(x.rank)} of ${x.of}${x.current ? ' so far' : ''}, ${x.points} points. ` : ''}
                    {x.games} {x.games === 1 ? 'game' : 'games'}.
                  </Typography>
                </Card>
              ))}
            </Box>
          )}
        </Section>
        {machines.length > 0 && (
          <Section title="Machines, every season">
            <RowCard>
              {machines.map((m) => (
                <Row key={m.name}>
                  <RowText primary={m.name} secondary={`Best ${shortScore(m.best)}, ${m.season}`} />
                  <Typography sx={{ fontWeight: 700, flexShrink: 0 }}>{m.games} {m.games === 1 ? 'game' : 'games'}</Typography>
                </Row>
              ))}
            </RowCard>
            <Typography variant="body2" color="textSecondary" sx={{ mt: 1 }}>The team's games, credited to both partners.</Typography>
          </Section>
        )}
        {subs.length > 0 && (
          <Section title="Subbed for">
            {subs.map((x, i) => <Typography key={i}>{x.teamName}, week {x.week} ({x.title})</Typography>)}
            <Typography variant="body2" color="textSecondary" sx={{ mt: 0.5 }}>Listed, not counted: the night belongs to the team.</Typography>
          </Section>
        )}
          </>}
        />
      </Stack>
    </Page>
  );
}
