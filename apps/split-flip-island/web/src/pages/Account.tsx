// Player accounts (Matt, Nov 4): each person can have their own account, logged in with phone and
// password, and their career follows them from team to team and season to season. Optional: a
// player can play "team only", and then only the team is tracked.
//
//   /account        your account: your team, invites from a partner, your career, settings
//   /account/new    make an account
//   /account/team   start a team: invite your partner (they have an account) or add them as team only
//   /account/reset  forgot your password: a texted code
//
// In the sample nothing is sent anywhere: a new account is made in this tab only, and any phone
// and password logs you in as Riley.
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import Visibility from '@mui/icons-material/Visibility';
import VisibilityOff from '@mui/icons-material/VisibilityOff';
import { passwordProblem, PASSWORD_MIN } from '../../../shared/password';
import { pinProblem } from '../../../shared/pin';
import { nameProblem } from '../../../shared/moderation';
import { PLAYER_NAME_MAX, PRONOUNS_MAX } from '../../../shared/types';
import { useAppDispatch, useLeague, useLiveOn, useMe } from '../hooks';
import { formatPhoneInput } from '../lib/format';
import { live, tokens, type InviteView, type PlayerView } from '../live/client';
import { refreshLive } from '../live/sync';
import { teamPhoto } from '../sample/art';
import { findTeamByName } from '../sample/league';
import { sample } from '../sample/slice';
import { showToast } from '../store';
import Page from '../ui/Page';
import PhotoPicker, { type PickedPhoto } from '../ui/PhotoPicker';
import Section from '../ui/Section';
import PushToggle from '../ui/PushToggle';
import TeamAvatar from '../ui/TeamAvatar';
import { TextsLinks } from '../ui/TextsParts';

const digits = (x: string) => x.replace(/\D/g, '');
const phoneInput = { htmlInput: { inputMode: 'tel', autoComplete: 'tel-national' } } as const;

/** Why "team only" is a real choice, in one plain sentence (Matt, Nov 4). */
export const TEAM_ONLY_NOTE = 'Team only means only your team is tracked. Your own stats, badges and seasons won\'t follow you to another team or season. You can make an account any time.';

/** The account you're logged in as, if any: from the server (live) or the sample. */
export function useAccount() {
  const liveOn = useLiveOn();
  const league = useLeague();
  const [live_, setLive] = useState<{ player?: PlayerView; invites?: { received: InviteView[]; sent: InviteView[] }; loading: boolean }>({ loading: liveOn && !!tokens.player() });
  const reload = useCallback(() => {
    if (!liveOn || !tokens.player()) { setLive({ loading: false }); return; }
    Promise.all([live.me(), live.invites()])
      .then(([me, invites]) => setLive({ player: me.player, invites, loading: false }))
      .catch(() => setLive({ loading: false }));
  }, [liveOn]);
  useEffect(() => { reload(); }, [reload]);
  if (liveOn) return { ...live_, reload };
  const p = league.players?.find((x) => x.playerId === league.myPlayerId);
  return { player: p ? { playerId: p.playerId, name: p.name, pronouns: p.pronouns, private: !!p.private } : undefined, invites: { received: [], sent: [] }, loading: false, reload };
}

/** A password box with show/hide and the rules, checked as you type. */
export function PasswordField({ id, label, value, onChange, phone = '', check = true, autoComplete = 'new-password', tried }: { id: string; label: string; value: string; onChange: (v: string) => void; phone?: string; check?: boolean; autoComplete?: string; tried?: boolean }) {
  const [show, setShow] = useState(false);
  const problem = check && value ? passwordProblem(value, phone) : '';
  return (
    <TextField
      id={id} label={label} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)}
      error={!!problem && (tried || value.length >= PASSWORD_MIN)}
      helperText={check ? problem || `At least ${PASSWORD_MIN} characters. A short sentence is easy to remember and hard to guess.` : undefined}
      slotProps={{
        htmlInput: { autoComplete, maxLength: 128 },
        input: { endAdornment: <InputAdornment position="end"><IconButton aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)} edge="end">{show ? <VisibilityOff /> : <Visibility />}</IconButton></InputAdornment> }
      }}
    />
  );
}

const Failed = ({ text }: { text: string }) => (text ? <Typography role="alert" sx={{ color: 'secondary.main', fontWeight: 700 }}>{text}</Typography> : null);

// ---------- Make an account ----------

export function CreateAccount() {
  const liveOn = useLiveOn();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [pronouns, setPronouns] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const errors = {
    name: !name.trim() ? 'Type your first name.' : nameProblem(name.trim(), 'person'),
    phone: digits(phone).length === 10 ? '' : 'Enter all 10 digits.',
    password: passwordProblem(password, phone),
    again: again === password ? '' : "The two passwords don't match."
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (Object.values(errors).some(Boolean)) return;
    if (!liveOn) {
      dispatch(sample.sampleCreatePlayer({ name: name.trim(), pronouns: pronouns.trim() }));
      dispatch(showToast(`Welcome, ${name.trim()}! In the demo, nothing is saved.`));
      navigate('/account');
      return;
    }
    setBusy(true); setFailed('');
    live.createPlayer({ name: name.trim(), pronouns: pronouns.trim(), phone: digits(phone), password })
      .then(() => { dispatch(showToast(`Welcome, ${name.trim()}!`)); navigate('/account'); })
      .catch((err: Error) => setFailed(err.message))
      .finally(() => setBusy(false));
  };
  return (
    <Page title="Make your player account" subtitle="Your own stats, badges and seasons follow you, whoever your partner is.">
      <Box component="form" noValidate onSubmit={submit}>
        <Stack spacing={2}>
          <TextField id="acct-name" label="Your first name" value={name} onChange={(e) => setName(e.target.value.slice(0, PLAYER_NAME_MAX))} error={tried && !!errors.name} helperText={tried && errors.name ? errors.name : ' '} slotProps={{ htmlInput: { autoComplete: 'given-name' } }} />
          <TextField id="acct-pronouns" label="Pronouns (optional)" value={pronouns} onChange={(e) => setPronouns(e.target.value.slice(0, PRONOUNS_MAX))} placeholder="she/her, he/him, they/them" />
          <TextField id="acct-phone" label="Phone number" value={phone} onChange={(e) => setPhone(formatPhoneInput(e.target.value))} error={tried && !!errors.phone} helperText={tried && errors.phone ? errors.phone : 'You log in with it. Never shown to anyone, and kept only while you have an account.'} slotProps={phoneInput} />
          <PasswordField id="acct-password" label="Password" value={password} onChange={setPassword} phone={phone} tried={tried} />
          <TextField id="acct-again" label="Password again" type="password" value={again} onChange={(e) => setAgain(e.target.value)} error={tried && !!errors.again} helperText={tried && errors.again ? errors.again : ' '} slotProps={{ htmlInput: { autoComplete: 'new-password' } }} />
          <Failed text={failed} />
          <Button type="submit" variant="contained" color="secondary" size="large" disabled={busy}>Make my account</Button>
          {!liveOn && <Typography variant="body2" color="textSecondary">This is the demo: nothing is sent or saved.</Typography>}
        </Stack>
      </Box>
      <Typography sx={{ mt: 3 }}>
        Already have one? <Link component={RouterLink} to="/login" sx={{ fontWeight: 700 }}>Log in</Link>
      </Typography>
    </Page>
  );
}

// ---------- Log in (a part of /login) ----------

export function PlayerLogIn() {
  const liveOn = useLiveOn();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (digits(phone).length !== 10 || !password) { setFailed('Type your phone number and password.'); return; }
    if (!liveOn) {
      dispatch(sample.sampleLogInPlayer());
      dispatch(showToast('Logged in as Riley'));
      navigate('/');
      return;
    }
    setBusy(true); setFailed('');
    live.logInPlayer(digits(phone), password)
      .then(async (r) => { await refreshLive(); dispatch(showToast(`Logged in as ${r.player.name}`)); navigate(r.player.mustChange || !r.team ? '/account' : '/'); })
      .catch((err: Error) => setFailed(err.message))
      .finally(() => setBusy(false));
  };
  return (
    <Box component="form" noValidate onSubmit={submit}>
      <Stack spacing={2}>
        <TextField id="player-phone" label="Phone number" value={phone} onChange={(e) => setPhone(formatPhoneInput(e.target.value))} slotProps={{ htmlInput: { inputMode: 'tel', autoComplete: 'username' } }} />
        <PasswordField id="player-password" label="Password" value={password} onChange={setPassword} check={false} autoComplete="current-password" />
        <Failed text={failed} />
        <Button type="submit" variant="contained" color="secondary" size="large" disabled={busy}>Log in with my account</Button>
        <Typography variant="body2">
          <Link component={RouterLink} to="/account/reset" state={{ phone }} sx={{ fontWeight: 700 }}>Forgot your password?</Link>
          {' · '}
          <Link component={RouterLink} to="/account/new" sx={{ fontWeight: 700 }}>Make an account</Link>
        </Typography>
        {!liveOn && <Typography variant="body2" color="textSecondary">This is demo data: any phone and password log you in as Riley.</Typography>}
      </Stack>
    </Box>
  );
}

// ---------- Forgot your password ----------

export function ResetPassword() {
  const liveOn = useLiveOn();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  // The phone typed on the log-in page comes along, so it needn't be typed twice.
  const handed = (useLocation().state as { phone?: string } | null)?.phone ?? '';
  const [phone, setPhone] = useState(handed);
  const [step, setStep] = useState<'phone' | 'code' | 'textsOff'>('phone');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [failed, setFailed] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const textMe = (again: boolean) => {
    if (digits(phone).length !== 10) { setFailed('Enter all 10 digits.'); return; }
    setFailed(''); setNote('');
    if (!liveOn) { setStep('code'); if (again) setNote('Demo: a new code would be on its way.'); return; }
    setBusy(true);
    live.resetStart(digits(phone))
      .then((r) => { setStep(r.textsOff ? 'textsOff' : 'code'); if (again && !r.textsOff) setNote('A new code is on its way. The old one stops working.'); }, (err: Error) => setFailed(err.message))
      .finally(() => setBusy(false));
  };
  const send = (e: FormEvent) => { e.preventDefault(); textMe(false); };
  const finish = (e: FormEvent) => {
    e.preventDefault();
    if (code.length !== 6) { setFailed('Type the 6-digit code from the text.'); return; }
    const weak = passwordProblem(password, phone);
    if (weak) { setFailed(weak); return; }
    if (!liveOn) { dispatch(showToast('Demo: the password would change now.')); navigate('/login'); return; }
    setBusy(true); setFailed('');
    live.resetFinish(digits(phone), code, password)
      .then(async () => { await refreshLive(); dispatch(showToast('Password changed. You are logged in.')); navigate('/account'); })
      .catch((err: Error) => setFailed(err.message))
      .finally(() => setBusy(false));
  };
  const otherNumber = () => { setStep('phone'); setCode(''); setFailed(''); setNote(''); };
  return (
    <Page title="Forgot your password?" subtitle="We text a 6-digit code to the phone on your account. Type it in, pick a new password, and you're logged in.">
      {step === 'phone' && (
        <Box component="form" noValidate onSubmit={send}>
          <Stack spacing={2}>
            <TextField id="reset-phone" label="Phone number" value={phone} onChange={(e) => setPhone(formatPhoneInput(e.target.value))} slotProps={phoneInput} />
            <Failed text={failed} />
            <Button type="submit" variant="contained" color="secondary" size="large" disabled={busy}>Text me a code</Button>
          </Stack>
        </Box>
      )}
      {step === 'code' && (
        <Box component="form" noValidate onSubmit={finish}>
          <Stack spacing={2}>
            <Typography>If there's an account with <strong>{phone}</strong>, a code is on its way. It works for 10 minutes.</Typography>
            <TextField id="reset-code" label="Code from the text" value={code} onChange={(e) => setCode(digits(e.target.value).slice(0, 6))} slotProps={{ htmlInput: { inputMode: 'numeric', autoComplete: 'one-time-code' } }} />
            <PasswordField id="reset-password" label="New password" value={password} onChange={setPassword} phone={phone} />
            {note && <Alert severity="info">{note}</Alert>}
            <Failed text={failed} />
            <Button type="submit" variant="contained" color="secondary" size="large" disabled={busy}>Change my password</Button>
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
              <Button onClick={() => textMe(true)} disabled={busy}>Send a new code</Button>
              <Button onClick={otherNumber} disabled={busy}>Use a different number</Button>
            </Stack>
          </Stack>
        </Box>
      )}
      {step === 'textsOff' && (
        <Stack spacing={2}>
          <Alert severity="info">The league can't send texts yet, so there's no code to send. Ask a league admin at the bar: they'll give you a temporary password, and you pick your own as soon as you log in.</Alert>
          <Button component={RouterLink} to="/login" variant="contained" color="secondary" size="large">Back to log in</Button>
        </Stack>
      )}
      {step !== 'textsOff' && <Typography variant="body2" color="textSecondary" sx={{ mt: 3 }}>No text? A league admin can help at the bar.</Typography>}
    </Page>
  );
}

// ---------- Your account ----------

export function AccountHome() {
  const { player, invites, loading, reload } = useAccount();
  const league = useLeague();
  const me = useMe();
  const liveOn = useLiveOn();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [failed, setFailed] = useState('');
  if (loading) return <Page title="Your account"><Typography color="textSecondary">Loading…</Typography></Page>;
  if (!player) {
    return (
      <Page title="Your account">
        <Stack spacing={2}>
          <Typography>You're not logged in to a player account.</Typography>
          <Button component={RouterLink} to="/login" variant="contained" color="secondary" size="large">Log in</Button>
          <Button component={RouterLink} to="/account/new" variant="outlined" size="large">Make an account</Button>
        </Stack>
      </Page>
    );
  }
  const answer = (inviteId: string, accept: boolean) => {
    setFailed('');
    live.answerInvite(inviteId, accept)
      .then(async () => { await refreshLive(); dispatch(showToast(accept ? "You're a team! The league admin approves it next." : 'Invite turned down.')); reload(); if (accept) navigate('/'); })
      .catch((err: Error) => setFailed(err.message));
  };
  const cancel = (inviteId: string) => { live.cancelInvite(inviteId).then(() => { dispatch(showToast('Invite taken back.')); reload(); }, (err: Error) => setFailed(err.message)); };
  return (
    <Page title={`Hi, ${player.name}`} subtitle="Your player account. Your career follows you from team to team and season to season.">
      <Stack spacing={4}>
        <Failed text={failed} />
        {player.mustChange && (
          <Alert severity="warning">
            You logged in with a temporary password from the league admin. Pick your own under <b>Change your password</b> below.
          </Alert>
        )}
        {invites?.received.map((i) => (
          <Card key={i.inviteId} sx={{ p: 2, borderColor: 'secondary.main', borderLeftWidth: 5 }}>
            <Typography sx={{ fontWeight: 700 }}>{i.from} invited you to be a team: {i.teamName}</Typography>
            <Typography color="textSecondary" sx={{ mb: 1.5 }}>Say yes and the team goes to the league admin for approval.</Typography>
            <Stack direction="row" spacing={1}>
              <Button variant="contained" color="secondary" onClick={() => answer(i.inviteId, true)}>Yes, we're a team</Button>
              <Button variant="outlined" onClick={() => answer(i.inviteId, false)}>No thanks</Button>
            </Stack>
          </Card>
        ))}
        {invites?.sent.map((i) => (
          <Card key={i.inviteId} sx={{ p: 2 }}>
            <Typography sx={{ fontWeight: 700 }}>Waiting for {i.to} to say yes to {i.teamName}</Typography>
            <Typography color="textSecondary" sx={{ mb: 1.5 }}>They see it in the app, and get a phone notification if they turned them on. It lasts 7 days. You'll get one when they say yes.</Typography>
            <Button variant="outlined" onClick={() => cancel(i.inviteId)}>Take it back</Button>
          </Card>
        ))}
        <Section title="Your team">
          {me.isTeam ? (
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <TeamAvatar team={me.team} size={48} mine />
              <Box sx={{ flexGrow: 1 }}>
                <Typography sx={{ fontWeight: 700 }}>{me.team.teamName}</Typography>
                <Typography color="textSecondary">{me.team.status === 'pending' ? 'Waiting for the league admin' : 'This season'}</Typography>
              </Box>
              <Button component={RouterLink} to="/">Team home</Button>
            </Stack>
          ) : league.mySoloId ? (
            <Stack spacing={1}>
              <Typography>You're on the waitlist, finding a partner. A team you make there counts on your career.</Typography>
              <Button component={RouterLink} to="/solo" variant="outlined">See your matches</Button>
            </Stack>
          ) : invites?.sent.length ? (
            <Stack spacing={1.5}>
              <Typography color="textSecondary">Your team starts when your partner says yes.</Typography>
              {liveOn && <PushToggle what="When your partner says yes." />}
            </Stack>
          ) : (
            <Stack spacing={1.5}>
              <Typography>You're not on a team this season.</Typography>
              {liveOn && <PushToggle what="A team invite from your partner, and when they say yes." />}
              <Button component={RouterLink} to="/account/team" variant="contained" color="secondary" size="large">Start a team</Button>
              <Typography variant="body2" color="textSecondary">Your partner has an account? Invite them by phone. If not, add them as team only. Or <Link component={RouterLink} to="/join">join the waitlist</Link> to find a partner.</Typography>
            </Stack>
          )}
        </Section>
        <Section title="Your career">
          <Button component={RouterLink} to={`/players/${player.playerId}`} variant="outlined">See your career</Button>
        </Section>
        <AccountSettings player={player} onChange={reload} />
        {!liveOn && <Typography variant="body2" color="textSecondary">This is the demo: nothing is sent or saved.</Typography>}
      </Stack>
    </Page>
  );
}

// ---------- Start a team ----------

export function StartTeam() {
  const { player } = useAccount();
  const liveOn = useLiveOn();
  const league = useLeague();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [teamName, setTeamName] = useState('');
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [pin, setPin] = useState('');
  const [how, setHow] = useState<'invite' | 'teamOnly'>('invite');
  const [partnerPhone, setPartnerPhone] = useState('');
  const [partnerName, setPartnerName] = useState('');
  const [texts, setTexts] = useState(false); // opt-in: always starts unticked (carriers, Nov 28)
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  if (!player) return <Page title="Start a Split Flipper Island team"><Typography>Log in to your player account first. <Link component={RouterLink} to="/login">Log in</Link></Typography></Page>;
  const errors = {
    teamName: teamName.trim().length < 2 ? 'Type a team name.' : nameProblem(teamName.trim()) || (findTeamByName(league, teamName) ? 'That team name is taken.' : ''),
    photo: liveOn && !photo?.photo ? 'Add a photo of the two of you.' : '',
    pin: pinProblem(pin),
    partnerPhone: digits(partnerPhone).length === 10 ? '' : "Enter your partner's 10 digits.",
    partnerName: how === 'teamOnly' && !partnerName.trim() ? "Type your partner's first name." : ''
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (Object.values(errors).some(Boolean)) return;
    if (!liveOn) {
      // The demo: the team is made at once (an invited partner says yes right away).
      const partner = how === 'teamOnly' ? partnerName.trim() : 'Your partner';
      dispatch(sample.signUp({ teamName: teamName.trim(), players: [{ name: player.name, pronouns: player.pronouns ?? '' }, { name: partner, pronouns: '' }], phone1: '', phone2: '', texts: [texts, false], photo: photo?.photo, playerIds: [player.playerId, null], profiles: [player] }));
      dispatch(showToast(how === 'invite' ? 'Demo: your partner said yes. The team waits for the admin.' : 'Your team is signed up and waits for the admin.'));
      navigate('/');
      return;
    }
    setBusy(true); setFailed('');
    const partner = how === 'invite' ? { invite: digits(partnerPhone) } : { teamOnly: { name: partnerName.trim(), phone: digits(partnerPhone) } };
    live.startTeam({ teamName: teamName.trim(), pin, texts, partner }, photo!.photo!)
      .then(async (r) => {
        if ('invited' in r) { dispatch(showToast(`Invite sent to ${r.invited.to}.`)); navigate('/account'); return; }
        await refreshLive(); dispatch(showToast('Your team is signed up and waits for the admin.')); navigate('/');
      })
      .catch((err: Error) => setFailed(err.message))
      .finally(() => setBusy(false));
  };
  return (
    <Page title="Start a Split Flipper Island team" subtitle="A team is two of you. It waits for the league admin to approve it.">
      <Box component="form" noValidate onSubmit={submit}>
        <Stack spacing={2.5}>
          <TextField id="team-name" label="Team name" value={teamName} onChange={(e) => setTeamName(e.target.value.slice(0, 30))} error={tried && !!errors.teamName} helperText={tried && errors.teamName ? errors.teamName : ' '} />
          <Box>
            <PhotoPicker value={photo} onChange={setPhoto} facing="user" standIn={teamPhoto(teamName || 'New Team')} hint="Both of you in the shot. It shows next to your team name." />
            {tried && errors.photo && <Typography role="alert" sx={{ color: 'secondary.main', mt: 1 }}>{errors.photo}</Typography>}
          </Box>
          <TextField id="team-pin" label="Team PIN" type="password" value={pin} onChange={(e) => setPin(digits(e.target.value).slice(0, 4))} error={tried && !!errors.pin} helperText={tried && errors.pin ? errors.pin : '4 digits. Either of you can log in to the team with it.'} slotProps={{ htmlInput: { inputMode: 'numeric', autoComplete: 'off' } }} />
          <Box>
            <Typography sx={{ fontWeight: 700, mb: 1 }}>Your partner</Typography>
            <ToggleButtonGroup exclusive fullWidth color="primary" value={how} onChange={(_, v: 'invite' | 'teamOnly' | null) => v && setHow(v)} aria-label="Your partner">
              <ToggleButton value="invite" sx={{ textTransform: 'none', fontWeight: 700 }}>Has an account</ToggleButton>
              <ToggleButton value="teamOnly" sx={{ textTransform: 'none', fontWeight: 700 }}>Team only</ToggleButton>
            </ToggleButtonGroup>
            <Typography variant="body2" color="textSecondary" sx={{ mt: 1 }}>
              {how === 'invite' ? "We send them an invite. They say yes when they log in." : TEAM_ONLY_NOTE}
            </Typography>
          </Box>
          {how === 'teamOnly' && <TextField id="partner-name" label="Partner's first name" value={partnerName} onChange={(e) => setPartnerName(e.target.value.slice(0, PLAYER_NAME_MAX))} error={tried && !!errors.partnerName} helperText={tried && errors.partnerName ? errors.partnerName : ' '} />}
          <TextField id="partner-phone" label="Partner's phone number" value={partnerPhone} onChange={(e) => setPartnerPhone(formatPhoneInput(e.target.value))} error={tried && !!errors.partnerPhone} helperText={tried && errors.partnerPhone ? errors.partnerPhone : how === 'invite' ? 'The number on their account.' : 'Never shown. We only text them if they turn on reminder texts themselves.'} slotProps={phoneInput} />
          <FormControlLabel
            control={<Checkbox checked={texts} onChange={(e) => setTexts(e.target.checked)} />}
            label={
              <Typography variant="body2">
                Text me Split Flipper Island check-in reminders on league nights (about 1 text a league night, plus a one-time code to confirm this phone). Msg &amp; data rates may apply. Reply STOP to stop, HELP for help. Texts are optional and not needed to play.{' '}<TextsLinks />
              </Typography>
            }
            sx={{ alignItems: 'flex-start', mx: 0, '& .MuiCheckbox-root': { pt: 0.25 } }}
          />
          <Failed text={failed} />
          <Button type="submit" variant="contained" color="secondary" size="large" disabled={busy}>{how === 'invite' ? 'Send the invite' : 'Sign up our team'}</Button>
        </Stack>
      </Box>
    </Page>
  );
}

// ---------- Settings: the account ----------

export function AccountSettings({ player, onChange }: { player: PlayerView; onChange?: () => void }): ReactNode {
  const liveOn = useLiveOn();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [failed, setFailed] = useState('');
  const demo = () => dispatch(showToast('Demo: nothing changes.'));
  const setPrivate = (v: boolean) => {
    if (!liveOn) { dispatch(sample.sampleSetPrivate(v)); return; }
    live.updateMe({ private: v }).then(() => { dispatch(showToast(v ? 'Your career is private.' : 'Your career is open to the league.')); onChange?.(); void refreshLive(); }, (err: Error) => setFailed(err.message));
  };
  const change = (e: FormEvent) => {
    e.preventDefault();
    if (!liveOn) { demo(); return; }
    live.changePassword(current, next).then(() => { setCurrent(''); setNext(''); dispatch(showToast('Password changed. Other phones are logged out.')); }, (err: Error) => setFailed(err.message));
  };
  const remove = () => {
    if (!liveOn) { demo(); return; }
    live.deleteAccount(confirm).then(() => { dispatch(showToast('Your account is deleted.')); dispatch(sample.logOut()); navigate('/'); void refreshLive(); }, (err: Error) => setFailed(err.message));
  };
  return (
    <Section title="Player account">
      <Stack spacing={2}>
        <FormControlLabel control={<Switch checked={player.private} onChange={(e) => setPrivate(e.target.checked)} />} label={<Box><Typography sx={{ fontWeight: 700 }}>Keep my career private</Typography><Typography variant="body2" color="textSecondary">Off: anyone in the league can see your seasons, teams, badges and bests. Never your phone.</Typography></Box>} sx={{ alignItems: 'flex-start', mx: 0, gap: 1 }} />
        <Box component="form" onSubmit={change}>
          <Stack spacing={1.5}>
            <Typography sx={{ fontWeight: 700 }}>Change your password</Typography>
            <PasswordField id="pw-current" label="Current password" value={current} onChange={setCurrent} check={false} autoComplete="current-password" />
            <PasswordField id="pw-next" label="New password" value={next} onChange={setNext} />
            <Box><Button type="submit" variant="outlined" disabled={!current || !!passwordProblem(next)}>Change password</Button></Box>
          </Stack>
        </Box>
        <Box>
          {!deleting ? (
            <Button color="secondary" onClick={() => setDeleting(true)}>Delete my account</Button>
          ) : (
            <Alert severity="warning">
              <Typography sx={{ mb: 1 }}>Your account and phone number are deleted for good, and your career page goes. Your teams and their scores stay, with your seat as team only.</Typography>
              <Stack spacing={1}>
                <PasswordField id="pw-delete" label="Your password, to be sure" value={confirm} onChange={setConfirm} check={false} autoComplete="current-password" />
                <Stack direction="row" spacing={1}>
                  <Button variant="contained" color="secondary" onClick={remove} disabled={!confirm && liveOn}>Delete it</Button>
                  <Button onClick={() => setDeleting(false)}>Keep it</Button>
                </Stack>
              </Stack>
            </Alert>
          )}
        </Box>
        <Failed text={failed} />
      </Stack>
    </Section>
  );
}
