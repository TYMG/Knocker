import { useEffect } from 'react';
import { Link as RouterLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useAppDispatch, useAppSelector, useLeague, useMe, useOutsider } from '../hooks';
import { setLive } from '../live/sync';
import { sample } from '../sample/slice';
import { until } from '../sample/time';
import { showToast } from '../store';
import { celebrate } from '../ui/celebrate';
import Page from '../ui/Page';

// Remembers, for this browser tab, that a team has seen the waiting notice, so ApprovalCheer can
// celebrate the moment it is let in.
const WAITING_KEY = 'sfi-was-waiting';

/** Leaves the live league for the sample one, where everything can be tried, and opens a page of it. */
export function TryDemoButton({ to = '/standings', variant = 'contained' }: { to?: string; variant?: 'contained' | 'outlined' }) {
  const navigate = useNavigate();
  return (
    <Button
      variant={variant}
      color={variant === 'contained' ? 'secondary' : undefined}
      size="large"
      onClick={() => {
        void setLive(false).then(() => navigate(to));
      }}
    >
      Try the demo
    </Button>
  );
}

/**
 * Pages about the live league itself (standings, teams, machines, the log). Only approved teams
 * and admins get them; everyone else is offered the demo, which has the same pages filled in
 * with a made-up league.
 */
export function MembersOnly() {
  const outsider = useOutsider();
  const me = useMe();
  if (!outsider) return <Outlet />;
  const waiting = me.role === 'team';
  return (
    <Page
      title="For players in the league"
      subtitle={
        waiting
          ? 'Once your team is approved, the standings, scores and lines open up here. Until then, the demo shows how it all works.'
          : 'Standings, scores and lines are only for teams in the league. The demo shows how it all works, with a made-up league.'
      }
    >
      <Stack spacing={1.5}>
        <TryDemoButton />
        {!waiting && (
          <>
            <Button component={RouterLink} to="/login" variant="outlined" size="large">
              Log in
            </Button>
            <Button component={RouterLink} to="/join" variant="outlined" size="large">
              Sign up your team
            </Button>
          </>
        )}
      </Stack>
    </Page>
  );
}

/** What a team sees everywhere until an admin approves it. */
export function WaitingForApproval() {
  const league = useLeague();
  const { team } = useMe();
  useEffect(() => {
    try {
      window.sessionStorage.setItem(WAITING_KEY, team.teamId);
    } catch {
      // Storage can be blocked. The team just misses the hearts.
    }
  }, [team.teamId]);
  return (
    <Alert severity="info">
      <Typography sx={{ fontWeight: 700 }}>Waiting for approval</Typography>
      The league checks every new team before it can play. You don't need to do anything, and this page updates on its own.
      {team.expiresAt ? ` If nobody approves it, this sign-up is deleted ${until(team.expiresAt, league.now)}.` : ''}
    </Alert>
  );
}

/** Hearts, once, when a team that was waiting for approval comes back approved. Draws nothing. */
export function ApprovalCheer() {
  const me = useMe();
  const dispatch = useAppDispatch();
  const approved = me.isTeam && me.team.status === 'approved';
  const teamId = me.team.teamId;
  useEffect(() => {
    if (!approved) return;
    try {
      if (window.sessionStorage.getItem(WAITING_KEY) !== teamId) return;
      window.sessionStorage.removeItem(WAITING_KEY);
    } catch {
      return;
    }
    dispatch(showToast("You're in! Your team is approved."));
    celebrate('approved');
  }, [approved, teamId, dispatch]);
  return null;
}

/**
 * Pages only a logged-in, approved team can use: lines, submit, challenges. An admin who is on a
 * team counts as that team. An admin with no team is sent to the admin version of the page.
 */
export function TeamOnly() {
  const me = useMe();
  const dispatch = useAppDispatch();
  const { pathname } = useLocation();
  if (me.isAdmin && !me.isTeam) {
    if (pathname.startsWith('/lines')) return <Navigate to="/admin/lines" replace />;
    if (pathname.startsWith('/submit')) return <Navigate to="/admin/enter-score" replace />;
    return (
      <Page title="This page is for a team" subtitle="You are logged in as an admin who is not on a team, so there is nothing of your own here.">
        <Button component={RouterLink} to="/admin" variant="contained" color="secondary" size="large">
          Go to Admin
        </Button>
      </Page>
    );
  }
  if (!me.isTeam) {
    return (
      <Page title="Log in first" subtitle="This page is for a team that is logged in.">
        <Stack spacing={1.5}>
          <Button component={RouterLink} to="/login" variant="contained" color="secondary" size="large">
            Log in
          </Button>
          <Button variant="outlined" size="large" onClick={() => dispatch(sample.setRole('team'))}>
            View as {me.team.teamName} (sample)
          </Button>
        </Stack>
      </Page>
    );
  }
  if (me.team.status === 'pending') {
    return (
      <Page title={me.team.teamName}>
        <WaitingForApproval />
      </Page>
    );
  }
  return <Outlet />;
}

/** Admin pages send anyone who is not an admin to the admin log-in, then back. */
export function AdminOnly() {
  const me = useMe();
  const { pathname } = useLocation();
  // Switching away from admin in the sample strip: the new role is already set and the app is on
  // its way home, so show nothing rather than sending them to the admin log-in.
  const switching = useAppSelector((s) => s.ui.pendingRole);
  if (!me.isAdmin && switching) return null;
  if (!me.isAdmin) return <Navigate to="/admin/login" replace state={{ next: pathname }} />;
  return <Outlet />;
}
