// Badges in two tabs (Matt, Nov 4): what's earned, and what's in progress ("3 more games on
// Godzilla"), so a team or player page isn't cluttered. Used on team pages and careers.
import { useState, type ReactNode } from 'react';
import Box from '@mui/material/Box';
import LinearProgress from '@mui/material/LinearProgress';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import type { BadgeProgress } from '../../../shared/league/badges';
import EmptyNote from './EmptyNote';

export function BadgeProgressList({ items }: { items: (BadgeProgress & { teamName?: string })[] }) {
  if (items.length === 0) return <EmptyNote>Nothing in progress right now. Play a few games and it fills up.</EmptyNote>;
  return (
    <Box component="ul" aria-label="Badges in progress" sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 1, m: 0, p: 0, listStyle: 'none' }}>
      {items.map((b) => (
        <Box component="li" key={`${b.teamName ?? ''}-${b.id}`} sx={{ border: 1, borderColor: 'divider', borderStyle: 'dashed', borderRadius: 2, px: 1.25, py: 1, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 700, lineHeight: 1.25 }}>{b.name}</Typography>
          <Typography variant="body2" color="textSecondary" sx={{ mt: 0.25 }}>{b.detail}{b.teamName ? ` (with ${b.teamName})` : ''}</Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.75 }}>
            <LinearProgress variant="determinate" value={Math.min(100, (b.have / b.need) * 100)} color="secondary" aria-label={`${b.name}: ${b.have} of ${b.need}`} sx={{ flexGrow: 1, height: 8, borderRadius: 4 }} />
            <Typography variant="body2" sx={{ fontWeight: 700, flexShrink: 0 }}>{b.have}/{b.need}</Typography>
          </Box>
        </Box>
      ))}
    </Box>
  );
}

export default function BadgeTabs({ earned, earnedCount, progress }: { earned: ReactNode; earnedCount: number; progress: (BadgeProgress & { teamName?: string })[] }) {
  const [tab, setTab] = useState<'earned' | 'progress'>('earned');
  return (
    <>
      <Tabs value={tab} onChange={(_, v: 'earned' | 'progress') => setTab(v)} variant="fullWidth" sx={{ mb: 1.5 }} aria-label="Badges">
        <Tab value="earned" label={`Earned (${earnedCount})`} />
        <Tab value="progress" label={`In progress (${progress.length})`} />
      </Tabs>
      {tab === 'earned' ? earned : <BadgeProgressList items={progress} />}
    </>
  );
}
