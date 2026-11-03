// The Share button on a big moment: makes a Share card and opens the phone's share sheet.
import { useState } from 'react';
import Button, { type ButtonProps } from '@mui/material/Button';
import IosShareIcon from '@mui/icons-material/IosShare';
import { useAppDispatch, useLeague } from '../hooks';
import { socialOf } from '../sample/league';
import { showToast } from '../store';
import { shareCard, type ShareCard } from './shareCard';

type Props = Omit<ShareCard, 'handle' | 'hashtag'> & { label?: string; size?: ButtonProps['size']; variant?: ButtonProps['variant'] };

export default function ShareButton({ label = 'Share', size = 'small', variant = 'outlined', ...card }: Props) {
  const league = useLeague();
  const dispatch = useAppDispatch();
  const [busy, setBusy] = useState(false);
  const go = () => {
    setBusy(true);
    shareCard({ ...card, ...socialOf(league) })
      .then((how) => { if (how === 'downloaded') dispatch(showToast('Picture saved. Post it from your photos.')); })
      .catch(() => dispatch(showToast("Couldn't make the picture. Try again.")))
      .finally(() => setBusy(false));
  };
  return (
    <Button size={size} variant={variant} startIcon={<IosShareIcon />} onClick={go} disabled={busy} aria-label={`${label}: ${card.kicker}, ${card.title}`}>
      {label}
    </Button>
  );
}
