// A team's badges, grouped: a badge earned more than once (Wizard Mode in weeks 2 and 4) shows
// once with a count. Badges with points show them, "if it holds" until the season ends.
import { useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import type { Badge } from '../../../shared/league/badges';
import { seasonOver } from '../sample/league';
import { useLeague } from '../hooks';
import EmptyNote from './EmptyNote';
import Tag from './Tag';
import ShareButton from './ShareButton';

const ORDER: Badge['kind'][] = ['bonus', 'machine', 'night', 'challenge', 'timing', 'long-haul'];

export function groupBadges(badges: Badge[]) {
  const groups = new Map<string, { badge: Badge; details: string[] }>();
  for (const b of badges) {
    const g = groups.get(b.name);
    if (g) g.details.push(b.detail);
    else groups.set(b.name, { badge: b, details: [b.detail] });
  }
  return [...groups.values()].sort((a, b) => ORDER.indexOf(a.badge.kind) - ORDER.indexOf(b.badge.kind));
}

export default function BadgeList({ badges, compact = false, final, limit, share }: { badges: Badge[]; compact?: boolean; /** A finished season: points are won, not "if it holds". */ final?: boolean; /** Show this many, with a button for the rest. */ limit?: number; /** Your own badges: a Share card for each (Nov 4). */ share?: { who: string; photo?: string } }) {
  const league = useLeague();
  const over = final ?? seasonOver(league);
  const [all, setAll] = useState(false);
  if (badges.length === 0) return <EmptyNote>No badges yet.</EmptyNote>;
  const grouped = groupBadges(badges);
  const groups = limit && !all ? grouped.slice(0, limit) : grouped;
  return (
    <>
    <Box component="ul" aria-label="Badges" sx={{ display: 'grid', gridTemplateColumns: compact ? 'repeat(auto-fill, minmax(150px, 1fr))' : 'repeat(auto-fill, minmax(150px, 1fr))', gap: 1, m: 0, p: 0, listStyle: 'none' }}>
      {groups.map(({ badge, details }) => (
        <Box component="li" key={badge.name} sx={{ border: 1, borderColor: badge.points ? 'primary.main' : 'divider', borderRadius: 2, px: 1.25, py: 1, minWidth: 0 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
            <Typography sx={{ fontWeight: 700, lineHeight: 1.25 }}>{badge.name}</Typography>
            {details.length > 1 && <Tag>×{details.length}</Tag>}
          </Box>
          {!compact && <Typography variant="body2" color="textSecondary" sx={{ mt: 0.25 }}>{details.length > 1 ? details.slice(0, 3).join(' · ') + (details.length > 3 ? ' …' : '') : details[0]}</Typography>}
          {badge.points && <Box sx={{ mt: 0.5 }}><Tag tone={over ? 'live' : 'good'}>{over ? `+${badge.points} points` : `+${badge.points} if it holds`}</Tag></Box>}
          {share && (!badge.points || over) && (
            <Box sx={{ mt: 0.75 }}>
              <ShareButton kicker="Badge earned" title={badge.name} lines={[share.who, details.length > 1 ? `${details.length} times` : details[0]!]} photo={share.photo} name={`badge-${badge.id}`} />
            </Box>
          )}
        </Box>
      ))}
    </Box>
    {limit && !all && grouped.length > limit && <Button size="small" onClick={() => setAll(true)} sx={{ mt: 1 }}>Show all {grouped.length} badges</Button>}
    </>
  );
}
