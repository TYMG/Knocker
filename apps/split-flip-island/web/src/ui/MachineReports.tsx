// Machine problems (Matt, Nov 3): any team can report one from the machine page. Everyone sees
// the open reports there; admins get a push and see them on Admin home, where they take the
// machine out or clear the reports.
import { useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import TextField from '@mui/material/TextField';
import ReportProblemIcon from '@mui/icons-material/ReportProblem';
import { useAppDispatch, useLeague } from '../hooks';
import { team } from '../sample/league';
import { sample } from '../sample/slice';
import { clock } from '../sample/time';
import { MACHINE_PROBLEMS, type MachineProblem, type SMachine } from '../sample/types';
import { showToast } from '../store';

/** The open reports, as one warning. Nothing when there are none. */
export function MachineReportNote({ machine }: { machine: SMachine }) {
  const league = useLeague();
  const reports = machine.reports ?? [];
  if (reports.length === 0) return null;
  return (
    <Alert severity="warning" icon={<ReportProblemIcon />}>
      {reports.map((r) => (
        <Box key={r.id}>
          <b>Reported: {r.problem.toLowerCase()}</b>
          {r.note ? ` ("${r.note}")` : ''}, {team(league, r.teamId).teamName}, {clock(r.at)}
        </Box>
      ))}
      <Box sx={{ mt: 0.5 }}>An admin has been told.</Box>
    </Alert>
  );
}

/** "Report a problem" and its dialog, for a team. */
export function ReportMachineButton({ machine, teamId }: { machine: SMachine; teamId: string }) {
  const dispatch = useAppDispatch();
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<MachineProblem | ''>('');
  const [note, setNote] = useState('');
  const already = (machine.reports ?? []).some((r) => r.teamId === teamId);
  const send = () => {
    if (!problem) return;
    dispatch(sample.reportMachine({ machineId: machine.machineId, problem, note }));
    dispatch(showToast(`Thanks. The admins know about ${machine.name}.`));
    setOpen(false);
  };
  return (
    <>
      <Button variant="text" startIcon={<ReportProblemIcon />} disabled={already} onClick={() => { setProblem(''); setNote(''); setOpen(true); }} sx={{ alignSelf: 'flex-start' }}>
        {already ? 'You reported a problem' : 'Report a problem'}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <DialogTitle>Something wrong with {machine.name}?</DialogTitle>
          <DialogContent>
            <RadioGroup aria-label="What's wrong" value={problem} onChange={(e) => setProblem(e.target.value as MachineProblem)}>
              {MACHINE_PROBLEMS.map((p) => <FormControlLabel key={p} value={p} control={<Radio />} label={p} />)}
            </RadioGroup>
            <TextField label="A few words (optional)" value={note} onChange={(e) => setNote(e.target.value)} fullWidth autoComplete="off" slotProps={{ htmlInput: { maxLength: 120 } }} sx={{ mt: 1 }} />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" variant="contained" color="secondary" disabled={!problem}>Tell the admins</Button>
          </DialogActions>
        </Box>
      </Dialog>
    </>
  );
}
