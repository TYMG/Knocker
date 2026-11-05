// Standings, "Season" tab (/standings/season). Anyone can open it. Tightened Nov 5 (Matt): the
// race chart first, then the table and the scoring switch; Capture the flag and the weekly recaps fold away.
// The bonus stars moved to their own Bonus tab.

import { Link as RouterLink } from 'react-router';
import Link from '@mui/material/Link';
import { lazy, Suspense, useState } from 'react';
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useLeague, useMe } from '../../hooks';
import { nightStatus, scoringOf, season, type SeasonOption } from '../../sample/league';
import Section from '../../ui/Section';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import { useLocation } from 'react-router';
import Recaps from './Recaps';
import StandingsTable from '../../ui/StandingsTable';
import { DrStandingsNote } from '../DrParts';
import Switcher from './Switcher';

// The charts are a big download, so they arrive only when this page opens.
const SeasonChart = lazy(() => import('../../ui/SeasonChart'));
const FlagMap = lazy(() => import('../../ui/charts/FlagMap'));

const OPTIONS: { value: SeasonOption; label: string; explain: string }[] = [
  { value: 'option1', label: 'Machine points add up', explain: "Every machine's points go straight into the season total." },
  {
    value: 'option2', label: 'Rank the night',
    explain: 'Each night is ranked by its machine points, and that place earns league points, so one huge night counts no more than a narrow win.'
  }
];

/** The lines drawn across the table, after 4th and 8th place. */
const CUTS = { 4: 'Top 4 play the championship', 8: '5th to 8th play the second-chance final' };

export default function Season() {
  const league = useLeague();
  const { myTeamId } = useMe();
  // Opens on the league's own scoring (League setup); the switch lets anyone see the other way.
  const official = scoringOf(league);
  const [option, setOption] = useState<SeasonOption>(official);
  const { hash } = useLocation();
  const [bottom, setBottom] = useState<'recaps' | 'flags'>(hash === '#flags' ? 'flags' : 'recaps');
  const data = season(league);
  const rows = data[option];
  const chosen = OPTIONS.find((o) => o.value === option)!;
  const nights = `${data.nightsPlayed} ${data.nightsPlayed === 1 ? 'night' : 'nights'} counted`;

  // The lines are drawn after 4th and 8th in the list. Under Option 2, teams level on points at a
  // line are split by total machine points (Matt, Nov 2); say so when it happens.
  const tiedAtLine = [4, 8]
    .filter((place) => rows[place] && rows[place - 1]!.points === rows[place]!.points)
    .map((place) => option === 'option2' && rows[place - 1]!.machinePoints !== rows[place]!.machinePoints
      ? `${rows[place - 1]!.team.teamName} and ${rows[place]!.team.teamName} are level on points at the line after ${place === 4 ? '4th' : '8th'}. ${rows[place - 1]!.team.teamName} is ahead on total machine points (${rows[place - 1]!.machinePoints} to ${rows[place]!.machinePoints}).`
      : `${rows[place - 1]!.team.teamName} and ${rows[place]!.team.teamName} are level at the line after ${place === 4 ? '4th' : '8th'}.`);

  return (
    <Stack spacing={3}>
      {/* Matt, Nov 5: the Love Dr.'s orders on top, then the race as a picture, the scoring
          switch right under it, the table, and recaps and Capture the flag in tabs at the bottom. */}
      <DrStandingsNote view="season" />

      <Section title="The race, week by week">
        <Card sx={{ p: 2 }}>
          <Suspense fallback={<Box sx={{ height: 600 }} />}>
            <SeasonChart byNight={data.byNight} rows={rows} option={option} myTeamId={myTeamId} />
          </Suspense>
        </Card>
      </Section>

      <div>
        <Switcher value={option} onChange={setOption} options={OPTIONS} label="How the season is scored" />
        <Typography variant="body2" color="textSecondary" sx={{ mt: 1, maxWidth: 640 }}>
          {chosen.explain}{' '}
          {option === official ? 'This is how the league scores the season.' : 'The league scores the season the other way; this is just for comparison.'}
          {option === 'option2' && ' Teams level on points are split by total machine points.'}
        </Typography>
      </div>

      <Section title="Season points">
        <StandingsTable rows={rows} myTeamId={myTeamId} cuts={CUTS} />
        <Typography variant="body2" color="textSecondary" sx={{ mt: 1.5 }}>
          {data.nightsPlayed === 0
            ? 'No league nights have been played yet.'
            : `${nights}${nightStatus(league).open ? '. Tonight is included so far, so this can still change before the night closes.' : '.'}`}
          {rows.some((r) => r.change !== undefined) ? ' Arrows show places moved since last week.' : ''}
          {' '}Totals include challenge points won and lost, and 50 points off for every 3rd forfeited turn.
        </Typography>
        {tiedAtLine.map((text) => (
          <Typography key={text} variant="body2" color="textSecondary" sx={{ mt: 1 }}>
            {text}
          </Typography>
        ))}
      </Section>

      <Box id="recaps">
        <Tabs value={bottom} onChange={(_, v: 'recaps' | 'flags') => setBottom(v)} variant="fullWidth" aria-label="More about the season" sx={{ borderBottom: 1, borderColor: 'divider', mb: 2 }}>
          <Tab value="recaps" label="Weekly recaps" />
          <Tab value="flags" label="Capture the flag" />
        </Tabs>
        {bottom === 'recaps' ? <Recaps /> : (
          <Box>
            <Typography variant="h4" component="h2">Capture the flag</Typography>
            <Typography variant="body2" color="textSecondary" sx={{ mb: 1 }}>Nights finished 1st</Typography>
            {data.nightsPlayed === 0 ? <Typography color="textSecondary">No nights finished yet.</Typography> : (
              <Card sx={{ p: 2 }}>
                <Suspense fallback={<Box sx={{ height: 400 }} />}>
                  <FlagMap rows={rows} />
                </Suspense>
              </Card>
            )}
          </Box>
        )}
      </Box>

      <Link component={RouterLink} to="/seasons" underline="hover" sx={{ fontWeight: 700, alignSelf: 'flex-start', py: 1 }}>Past seasons</Link>
    </Stack>
  );
}
