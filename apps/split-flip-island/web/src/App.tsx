import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import PastSeasons, { PastSeason } from './pages/PastSeasons';
import { startOutbox } from './live/outbox';
import AdminCodeDialog from './ui/AdminCodeDialog';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { refreshLive, startLiveRefresh } from './live/sync';
import { showToast } from './store';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { useAppDispatch, useAppSelector, useLeague, useMe } from './hooks';
import { sample } from './sample/slice';
import { setPendingRole } from './store';
import BareLayout from './layout/BareLayout';
import { AdminOnly, MembersOnly, TeamOnly } from './layout/guards';
import PlayerLayout from './layout/PlayerLayout';
import Challenges from './pages/Challenges';
import LoveDrAnalysis from './pages/LoveDrAnalysis';
import FrontDoor from './pages/FrontDoor';
import LineJoin from './pages/LineJoin';
import Lines from './pages/Lines';
import LogIn from './pages/Login';
import Solo from './pages/Solo';
import TeamSetup from './pages/TeamSetup';
import Waitlist from './pages/admin/Waitlist';
import Machine from './pages/Machine';
import SignUp from './pages/SignUp';
import Submit from './pages/Submit';
import TeamHome from './pages/TeamHome';
import CheckInScan from './pages/CheckInScan';
import { AccountHome, CreateAccount, ResetPassword, StartTeam } from './pages/Account';
import AdminPlayers from './pages/admin/Players';
import PlayerCareer from './pages/PlayerCareer';
import TeamPage from './pages/TeamPage';
import Tour from './pages/Tour';
import Tv from './pages/Tv';
import AdminHome from './pages/admin/AdminHome';
import AdminLines from './pages/admin/AdminLines';
import RunFinals from './pages/admin/RunFinals';
import Texts from './pages/admin/Texts';
import LeagueSetup from './pages/admin/LeagueSetup';
import Settings from './pages/Settings';
import CheckInGate from './layout/CheckInGate';
import AdminLogIn from './pages/admin/AdminLogin';
import CheckIn from './pages/admin/CheckIn';
import EnterScore from './pages/admin/EnterScore';
import Lineup from './pages/admin/Lineup';
import Machines from './pages/admin/Machines';
import Message from './pages/admin/Message';
import NightSettings from './pages/admin/NightSettings';
import ScoreDetail from './pages/admin/ScoreDetail';
import Scores from './pages/admin/Scores';
import TeamDetail from './pages/admin/TeamDetail';
import Teams from './pages/admin/Teams';
import WeekDetail from './pages/admin/WeekDetail';

// Season Wrapped brings GSAP with it, so it downloads only when someone opens it.
const Wrapped = lazy(() => import('./pages/Wrapped'));
import Weeks from './pages/admin/Weeks';
import Finals from './pages/standings/Finals';
import LeagueLog from './pages/standings/LeagueLog';
import Bonus from './pages/standings/Bonus';
import MachinesPage from './pages/Machines';
import Season from './pages/standings/Season';
import StandingsLayout from './pages/standings/StandingsLayout';
import Tonight from './pages/standings/Tonight';

/**
 * "/" is the team's home once logged in, the standings for an admin who is not on a team, and
 * the front door for everyone else.
 */
function Root() {
  const me = useMe();
  const soloId = useLeague().mySoloId;
  // Part way through switching away from admin (FinishRoleSwitch): wait for the new role, or an
  // admin's redirect to the standings would win the race and the team would land there.
  const switching = useAppSelector((s) => s.ui.pendingRole);
  if (switching) return null;
  if (me.isTeam) return <TeamHome />;
  // A solo player on the waitlist: their page is the partner finder.
  if (soloId) return <Navigate to="/solo" replace />;
  if (me.isAdmin) return <Navigate to="/standings" replace />;
  return <FrontDoor />;
}

/**
 * Second half of switching away from admin in the sample strip. The strip sends the app home
 * first; once the address is no longer an admin page, this changes who you are. It lives here,
 * above the page frames, because the strip itself is replaced when the frame changes.
 */
/** Keeps the live league fresh while the Live switch is on. */
function LiveRefresh() {
  useEffect(() => startLiveRefresh(), []);
  // Scores kept on the phone while there was no signal go out on their own (live/outbox.ts).
  const dispatch = useAppDispatch();
  useEffect(() => startOutbox((x) => {
    void refreshLive();
    dispatch(showToast(`Your ${x.machineName} score went in.`));
  }), [dispatch]);
  return null;
}

function FinishRoleSwitch() {
  const pending = useAppSelector((s) => s.ui.pendingRole);
  const { pathname } = useLocation();
  const dispatch = useAppDispatch();
  useEffect(() => {
    if (!pending || pathname.startsWith('/admin')) return;
    // The role was set when the switch started (SampleBar); now home, the switch is done.
    dispatch(setPendingRole(null));
  }, [pending, pathname, dispatch]);
  return null;
}

/**
 * On the live league, the pages wait for the first load from the server. Otherwise a page
 * opened straight from its address would see the sample league for a moment (and an admin page
 * would send you to the log-in).
 */
function LiveLoading() {
  const live = useAppSelector((s) => s.live);
  if (!live.on || live.version > 0 || live.error) return null;
  return (
    <Box role="status" sx={{ position: 'fixed', inset: 0, zIndex: 2000, display: 'grid', placeItems: 'center', bgcolor: 'background.default' }}>
      <Typography sx={{ fontWeight: 700 }}>Loading the live league…</Typography>
    </Box>
  );
}

function LiveReady({ children }: { children: ReactNode }) {
  const live = useAppSelector((s) => s.live);
  return !live.on || live.version > 0 || live.error ? <>{children}</> : null;
}

// Every address in the app. sample/tour.ts describes each page; keep the two in step.
export default function App() {
  return (
    <BrowserRouter>
      <FinishRoleSwitch />
      <LiveRefresh />
      <AdminCodeDialog />
      <LiveLoading />
      <LiveReady>
      <Routes>
        <Route element={<PlayerLayout />}>
          <Route path="/" element={<Root />} />
          <Route path="/join" element={<SignUp />} />
          <Route path="/login" element={<LogIn />} />
          <Route path="/account" element={<AccountHome />} />
          <Route path="/account/new" element={<CreateAccount />} />
          <Route path="/account/team" element={<StartTeam />} />
          <Route path="/account/reset" element={<ResetPassword />} />
          <Route path="/solo" element={<Solo />} />
          <Route path="/tour" element={<Tour />} />
          {/* Past seasons are history, open to anyone (Matt, Nov 2). */}
          <Route path="/seasons" element={<PastSeasons />} />
          <Route path="/seasons/:seasonId" element={<PastSeason />} />
          <Route path="/settings" element={<Settings />} />

          {/* About the league itself: anyone in the sample; in the live league, only its players */}
          <Route element={<MembersOnly />}>
            <Route path="/standings" element={<StandingsLayout />}>
              <Route index element={<Tonight />} />
              <Route path="season" element={<Season />} />
              <Route path="bonus" element={<Bonus />} />
              <Route path="finals" element={<Finals />} />
              {/* Moved Nov 5: machines to the bottom bar, the recaps into Season. */}
              <Route path="machines" element={<Navigate to="/machines" replace />} />
              <Route path="recaps" element={<RecapsMoved />} />
              <Route path="log" element={<LeagueLog />} />
            </Route>
            <Route path="/teams/:teamId" element={<TeamPage />} />
            <Route path="/players/:playerId" element={<PlayerCareer />} />
            <Route path="/machines" element={<MachinesPage />} />
            <Route path="/machines/:machineId" element={<Machine />} />
          </Route>

          {/* A logged-in team */}
          <Route element={<TeamOnly />}>
            <Route element={<CheckInGate />}>
              <Route path="/lines" element={<Lines />} />
              <Route path="/lines/join/:machineId" element={<LineJoin />} />
              <Route path="/submit" element={<Submit />} />
            </Route>
            <Route path="/check-in" element={<CheckInScan />} />
            <Route path="/team/setup" element={<TeamSetup />} />
            <Route path="/challenges" element={<Challenges />} />
            <Route path="/love-dr" element={<LoveDrAnalysis />} />
            <Route path="/wrapped" element={<Suspense fallback={null}><Wrapped /></Suspense>} />
          </Route>
          {/* The page's first name. Old links still work. */}
          <Route path="/call-outs" element={<Navigate to="/challenges" replace />} />

          {/* An admin: the same frame and bottom bar as a team, plus the Admin tab */}
          <Route path="/admin/login" element={<AdminLogIn />} />
          <Route element={<AdminOnly />}>
            <Route path="/admin" element={<AdminHome />} />
            <Route path="/admin/check-in" element={<CheckIn />} />
            <Route path="/admin/scores" element={<Scores />} />
            <Route path="/admin/scores/:scoreId" element={<ScoreDetail />} />
            <Route path="/admin/enter-score" element={<EnterScore />} />
            <Route path="/admin/message" element={<Message />} />
            <Route path="/admin/lines" element={<AdminLines />} />
            <Route path="/admin/lineup" element={<Lineup />} />
            <Route path="/admin/night" element={<NightSettings />} />
            <Route path="/admin/teams" element={<Teams />} />
            <Route path="/admin/teams/:teamId" element={<TeamDetail />} />
            <Route path="/admin/waitlist" element={<Waitlist />} />
            <Route path="/admin/weeks" element={<Weeks />} />
            <Route path="/admin/weeks/:week" element={<WeekDetail />} />
            <Route path="/admin/machines" element={<Machines />} />
            <Route path="/admin/players" element={<AdminPlayers />} />
            <Route path="/admin/finals" element={<RunFinals />} />
            <Route path="/admin/texts" element={<Texts />} />
            <Route path="/admin/league" element={<LeagueSetup />} />
          </Route>
        </Route>

        <Route element={<BareLayout />}>
          <Route path="/tv" element={<Tv />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </LiveReady>
    </BrowserRouter>
  );
}

/** Old recap links (/standings/recaps#week-3) land on the same recap inside Season. */
function RecapsMoved() {
  const { hash } = useLocation();
  return <Navigate to={`/standings/season${hash || '#recaps'}`} replace />;
}
