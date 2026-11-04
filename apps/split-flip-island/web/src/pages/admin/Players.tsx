// Admin: player accounts (Matt, Nov 4), /admin/players. Every account with its team this season.
// Reset a password (a temporary one, shown once, read out at the bar), or remove an account.
// Both need a fresh authenticator code. Never a phone number.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useAppDispatch, useLeague, useLiveOn } from '../../hooks';
import { live, type AdminPlayerRow } from '../../live/client';
import { refreshLive } from '../../live/sync';
import { sample } from '../../sample/slice';
import { showToast } from '../../store';
import EmptyNote from '../../ui/EmptyNote';
import Page from '../../ui/Page';
import { Row, RowCard, RowText } from '../../ui/Rows';
import Section from '../../ui/Section';
import Tag from '../../ui/Tag';
import { ADMIN_HOME } from './nightShared';

/** The accounts: from the server, or made up from the sample's players. */
export function usePlayers() {
  const liveOn = useLiveOn();
  const league = useLeague();
  const [rows, setRows] = useState<AdminPlayerRow[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { live.adminPlayers().then((r) => setRows(r.players), (e: Error) => setError(e.message)); }, []);
  useEffect(() => { if (liveOn) load(); }, [liveOn, load]);
  const sampleRows = useMemo(() => (league.players ?? []).map((p): AdminPlayerRow => {
    const team = league.teams.find((t) => t.status !== 'withdrawn' && t.playerIds?.includes(p.playerId));
    const seat = team?.playerIds?.indexOf(p.playerId);
    return { playerId: p.playerId, name: p.name, pronouns: p.pronouns, private: !!p.private, createdAt: '2026-10-01T00:00:00.000Z', ...(team && (seat === 0 || seat === 1) ? { team: { teamId: team.teamId, teamName: team.teamName, status: team.status, seat } } : {}) };
  }).sort((a, b) => a.name.localeCompare(b.name)), [league]);
  return liveOn ? { rows, error, reload: load } : { rows: sampleRows, error: '', reload: () => undefined };
}

export default function Players() {
  const liveOn = useLiveOn();
  const dispatch = useAppDispatch();
  const { rows, error, reload } = usePlayers();
  const [find, setFind] = useState('');
  const [shown, setShown] = useState<{ name: string; password: string } | null>(null);
  const [removing, setRemoving] = useState<AdminPlayerRow | null>(null);
  const [why, setWhy] = useState('');
  const [failed, setFailed] = useState('');
  const list = (rows ?? []).filter((r) => !find.trim() || r.name.toLowerCase().includes(find.trim().toLowerCase()) || r.team?.teamName.toLowerCase().includes(find.trim().toLowerCase()));

  const reset = (r: AdminPlayerRow) => {
    setFailed('');
    if (!liveOn) { setShown({ name: r.name, password: 'demo-pass-word' }); return; }
    live.resetPlayerPassword(r.playerId).then((x) => { setShown({ name: r.name, password: x.password }); reload(); }, (e: Error) => setFailed(e.message));
  };
  const remove = () => {
    if (!removing) return;
    if (!liveOn) { dispatch(sample.playerRemoved({ playerId: removing.playerId, name: removing.name, reason: why })); dispatch(showToast(`Removed ${removing.name}'s account.`)); setRemoving(null); return; }
    live.removePlayer(removing.playerId, why)
      .then(async () => { dispatch(showToast(`Removed ${removing.name}'s account.`)); setRemoving(null); reload(); await refreshLive(); })
      .catch((e: Error) => setFailed(e.message));
  };

  return (
    <Page title="Players" subtitle="Player accounts. A player who forgot their password gets a temporary one here. Never phone numbers." back={ADMIN_HOME}>
      <Stack spacing={3}>
        {error && <Alert severity="error">{error}</Alert>}
        {failed && <Alert severity="error">{failed}</Alert>}
        <TextField label="Find a player or team" value={find} onChange={(e) => setFind(e.target.value)} size="small" />
        <Section title={rows ? `${rows.length} ${rows.length === 1 ? 'account' : 'accounts'}` : 'Accounts'}>
          {!rows ? <Typography color="textSecondary">Loading…</Typography> : list.length === 0 ? <EmptyNote>No player accounts{find ? ' match' : ' yet'}.</EmptyNote> : (
            <RowCard>
              {list.map((r) => (
                <Row key={r.playerId}>
                  <RowText
                    primary={<Box component="span" sx={{ display: 'inline-flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                      <Link component={RouterLink} to={`/players/${r.playerId}`} color="inherit">{r.name}</Link>
                      {r.private && <Tag>Private</Tag>}
                      {r.mustChange && <Tag tone="warn">Temporary password</Tag>}
                    </Box>}
                    secondary={r.team ? <Link component={RouterLink} to={`/admin/teams/${r.team.teamId}`} color="inherit">{r.team.teamName}{r.team.status === 'pending' ? ' (waiting for approval)' : ''}</Link> : 'No team this season'}
                  />
                  <Stack direction="row" spacing={0.5} sx={{ flexShrink: 0 }}>
                    <Button size="small" onClick={() => reset(r)} aria-label={`Reset ${r.name}'s password`}>Reset password</Button>
                    <Button size="small" color="secondary" onClick={() => { setWhy(''); setRemoving(r); }} aria-label={`Remove ${r.name}'s account`}>Remove</Button>
                  </Stack>
                </Row>
              ))}
            </RowCard>
          )}
        </Section>
        <Typography variant="body2" color="textSecondary">To turn a team-only seat into a player's account, open the team and use Link to an account.</Typography>
      </Stack>

      <Dialog open={!!shown} onClose={() => setShown(null)} fullWidth maxWidth="xs">
        <DialogTitle>{shown?.name}'s temporary password</DialogTitle>
        <DialogContent>
          <Typography sx={{ fontFamily: 'monospace', fontSize: '1.6rem', fontWeight: 700, my: 1, letterSpacing: '0.05em' }} data-testid="temp-password">{shown?.password}</Typography>
          <Typography>Read it out or show this screen. It's shown only now. They log in with their phone and this, then pick their own password. Every other phone they were logged in on is logged out.</Typography>
        </DialogContent>
        <DialogActions><Button variant="contained" onClick={() => setShown(null)}>Done</Button></DialogActions>
      </Dialog>

      <Dialog open={!!removing} onClose={() => setRemoving(null)} fullWidth maxWidth="xs">
        <DialogTitle>Remove {removing?.name}'s account?</DialogTitle>
        <DialogContent>
          <Typography sx={{ mb: 2 }}>The account and its phone number are deleted for good, and the career page goes. Their team and its scores stay; their seat becomes team only.</Typography>
          <TextField label="Why (for the league log)" value={why} onChange={(e) => setWhy(e.target.value)} fullWidth slotProps={{ htmlInput: { maxLength: 200 } }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRemoving(null)}>Keep it</Button>
          <Button variant="contained" color="secondary" disabled={!why.trim()} onClick={remove}>Remove</Button>
        </DialogActions>
      </Dialog>
    </Page>
  );
}

/** On an admin's team page: a team-only seat becomes a player's account (Nov 4). */
export function LinkSeats({ team }: { team: import('../../sample/types').STeam }) {
  const liveOn = useLiveOn();
  const dispatch = useAppDispatch();
  const { rows, reload } = usePlayers();
  const [seat, setSeat] = useState<0 | 1 | null>(null);
  const [pick, setPick] = useState('');
  const [failed, setFailed] = useState('');
  const open = ([0, 1] as const).filter((i) => team.players[i] && !team.playerIds?.[i]);
  if (open.length === 0) return null;
  const free = (rows ?? []).filter((r) => !r.team);
  const link = () => {
    if (seat === null) return;
    const p = free.find((r) => r.playerId === pick);
    if (!p) return;
    if (!liveOn) {
      dispatch(sample.linkSeat({ teamId: team.teamId, seat, profile: { playerId: p.playerId, name: p.name, ...(p.pronouns ? { pronouns: p.pronouns } : {}) } }));
      dispatch(showToast(`Linked to ${p.name}'s account.`)); setSeat(null); return;
    }
    live.linkSeat(team.teamId, seat, p.playerId)
      .then(async () => { dispatch(showToast(`Linked to ${p.name}'s account.`)); setSeat(null); reload(); await refreshLive(); })
      .catch((e: Error) => setFailed(e.message));
  };
  return (
    <Box sx={{ mt: 1.5 }}>
      {open.map((i) => (
        <Typography key={i} variant="body2" sx={{ mb: 0.5 }}>
          {team.players[i]} plays team only. <Link component="button" onClick={() => { setPick(''); setFailed(''); setSeat(i); }} sx={{ fontWeight: 700, verticalAlign: 'baseline' }}>Link to an account</Link>
        </Typography>
      ))}
      <Dialog open={seat !== null} onClose={() => setSeat(null)} fullWidth maxWidth="xs">
        <DialogTitle>Link {seat !== null ? team.players[seat] : ''} to an account</DialogTitle>
        <DialogContent>
          <Typography sx={{ mb: 2 }}>For a player who made an account after the team signed up. This season then counts on their career. The seat takes the account's name.</Typography>
          {free.length === 0 ? <EmptyNote>No accounts without a team. Ask them to make one first.</EmptyNote> : (
            <TextField select label="Player account" value={pick} onChange={(e) => setPick(e.target.value)} fullWidth slotProps={{ select: { native: true } }}>
              <option value="" />
              {free.map((r) => <option key={r.playerId} value={r.playerId}>{r.name}</option>)}
            </TextField>
          )}
          {failed && <Alert severity="error" sx={{ mt: 2 }}>{failed}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSeat(null)}>Cancel</Button>
          <Button variant="contained" disabled={!pick} onClick={link}>Link</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
