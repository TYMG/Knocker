// Admin home: machine problems players reported (Matt, Nov 3). Take the machine out for the
// night, or clear the reports once it's fixed. Shown only when there are any.
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { Link as RouterLink } from 'react-router';
import { useAppDispatch, useLeague } from '../../hooks';
import { isDown, nightStatus, team } from '../../sample/league';
import { sample } from '../../sample/slice';
import { clock } from '../../sample/time';
import { showToast } from '../../store';
import Section from '../../ui/Section';

export default function MachineProblems() {
  const league = useLeague();
  const dispatch = useAppDispatch();
  const night = nightStatus(league);
  const reported = league.machines.filter((m) => (m.reports ?? []).length > 0);
  if (reported.length === 0) return null;
  return (
    <Section title="Machine problems">
      <Stack spacing={1.5}>
        {reported.map((m) => {
          const canTakeOut = night.open && night.week.machineIds.includes(m.machineId) && !night.week.out[m.machineId] && !isDown(night.week, m.machineId);
          const first = m.reports![0]!;
          return (
            <Card key={m.machineId} sx={{ p: 2, borderColor: 'warning.main', borderLeftWidth: 5 }}>
              <Typography variant="h4" component="h3" sx={{ mb: 0.5 }}>{m.name}</Typography>
              {m.reports!.map((r) => (
                <Typography key={r.id}>
                  <b>{r.problem}</b>{r.note ? `: "${r.note}"` : ''} <Typography component="span" color="textSecondary">({team(league, r.teamId).teamName}, {clock(r.at)})</Typography>
                </Typography>
              ))}
              <Stack direction="row" spacing={1} sx={{ mt: 1.5, flexWrap: 'wrap', rowGap: 1 }}>
                {canTakeOut && (
                  <Button variant="contained" color="secondary" onClick={() => {
                    dispatch(sample.setMachineInPlay({ week: night.week.week, machineId: m.machineId, inPlay: false, reason: first.problem.toLowerCase() }));
                    dispatch(sample.clearMachineReports(m.machineId));
                    dispatch(showToast(`${m.name} is down. Its scores still count; the downtime clock is running.`));
                  }}>Take it down</Button>
                )}
                <Button variant="outlined" onClick={() => {
                  dispatch(sample.clearMachineReports(m.machineId));
                  dispatch(showToast(`Cleared the reports on ${m.name}.`));
                }}>It's fine now</Button>
                <Button component={RouterLink} to={`/machines/${m.machineId}`}>Machine page</Button>
              </Stack>
            </Card>
          );
        })}
      </Stack>
    </Section>
  );
}
