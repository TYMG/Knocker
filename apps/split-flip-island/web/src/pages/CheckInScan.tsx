// Check in by QR code (Matt, Nov 4): the code on the bar TV and the check-in poster opens
// /check-in. A logged-in team lands straight on "I'm here" (the league admin still confirms, since
// the TV can be seen from anywhere); a team already in gets Lines and Post a score.
import { Link as RouterLink } from 'react-router';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useLeague, useMe } from '../hooks';
import { checkInWindow, nightStatus } from '../sample/league';
import Page from '../ui/Page';
import { CheckInCard } from './TeamHome';

export default function CheckInScan() {
  const league = useLeague();
  const me = useMe();
  if (!me.isTeam) return null; // TeamOnly shows "Log in first"
  const teamId = me.team.teamId;
  const win = checkInWindow(league);
  const night = nightStatus(league);
  if (league.checkIns[teamId]) {
    return (
      <Page title="You're checked in" subtitle={`${me.team.teamName} is here${night.open ? '. Have a great night.' : '. The night opens soon.'}`}>
        <Stack spacing={1.5}>
          <Button component={RouterLink} to="/lines" variant="contained" color="secondary" size="large">Get in line</Button>
          <Button component={RouterLink} to="/submit" variant="outlined" size="large">Post a score</Button>
        </Stack>
      </Page>
    );
  }
  if (!win.open) {
    return (
      <Page title="Check-in isn't open" subtitle={win.minutesToOpen > 0 ? `It opens 30 minutes before the night starts, in ${win.minutesToOpen - 30 > 0 ? `about ${win.minutesToOpen - 30} minutes` : 'a few minutes'}.` : 'There is no league night open right now.'}>
        <Button component={RouterLink} to="/" variant="contained" color="secondary" size="large">Go home</Button>
      </Page>
    );
  }
  return (
    <Page title="Check in" subtitle="Tap I'm here. The league admin confirms you, then lines and scores open.">
      <CheckInCard teamId={teamId} />
      <Typography variant="body2" color="textSecondary" sx={{ mt: 2 }}>Subbing tonight? Say who on the card first.</Typography>
    </Page>
  );
}
