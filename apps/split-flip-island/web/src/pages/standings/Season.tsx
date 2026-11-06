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
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useLocation } from 'react-router';
import Recaps from './Recaps';
import Split from '../../ui/Split';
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
          switch right under it, the table, the weekly recaps (a tab per week) and Capture the flag (folded). */}
      <DrStandingsNote view="season" />

      {/* From 1200px the race and the table sit side by side (Nov 6); below, the phone order. */}
      <Split from="lg" ratio="1fr 1fr"
        left={<>
      <Section title="The race, week by week">
        <Card sx={{ p: 2 }}>
          <Suspense fallback={<Box sx={{ height: 600 }} />}>
            <SeasonChart byNight={data.byNight} rows={rows} option={option} myTeamId={myTeamId} />
          </Suspense>
        </Card>
      </Section>

        </>}
        right={<>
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

        </>}
      />

      <Section title="Weekly recaps">
        <Box id="recaps"><Recaps /></Box>
      </Section>

      {/* Its own section, folded so the page stays short (Matt, Nov 5). */}
      {data.nightsPlayed > 0 && (
        <Accordion id="flags" defaultExpanded={hash === '#flags'} disableGutters slotProps={{ transition: { unmountOnExit: true } }}>
          <AccordionSummary expandIcon={<ExpandMoreIcon />} aria-controls="flags-content">
            <Box>
              <Typography variant="h4" component="h2">Capture the flag</Typography>
              <Typography variant="body2" color="textSecondary">Nights finished 1st</Typography>
            </Box>
          </AccordionSummary>
          <AccordionDetails id="flags-content">
            <Suspense fallback={<Box sx={{ height: 400 }} />}>
              <FlagMap rows={rows} />
            </Suspense>
          </AccordionDetails>
        </Accordion>
      )}

      <Link component={RouterLink} to="/seasons" underline="hover" sx={{ fontWeight: 700, alignSelf: 'flex-start', py: 1 }}>Past seasons</Link>
    </Stack>
  );
}
