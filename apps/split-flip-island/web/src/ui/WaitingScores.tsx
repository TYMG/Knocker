// The "Waiting to send" banner (Matt, Nov 2): scores kept on this phone while there's no signal,
// with a tip to use the bar's wifi. A score the server refused shows why, until it's dismissed.
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useLiveOn } from '../hooks';
import { formatScore } from '../lib/format';
import { dismiss, sendWaiting, useWaitingScores } from '../live/outbox';

export default function WaitingScores() {
  const on = useLiveOn();
  const all = useWaitingScores();
  if (!on || all.length === 0) return null;
  const waiting = all.filter((x) => !x.refused);
  const refused = all.filter((x) => x.refused);
  return (
    <Stack spacing={1} sx={{ px: 2, pt: 1.5, maxWidth: 1100 + 32, mx: 'auto', width: '100%' }} data-testid="waiting-scores">
      {waiting.length > 0 && (
        <Alert severity="warning" action={<Button color="inherit" size="small" onClick={() => void sendWaiting()}>Try now</Button>}>
          <Typography sx={{ fontWeight: 700 }}>
            Waiting to send: {waiting.map((x) => `${x.machineName} ${formatScore(x.score)}`).join(', ')}
          </Typography>
          <Typography variant="body2">
            {waiting.length === 1 ? 'It sends' : 'They send'} on {waiting.length === 1 ? 'its' : 'their'} own as soon as there's signal. Keep the app open if you can.
            Tip: join the bar's wifi for a steadier connection.
          </Typography>
        </Alert>
      )}
      {refused.map((x) => (
        <Alert key={x.id} severity="error" action={<Button color="inherit" size="small" onClick={() => dismiss(x.id)}>Dismiss</Button>}>
          <Typography sx={{ fontWeight: 700 }}>Your {x.machineName} score ({formatScore(x.score)}) didn't go in</Typography>
          <Typography variant="body2">{x.refused} Show the photo on your phone to the league admin.</Typography>
        </Alert>
      ))}
    </Stack>
  );
}
