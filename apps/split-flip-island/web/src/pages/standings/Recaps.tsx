// Standings, "Recaps" tab (/standings/recaps): the public season recap of every finished league
// night, newest first (Matt, Nov 3). Each team's own recap is on its Home, Season tab.
import { useEffect, useMemo } from 'react';
import { useLocation } from 'react-router';
import Stack from '@mui/material/Stack';
import { recapWeeks, seasonRecap, type SeasonRecap } from '../../../../shared/league/recaps';
import { useLeague } from '../../hooks';
import EmptyNote from '../../ui/EmptyNote';
import { SeasonRecapCard } from '../../ui/Recaps';

export default function Recaps() {
  const league = useLeague();
  const { hash } = useLocation();
  const recaps = useMemo(() => recapWeeks(league).map((w) => seasonRecap(league, w)).filter((r): r is SeasonRecap => !!r), [league]);
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [hash, recaps.length]);
  if (recaps.length === 0) return <EmptyNote>The first recap comes out when the first league night ends.</EmptyNote>;
  return (
    <Stack spacing={2} sx={{ maxWidth: 760 }}>
      {recaps.map((r) => <SeasonRecapCard key={r.week} r={r} />)}
    </Stack>
  );
}
