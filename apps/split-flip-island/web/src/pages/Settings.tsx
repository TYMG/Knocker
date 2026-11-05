// Settings: everything a person can turn on or off, in one place (the gear in the top bar).
// Look and motion are kept on this phone or computer. Texts belong to the team, so they follow
// the team to any phone. Admins also get the quiet "started a turn" notes here.
import { Link as RouterLink, useNavigate } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import FormControlLabel from '@mui/material/FormControlLabel';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Tabs from '@mui/material/Tabs';
import Tab from '@mui/material/Tab';
import Switch from '@mui/material/Switch';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useColorScheme } from '@mui/material/styles';
import BrightnessAutoIcon from '@mui/icons-material/BrightnessAuto';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import LightModeIcon from '@mui/icons-material/LightMode';
import LogoutIcon from '@mui/icons-material/Logout';
import type { ReactNode } from 'react';
import { useAppDispatch, useAppSelector, useLeague, useMe } from '../hooks';
import { sample } from '../sample/slice';
import { setCalm, setDrPopups, showToast } from '../store';
import { setBlipsMuted, useBlipsMuted } from '../ui/turnClock';
import Page from '../ui/Page';
import Section from '../ui/Section';
import { TextsSetting } from '../ui/TextsParts';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { pinProblem } from '../../../shared/pin';
import { live, tokens } from '../live/client';
import PushToggle from '../ui/PushToggle';
import Alert from '@mui/material/Alert';
import PhotoPicker, { type PickedPhoto } from '../ui/PhotoPicker';
import TeamAvatar from '../ui/TeamAvatar';
import { refreshLive } from '../live/sync';
import { teamPhoto } from '../sample/art';
import { BUG_REPORT_URL } from '../ui/bugReport';
import { AccountSettings, useAccount } from './Account';

export default function Settings() {
  const me = useMe();
  const league = useLeague();
  const { player } = useAccount();
  // A player account with no team yet hears about a partner's invite (Nov 4).
  const playerOnly = !me.isTeam && !league.mySoloId && (!!league.myPlayerId || !!tokens.player());
  // Two tabs when logged in to a player account (Matt, Nov 5): the app, and the account.
  const [tab, setTab] = useState<'app' | 'account'>('app');
  const app = (
    <Stack spacing={4}>
      <LookSection />
      <MotionSection />
      {(me.isTeam || me.isAdmin || !!league.mySoloId || playerOnly) && (
        <Section title="Alerts">
          <Stack spacing={1.5}>
            {me.isTeam && <PushToggle what={`Your turn on a machine, a challenge, being checked in, the night opening and messages from the league${me.isAdmin ? ', and machine problems players report' : ''}.`} />}
            {me.isAdmin && !me.isTeam && <PushToggle what="Machine problems players report." />}
            {playerOnly && <PushToggle what="A team invite from your partner, and when they say yes." />}
            {!!league.mySoloId && !me.isTeam && <PushToggle what="A match, a request to pair up, and when you're a team." />}
            {me.isTeam && <TextsSetting team={me.team} />}
            {me.isTeam && <DrPopupsSetting />}
            {me.isAdmin && <BlipsSetting />}
          </Stack>
        </Section>
      )}
      {me.isTeam && (
        <Section title="Your team">
          <Typography color="textSecondary">The team's name, photo and PIN are in <b>Team settings</b> on your team page.</Typography>
          <Button component={RouterLink} to={`/teams/${me.team.teamId}#team-settings`} sx={{ mt: 1, minHeight: 44 }}>Team settings</Button>
        </Section>
      )}
      {!player && <AccountSection loggedIn={me.isTeam || me.isAdmin} who={me.isAdmin ? `admin ${league.adminName}` : me.isTeam ? me.team.teamName : ''} />}
      <Section title="Help">
        <Typography color="textSecondary">Something broken, or an idea for the app?</Typography>
        <Link href={BUG_REPORT_URL} target="_blank" rel="noopener" sx={{ display: 'inline-block', mt: 1, py: 1, fontWeight: 700 }}>
          Report a bug or send feedback
        </Link>
      </Section>
    </Stack>
  );
  return (
    <Page title="Settings">
      {player ? (
        <>
          <Tabs value={tab} onChange={(_, v: 'app' | 'account') => setTab(v)} variant="fullWidth" aria-label="Settings" sx={{ borderBottom: 1, borderColor: 'divider', mb: 3 }}>
            <Tab value="app" label="App" />
            <Tab value="account" label="Account" />
          </Tabs>
          {tab === 'app' ? app : (
            <Stack spacing={4}>
              <PlayerAccountPart />
              <AccountSection loggedIn={me.isTeam || me.isAdmin} who={me.isAdmin ? `admin ${league.adminName}` : me.isTeam ? me.team.teamName : ''} />
            </Stack>
          )}
        </>
      ) : app}
    </Page>
  );
}

function Row({ title, note, control, children }: { title: string; note: ReactNode; control?: ReactNode; children?: ReactNode }) {
  return (
    <Card variant="outlined" sx={{ p: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 700 }}>{title}</Typography>
          <Typography variant="body2" color="textSecondary">{note}</Typography>
        </Box>
        {control}
      </Box>
      {children}
    </Card>
  );
}

function LookSection() {
  const { mode, setMode } = useColorScheme();
  const current = mode ?? 'system';
  return (
    <Section title="Look">
      <Row title="Light or dark" note="Auto follows your phone's own setting.">
        <ToggleButtonGroup
          exclusive
          fullWidth
          value={current}
          onChange={(_, v: 'light' | 'dark' | 'system' | null) => v && setMode(v)}
          aria-label="Light or dark"
          sx={{ mt: 1.5, '& .MuiToggleButton-root': { minHeight: 44, gap: 0.75, textTransform: 'none', fontWeight: 700 } }}
        >
          <ToggleButton value="dark"><DarkModeIcon fontSize="small" />Dark</ToggleButton>
          <ToggleButton value="light"><LightModeIcon fontSize="small" />Light</ToggleButton>
          <ToggleButton value="system"><BrightnessAutoIcon fontSize="small" />Auto</ToggleButton>
        </ToggleButtonGroup>
      </Row>
    </Section>
  );
}

function MotionSection() {
  const calm = useAppSelector((s) => s.ui.calm);
  const dispatch = useAppDispatch();
  return (
    <Section title="Motion">
      <Row
        title="Effects"
        note="Confetti, drifting pinballs, rolling numbers and big animations. Turning this off also keeps Doc's pop-ups away. If your phone is set to reduce motion, effects stay off."
        control={<Switch checked={!calm} onChange={(e) => { dispatch(setCalm(!e.target.checked)); dispatch(showToast(e.target.checked ? 'Effects are back on.' : 'Effects off. No confetti or big animations.')); }} slotProps={{ input: { 'aria-label': 'Effects' } }} />}
      />
    </Section>
  );
}

function DrPopupsSetting() {
  const popups = useAppSelector((s) => s.ui.drPopups);
  const dispatch = useAppDispatch();
  return (
    <Row
      title="Pop-ups from Doc"
      note="Doctor's orders after you check in, at 20 minutes left and when the night closes."
      control={<Switch checked={popups} onChange={(e) => dispatch(setDrPopups(e.target.checked))} slotProps={{ input: { 'aria-label': 'Pop-ups from Doc' } }} />}
    />
  );
}

function BlipsSetting() {
  const muted = useBlipsMuted();
  return (
    <Row
      title="Started-a-turn notes (admin)"
      note="A quick note when a team starts a turn. Check-ins and forfeits always pop up."
      control={<Switch checked={!muted} onChange={(e) => setBlipsMuted(!e.target.checked)} slotProps={{ input: { 'aria-label': 'Started-a-turn notes' } }} />}
    />
  );
}

function AccountSection({ loggedIn, who }: { loggedIn: boolean; who: string }) {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  if (!loggedIn) {
    return (
      <Section title="Account">
        <Typography color="textSecondary">Log in to your team for reminder texts and Doc's pop-ups.</Typography>
        <Link href="/login" sx={{ display: 'inline-block', mt: 1, py: 1, fontWeight: 700 }} onClick={(e) => { e.preventDefault(); navigate('/login'); }}>Log in</Link>
      </Section>
    );
  }
  return (
    <Section title="Account">
      <Typography color="textSecondary" sx={{ mb: 1 }}>Logged in as {who}.</Typography>
      <Button variant="outlined" startIcon={<LogoutIcon />} sx={{ minHeight: 44 }} onClick={() => { navigate('/'); dispatch(sample.logOut()); }}>
        Log out
      </Button>
    </Section>
  );
}

const pinInput = { htmlInput: { inputMode: 'numeric', pattern: '[0-9]*', maxLength: 4, autoComplete: 'off' } } as const;
const digits = (v: string) => v.replace(/\D/g, '').slice(0, 4);

/** Team: change the shared PIN. Needs the current one; the admin's temporary PIN counts. */
export function ChangePinSection() {
  const dispatch = useAppDispatch();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [tried, setTried] = useState(false);
  const liveOn = useAppSelector((x) => x.live.on);
  const [failed, setFailed] = useState('');
  const errors = {
    current: /^\d{4}$/.test(current) ? '' : 'Your current 4-digit PIN.',
    next: pinProblem(next),
    again: !again ? 'Type the new PIN again.' : again !== next ? 'The two PINs do not match.' : next === current ? "That's the PIN you have now." : ''
  };
  const save = () => {
    setTried(true);
    if (errors.current || errors.next || errors.again) return;
    const done = () => {
      dispatch(showToast('PIN changed. Both of you use the new one next time you log in.'));
      setCurrent(''); setNext(''); setAgain(''); setTried(false); setFailed('');
    };
    // The sample league keeps no PINs; the live league checks the current PIN first.
    if (liveOn) live.changePin(current, next).then(done).catch((err: Error) => setFailed(err.message));
    else done();
  };
  const err = (k: keyof typeof errors) => (tried && errors[k] ? { error: true, helperText: errors[k] } : {});
  return (
    <Section title="Change PIN">
      <Card variant="outlined" sx={{ p: 2 }}>
        <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
          You both share one PIN. Got a temporary PIN from the admin? Type it as the current one.
        </Typography>
        <Stack spacing={2}>
          <TextField label="Current PIN" type="password" value={current} onChange={(e) => setCurrent(digits(e.target.value))} slotProps={pinInput} {...err('current')} />
          <TextField label="New PIN" type="password" value={next} onChange={(e) => setNext(digits(e.target.value))} slotProps={pinInput} {...err('next')} />
          <TextField label="New PIN again" type="password" value={again} onChange={(e) => setAgain(digits(e.target.value))} slotProps={pinInput} {...err('again')} />
          {failed && <Typography role="alert" sx={{ color: 'secondary.main', fontWeight: 700 }}>{failed}</Typography>}
          <Button variant="contained" onClick={save} sx={{ minHeight: 44 }}>Change PIN</Button>
        </Stack>
      </Card>
    </Section>
  );
}


/** A team's photo, changed any time after it's approved. It shows at once; an admin can still take it down. */
export function TeamPhotoSection() {
  const { team } = useMe();
  const liveOn = useAppSelector((s) => s.live.on);
  const dispatch = useAppDispatch();
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const save = () => {
    if (!photo?.photo) return;
    if (!liveOn) {
      dispatch(sample.setTeamPhoto({ photo: photo.photo }));
      dispatch(showToast('New team photo saved.'));
      setPhoto(null);
      return;
    }
    setBusy(true); setFailed('');
    live.changeTeamPhoto(photo.photo)
      .then(async () => { await refreshLive(); dispatch(showToast('New team photo saved.')); setPhoto(null); })
      .catch((e: Error) => setFailed(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <Section title="Team photo">
      <Card variant="outlined" sx={{ p: 2 }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center', mb: 1.5 }}>
          <TeamAvatar team={team} size={72} />
          <Typography variant="body2" color="textSecondary">Shows next to your name in the standings, on your team page and on the bar TV. Keep it friendly: the league can take a photo down.</Typography>
        </Stack>
        <PhotoPicker value={photo} onChange={setPhoto} standIn={teamPhoto(team.teamName)} hint="Both of you in the frame works best." facing="user" />
        {failed && <Alert severity="error" sx={{ mt: 1 }}>{failed}</Alert>}
        <Button variant="contained" disabled={!photo?.photo || busy} onClick={save} sx={{ mt: 1.5 }}>{busy ? 'Saving…' : 'Save the new photo'}</Button>
      </Card>
    </Section>
  );
}

/** A player's own account (Nov 4): private career, password, delete. Only when logged in to one. */
function PlayerAccountPart() {
  const { player, reload } = useAccount();
  if (!player) return null;
  return (
    <>
      <Typography>
        Logged in to your player account as <b>{player.name}</b>. <Link component={RouterLink} to="/account" sx={{ fontWeight: 700 }}>Your account</Link> · <Link component={RouterLink} to={`/players/${player.playerId}`} sx={{ fontWeight: 700 }}>Your career</Link>
      </Typography>
      <AccountSettings player={player} onChange={reload} />
    </>
  );
}
