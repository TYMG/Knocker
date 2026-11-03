// League setup: the season's dates and times, the season scoring, pausing the league, and (for the owner) starting
// the whole league over and setting up a new season.
//
// On the sample league, starting over and setting up only change the made-up league in this
// browser ("Back to the demo" brings the demo back). On the live league they go to the server.
import SeasonDownloads from '../../ui/SeasonDownloads';
import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router';
import PhotoPicker, { type PickedPhoto } from '../../ui/PhotoPicker';
import type { SeasonSummary } from '../../live/client';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { newLeague } from '../../../../shared/league/new';
import { cleanHandle, cleanHashtag, scoringOf, socialOf } from '../../sample/league';
import { useAppDispatch, useAppSelector, useLeague } from '../../hooks';
import { live } from '../../live/client';
import { refreshLive } from '../../live/sync';
import { sample } from '../../sample/slice';
import { clockLabel, shortDate } from '../../sample/time';
import { showToast } from '../../store';
import Page from '../../ui/Page';
import Section from '../../ui/Section';
import { ADMIN_HOME } from './nightShared';

const WORDS = 'START OVER';

export default function LeagueSetup() {
  const league = useLeague();
  const liveOn = useAppSelector((s) => s.live.on);
  const missing = useAppSelector((s) => s.live.missing);
  // On the sample, "start over" just opens the setup form here.
  const [settingUp, setSettingUp] = useState(false);
  const showForm = liveOn ? missing : settingUp;
  return (
    <Page title="League setup" subtitle="The season's dates and times, pausing, and starting over." back={ADMIN_HOME}>
      {showForm ? <SetupForm onDone={() => setSettingUp(false)} /> : (
        <Stack spacing={4}>
          <Season />
          <Scoring />
          <ShareCards />
          <Section title="Download this season">
            <Card variant="outlined" sx={{ p: 2 }}>
              <SeasonDownloads league={league} name={`season-${league.weeks[0]?.date ?? 'now'}`} />
            </Card>
          </Section>
          <PastSeasonsAdmin />
          <Pause />
          <StartOver onSampleStartOver={() => setSettingUp(true)} />
        </Stack>
      )}
    </Page>
  );
}

function Season() {
  const league = useLeague();
  const nights = league.weeks.filter((w) => w.week <= 8);
  const finals = league.weeks.find((w) => w.week === 9);
  return (
    <Section title="This season">
      <Card variant="outlined" sx={{ p: 2 }}>
        <Typography sx={{ fontWeight: 700 }}>
          {nights.length} league nights, {clockLabel(league.night.opensAt)} to {clockLabel(league.night.closesAt)}
        </Typography>
        <Typography variant="body2" color="textSecondary" sx={{ mt: 0.5 }}>
          {nights.map((w) => shortDate(w.date)).join(', ')}{finals ? `. Finals ${shortDate(finals.date)}.` : '.'}
        </Typography>
        <Typography variant="body2" color="textSecondary" sx={{ mt: 0.5 }}>
          Up to {league.teamCap} teams. Machines: {league.machines.filter((m) => !m.removed).map((m) => m.name).join(', ') || 'none yet'}.
        </Typography>
        <Typography variant="body2" color="textSecondary" sx={{ mt: 1 }}>
          Change night times in Night settings, machines in Locations and machines, and skip a week in Weeks.
        </Typography>
      </Card>
    </Section>
  );
}

/**
 * Past seasons (Matt, Nov 2): save the season to Past seasons (Start over always does it first),
 * add the champions' photo, and, for the owner, delete a season to a 30-day trash or restore it.
 */
function PastSeasonsAdmin() {
  const league = useLeague();
  const liveOn = useAppSelector((s) => s.live.on);
  const dispatch = useAppDispatch();
  const [data, setData] = useState<{ seasons: SeasonSummary[]; trash?: SeasonSummary[] } | null>(null);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const [photoFor, setPhotoFor] = useState<string | null>(null);
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const reload = () => { if (liveOn) live.seasons().then(setData).catch((e: Error) => setFailed(e.message)); };
  useEffect(reload, [liveOn]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = (job: () => Promise<unknown>, done: string) => {
    setBusy(true); setFailed('');
    job().then(() => { dispatch(showToast(done)); reload(); }).catch((e: Error) => setFailed(e.message)).finally(() => setBusy(false));
  };
  if (!liveOn) {
    return (
      <Section title="Past seasons">
        <Card variant="outlined" sx={{ p: 2 }}>
          <Typography variant="body2" color="textSecondary">
            On the live league, save the season here once the finals are done (Start over always saves it first), and add a photo of the champions. Every season stays in Past seasons until the owner deletes it; a deleted season can be restored for 30 days. The sample league shows one made-up past season.
          </Typography>
          <Button component={RouterLink} to="/seasons" sx={{ mt: 1 }}>See Past seasons</Button>
        </Card>
      </Section>
    );
  }
  return (
    <Section title="Past seasons">
      <Card variant="outlined" sx={{ p: 2 }}>
        <Stack spacing={1.5}>
          <Typography variant="body2" color="textSecondary">Save this season to Past seasons once the finals are done. Saving again updates it. Start over always saves it first.</Typography>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            <TextField size="small" label="Title (optional)" placeholder="Season 1" value={title} onChange={(e) => setTitle(e.target.value.slice(0, 60))} sx={{ flex: 1 }} />
            <Button variant="contained" disabled={busy || !league.weeks.length} onClick={() => run(() => live.archiveSeason(title.trim() || undefined), 'Saved to Past seasons.')}>Save this season</Button>
          </Stack>
          {failed && <Alert severity="error">{failed}</Alert>}
          {data?.seasons.map((x) => (
            <Box key={x.seasonId} sx={{ borderTop: 1, borderColor: 'divider', pt: 1.5 }}>
              <Typography sx={{ fontWeight: 700 }}>{x.title}</Typography>
              <Typography variant="body2" color="textSecondary">{x.champion ? `Champions: ${x.champion.teamName}` : 'No champion'} · {x.championPhoto ? 'has a photo' : 'no photo yet'}</Typography>
              <Stack direction="row" spacing={1} sx={{ mt: 0.75, flexWrap: 'wrap' }}>
                <Button size="small" component={RouterLink} to={`/seasons/${x.seasonId}`}>Open</Button>
                <Button size="small" onClick={() => { setPhotoFor(x.seasonId); setPhoto(null); }}>{x.championPhoto ? "Change the champions' photo" : "Add the champions' photo"}</Button>
                {league.adminIsOwner && <Button size="small" color="error" disabled={busy} onClick={() => run(() => live.deleteSeason(x.seasonId), `${x.title} moved to the trash. Restore it here within 30 days.`)}>Delete</Button>}
              </Stack>
              {photoFor === x.seasonId && (
                <Stack spacing={1} sx={{ mt: 1 }}>
                  <PhotoPicker value={photo} onChange={setPhoto} standIn="" hint="The champions together, trophy and all." facing="environment" />
                  <Button variant="contained" size="small" disabled={busy || !photo?.photo} onClick={() => run(async () => { await live.seasonPhoto(x.seasonId, photo!.photo!); setPhotoFor(null); }, "Champions' photo saved.")} sx={{ alignSelf: 'flex-start' }}>Save the photo</Button>
                </Stack>
              )}
            </Box>
          ))}
          {data?.trash && data.trash.length > 0 && (
            <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 1.5 }}>
              <Typography sx={{ fontWeight: 700 }}>Trash</Typography>
              {data.trash.map((x) => (
                <Stack key={x.seasonId} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Typography variant="body2" sx={{ flex: 1 }}>{x.title}: deleted for good 30 days after {x.deletedAt ? shortDate(x.deletedAt.slice(0, 10)) : ''}</Typography>
                  {league.adminIsOwner && <Button size="small" disabled={busy} onClick={() => run(() => live.restoreSeason(x.seasonId), `${x.title} is back in Past seasons.`)}>Restore</Button>}
                </Stack>
              ))}
            </Box>
          )}
        </Stack>
      </Card>
    </Section>
  );
}

/** The official season scoring. Option 2 unless changed here (Matt, Nov 2). */
function Scoring() {
  const league = useLeague();
  const dispatch = useAppDispatch();
  const value = scoringOf(league);
  const pick = (v: 'option1' | 'option2') => {
    if (v === value) return;
    dispatch(sample.setScoring(v));
    dispatch(showToast(v === 'option1' ? 'Season scoring: Option 1, machine points add up.' : 'Season scoring: Option 2, rank the night.'));
  };
  return (
    <Section title="Season scoring">
      <Card variant="outlined" sx={{ p: 2 }}>
        <ToggleButtonGroup exclusive value={value} onChange={(_, v: 'option1' | 'option2' | null) => v && pick(v)} aria-label="Season scoring" sx={{ mb: 1.5, flexWrap: 'wrap' }}>
          <ToggleButton value="option2" sx={{ textTransform: 'none', fontWeight: 700 }}>Option 2: rank the night</ToggleButton>
          <ToggleButton value="option1" sx={{ textTransform: 'none', fontWeight: 700 }}>Option 1: machine points add up</ToggleButton>
        </ToggleButtonGroup>
        <Typography variant="body2" color="textSecondary">
          The standings, team pages and who makes the finals all follow this. Both are worked out every night, so switching later loses nothing.
          {value === 'option2' && ' Teams level on points are split by total machine points: in the table, at the finals cut line and in the seeds.'}
        </Typography>
      </Card>
    </Section>
  );
}

/** The league's account and hashtag, printed on every Share card. */
function ShareCards() {
  const league = useLeague();
  const dispatch = useAppDispatch();
  const now = socialOf(league);
  const [handle, setHandle] = useState(now.handle);
  const [hashtag, setHashtag] = useState(now.hashtag);
  useEffect(() => { setHandle(now.handle); setHashtag(now.hashtag); }, [now.handle, now.hashtag]);
  const changed = cleanHandle(handle) !== now.handle || cleanHashtag(hashtag) !== now.hashtag;
  const save = () => {
    dispatch(sample.setSocial({ handle, hashtag }));
    dispatch(showToast('Share cards updated.'));
  };
  return (
    <Section title="Share cards">
      <Card variant="outlined" sx={{ p: 2 }}>
        <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
          Players can share a picture of a season high, a challenge they won, or the champions, straight to Instagram, TikTok or Threads. Each picture carries the league's account and hashtag. Leave either one empty to leave it off.
        </Typography>
        <Stack spacing={2} sx={{ maxWidth: 420 }}>
          <TextField label="League account" placeholder="@splitflipperisland" value={handle} onChange={(e) => setHandle(e.target.value)}
            helperText={handle && cleanHandle(handle) !== handle ? `Shows as ${cleanHandle(handle) || 'nothing'}` : ' '} slotProps={{ htmlInput: { maxLength: 40, autoCapitalize: 'off', autoCorrect: 'off' } }} />
          <TextField label="Hashtag" placeholder="#SplitFlipperIsland" value={hashtag} onChange={(e) => setHashtag(e.target.value)}
            helperText={hashtag && cleanHashtag(hashtag) !== hashtag ? `Shows as ${cleanHashtag(hashtag) || 'nothing'}` : ' '} slotProps={{ htmlInput: { maxLength: 50, autoCapitalize: 'off', autoCorrect: 'off' } }} />
          <div><Button variant="contained" onClick={save} disabled={!changed}>Save</Button></div>
        </Stack>
      </Card>
    </Section>
  );
}

function Pause() {
  const league = useLeague();
  const dispatch = useAppDispatch();
  const paused = !!league.paused;
  return (
    <Section title="Pause the league">
      <Card variant="outlined" sx={{ p: 2 }}>
        <FormControlLabel
          control={<Switch checked={paused} onChange={(e) => { dispatch(sample.setPaused(e.target.checked)); dispatch(showToast(e.target.checked ? 'The league is paused.' : 'The league is running again.')); }} />}
          label={<Typography sx={{ fontWeight: 700 }}>{paused ? 'Paused' : 'Running'}</Typography>}
          sx={{ mx: 0 }}
        />
        <Typography variant="body2" color="textSecondary">
          While paused, nights don't open by themselves, no reminder texts go out, and sign-ups are closed. Everyone can still look at the league, and admins can still change things.
        </Typography>
      </Card>
    </Section>
  );
}

function StartOver({ onSampleStartOver }: { onSampleStartOver: () => void }) {
  const league = useLeague();
  const liveOn = useAppSelector((s) => s.live.on);
  const dispatch = useAppDispatch();
  const [typed, setTyped] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  // The sample league plays the owner; on the live league only the owner sees this.
  if (liveOn && !league.adminIsOwner) return null;
  // On the live league the owner types their password again, so a phone left logged in can't wipe it.
  const ready = typed.trim().toUpperCase() === WORDS && (!liveOn || password.length > 0);
  const go = () => {
    if (!ready) return;
    if (!liveOn) { setTyped(''); onSampleStartOver(); return; }
    setBusy(true); setFailed('');
    live.startOver(typed, password)
      .then(async (r) => { await refreshLive(); dispatch(showToast(`Started over: ${r.deleted} records deleted. Set up the new season.`)); })
      .catch((err: Error) => setFailed(err.message))
      .finally(() => setBusy(false));
  };
  return (
    <Section title="Start over">
      <Card variant="outlined" sx={{ p: 2, borderColor: 'error.main' }}>
        <Typography sx={{ fontWeight: 700 }}>Delete the whole league and start a new season</Typography>
        <Typography variant="body2" color="textSecondary" sx={{ mt: 0.5, mb: 2 }}>
          Every team, score, line, challenge and the league log are deleted, along with each team's PIN and phone numbers. Admin accounts stay. This can't be undone.
          {!liveOn && ' (On the sample league this only resets the made-up league in this browser.)'}
        </Typography>
        <Stack spacing={1.5}>
          <TextField label={`Type ${WORDS} to confirm`} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          {liveOn && (
            <TextField label="Your admin password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          )}
          {failed && <Alert severity="error">{failed}</Alert>}
          <Button variant="contained" color="error" disabled={!ready || busy} onClick={go} sx={{ minHeight: 44 }}>
            {busy ? 'Deleting…' : 'Start over'}
          </Button>
        </Stack>
      </Card>
    </Section>
  );
}

function SetupForm({ onDone }: { onDone: () => void }) {
  const league = useLeague();
  const liveOn = useAppSelector((s) => s.live.on);
  const dispatch = useAppDispatch();
  const [firstNight, setFirstNight] = useState('');
  const [opensAt, setOpensAt] = useState(league.night.opensAt || '19:00');
  const [closesAt, setClosesAt] = useState(league.night.closesAt || '21:00');
  const [teamCap, setTeamCap] = useState(String(league.teamCap || 12));
  const [machinesText, setMachinesText] = useState(league.machines.filter((m) => !m.removed).map((m) => m.name).join('\n'));
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const machines = machinesText.split('\n').map((m) => m.trim()).filter(Boolean);
  const problem = !firstNight ? 'Pick the date of the first league night.'
    : closesAt <= opensAt ? 'The night has to end after it starts.'
      : machines.length === 0 ? 'Add at least one machine.'
        : !(Number(teamCap) >= 2 && Number(teamCap) <= 40) ? 'The team limit is 2 to 40.' : '';

  const save = () => {
    if (problem) { setFailed(problem); return; }
    const body = { firstNight, opensAt, closesAt, machines, teamCap: Number(teamCap) };
    if (!liveOn) {
      const slug = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      const fresh = newLeague({ ...body, machines: machines.map((name) => ({ machineId: slug(name), name })) }, new Date().toISOString());
      dispatch(sample.loadLeague({ ...fresh, role: 'admin', adminName: league.adminName || 'Matt', myTeamId: '' }));
      dispatch(showToast('New season set up (sample league).'));
      onDone();
      return;
    }
    setBusy(true); setFailed('');
    live.setupLeague(body)
      .then(async () => { await refreshLive(); dispatch(showToast('The new season is set up.')); onDone(); })
      .catch((err: Error) => setFailed(err.message))
      .finally(() => setBusy(false));
  };

  return (
    <Stack spacing={2}>
      <Alert severity="info">There's no league right now. Set up the season: weeks 1 to 8 are a week apart from the first night, and week 9 is finals.</Alert>
      <TextField label="First league night" type="date" value={firstNight} onChange={(e) => setFirstNight(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
      <Box sx={{ display: 'flex', gap: 1.5 }}>
        <TextField label="Starts" type="time" value={opensAt} onChange={(e) => setOpensAt(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} sx={{ flex: 1 }} />
        <TextField label="Ends" type="time" value={closesAt} onChange={(e) => setClosesAt(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} sx={{ flex: 1 }} />
      </Box>
      <TextField label="Most teams" type="number" value={teamCap} onChange={(e) => setTeamCap(e.target.value)} slotProps={{ htmlInput: { min: 2, max: 40, inputMode: 'numeric' } }} />
      <TextField label="Machines, one per line" multiline minRows={4} value={machinesText} onChange={(e) => setMachinesText(e.target.value)} helperText="Times are Eastern. You can change machines and night times later." />
      {failed && <Alert severity="error">{failed}</Alert>}
      <Button variant="contained" color="secondary" size="large" disabled={busy} onClick={save}>
        {busy ? 'Setting up…' : 'Set up the season'}
      </Button>
      {!liveOn && <Button onClick={() => { dispatch(sample.resetSample()); onDone(); }}>Back to the demo league</Button>}
    </Stack>
  );
}
