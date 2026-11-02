// The sub list (Matt, Nov 2): solo players still looking for a partner can offer to sub, so they
// keep playing. A team that needs a sub asks one in the app; the player says yes or no.
import { useEffect } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import { useAppDispatch, useLeague, useLiveOn } from '../hooks';
import { currentWeek } from '../sample/league';
import { sample } from '../sample/slice';
import { showToast } from '../store';

/** On the solo page: the "I'd sub" switch, and teams asking tonight. */
export function SoloSubList() {
  const league = useLeague();
  const dispatch = useAppDispatch();
  const me = league.waitlist.find((w) => w.id === league.mySoloId);
  if (!me) return null;
  const week = currentWeek(league).week;
  const asks = (league.subAsks ?? []).filter((x) => x.soloId === me.id && x.week === week);
  const yes = asks.find((x) => x.answer === 'yes');
  const open = asks.filter((x) => !x.answer);
  return (
    <Card variant="outlined" sx={{ p: 2 }} data-testid="sub-list">
      <FormControlLabel
        control={<Switch checked={!!me.subbing} onChange={(e) => { dispatch(sample.setSubbing({ on: e.target.checked })); dispatch(showToast(e.target.checked ? "You're on the sub list." : "You're off the sub list.")); }} />}
        label={<Typography sx={{ fontWeight: 700 }}>I'd sub for a team that needs one</Typography>}
        sx={{ mx: 0 }}
      />
      <Typography variant="body2" color="textSecondary">
        Keep playing while you look for a partner: when a player can't make it, their team can ask you to play in for them. Teams see your first name. You say yes or no each time.
      </Typography>
      {yes && (
        <Alert severity="success" sx={{ mt: 1.5 }}>
          You're subbing for <b>{yes.teamName}</b> tonight. They check you in when you get there.
        </Alert>
      )}
      {!yes && open.map((x) => (
        <Alert key={x.id} severity="info" sx={{ mt: 1.5 }} action={
          <Stack direction="row" spacing={0.5}>
            <Button color="inherit" size="small" onClick={() => { dispatch(sample.answerSubAsk({ askId: x.id, yes: false })); }}>No</Button>
            <Button color="inherit" size="small" variant="outlined" onClick={() => { dispatch(sample.answerSubAsk({ askId: x.id, yes: true })); dispatch(showToast(`You're subbing for ${x.teamName} tonight.`)); }}>Yes</Button>
          </Stack>
        }>
          <b>{x.teamName}</b> need a sub tonight. Can you play in for one of them?
        </Alert>
      ))}
    </Card>
  );
}

/**
 * At check-in, for a partner who's out: ask someone on the sub list. Calls back with the name
 * once they say yes, so it fills in the sub's name.
 */
export function AskFromSubList({ teamId, outPlayer, onName }: { teamId: string; outPlayer: 0 | 1; onName: (name: string) => void }) {
  const league = useLeague();
  const dispatch = useAppDispatch();
  const liveOn = useLiveOn();
  const week = currentWeek(league).week;
  const ask = (league.subAsks ?? []).find((x) => x.teamId === teamId && x.outPlayer === outPlayer && x.week === week);
  const busy = new Set((league.subAsks ?? []).filter((x) => x.week === week && x.answer === 'yes').map((x) => x.soloId));
  const list = league.waitlist.filter((w) => w.subbing && w.name && !busy.has(w.id));
  const answer = ask?.answer;
  const nameOf = (id: string) => league.waitlist.find((w) => w.id === id)?.name ?? ask?.soloName ?? '';

  // A yes fills in the sub's name.
  useEffect(() => { if (answer === 'yes' && ask) onName(nameOf(ask.soloId)); }, [answer]); // eslint-disable-line react-hooks/exhaustive-deps

  // The sample league has nobody to answer, so its players say yes after a moment.
  useEffect(() => {
    if (liveOn || !ask || ask.answer) return;
    const id = window.setTimeout(() => dispatch(sample.answerSubAsk({ askId: ask.id, yes: true, meId: ask.soloId })), 1500);
    return () => window.clearTimeout(id);
  }, [liveOn, ask, dispatch]);

  if (!ask && list.length === 0) return null;
  return (
    <Box sx={{ mt: 1 }}>
      {ask && !ask.answer && (
        <Typography variant="body2">Asked {nameOf(ask.soloId)}. Waiting for their answer… <Button size="small" onClick={() => dispatch(sample.cancelSubAsk({ outPlayer }))}>Take back</Button></Typography>
      )}
      {ask?.answer === 'yes' && <Typography variant="body2" sx={{ color: 'success.main', fontWeight: 700 }}>{nameOf(ask.soloId)} said yes.</Typography>}
      {ask?.answer === 'no' && <Typography variant="body2" color="textSecondary">{nameOf(ask.soloId)} can't tonight. Ask someone else, or type a name.</Typography>}
      {(!ask || ask.answer === 'no') && list.length > 0 && (
        <>
          <Typography variant="body2" color="textSecondary" sx={{ mb: 0.5 }}>Or ask someone on the sub list:</Typography>
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
            {list.map((w) => (
              <Chip key={w.id} label={`${w.name}${w.pronouns ? ` (${w.pronouns})` : ''}`} onClick={() => { dispatch(sample.askSub({ soloId: w.id, outPlayer })); dispatch(showToast(`Asked ${w.name} to sub.`)); }} />
            ))}
          </Stack>
        </>
      )}
    </Box>
  );
}
