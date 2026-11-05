// The Machines tab in the bottom bar (/machines), Matt, Nov 5: every machine, with what's in play
// tonight first, each one's rule sheet and tutorial, and the season's stats side by side.
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useLeague } from '../hooks';
import { currentWeek, machineStats } from '../sample/league';
import MachineArt from '../ui/MachineArt';
import Page from '../ui/Page';
import { Row, RowCard, RowText } from '../ui/Rows';
import Section from '../ui/Section';
import Tag from '../ui/Tag';
import MachineTable from './standings/MachineTable';

export default function Machines() {
  const league = useLeague();
  const week = currentWeek(league);
  const inPlay = (id: string) => week.machineIds.includes(id) && !week.out[id];
  const machines = [...league.machines].sort((a, b) => Number(inPlay(b.machineId)) - Number(inPlay(a.machineId)) || a.name.localeCompare(b.name));
  return (
    <Page width="wide" title="Machines" subtitle="Scores, stats and how to play each one. Post a score from Lines, after your game.">
      <Stack spacing={4}>
        <RowCard>
          {machines.map((m) => {
            const picked = week.machineIds.includes(m.machineId);
            const games = machineStats(league, m.machineId).season?.games ?? 0;
            return (
              <Row key={m.machineId} to={`/machines/${m.machineId}`}>
                <MachineArt machine={m} size={44} />
                <RowText primary={m.name} secondary={`${games} ${games === 1 ? 'game' : 'games'} this season`} />
                <Box sx={{ flexShrink: 0 }}>
                  {picked && week.out[m.machineId] ? <Tag tone="warn">Out tonight</Tag> : picked ? <Tag tone="good">In play</Tag> : null}
                </Box>
              </Row>
            );
          })}
        </RowCard>
        <Section title="Machine stats">
          <MachineTable />
        </Section>
        {machines.some((m) => m.guide?.rules || m.guide?.video) && (
          <Section title="How to play them">
            <Stack spacing={0.75}>
              {machines.filter((m) => m.guide?.rules || m.guide?.video).map((m) => (
                <Typography key={m.machineId}>
                  <b>{m.name}:</b>{' '}
                  {m.guide?.rules && <Link href={m.guide.rules} target="_blank" rel="noopener noreferrer">Rule sheet</Link>}
                  {m.guide?.rules && m.guide?.video && ' · '}
                  {m.guide?.video && <Link href={m.guide.video} target="_blank" rel="noopener noreferrer">Tutorial video</Link>}
                </Typography>
              ))}
            </Stack>
          </Section>
        )}
      </Stack>
    </Page>
  );
}
