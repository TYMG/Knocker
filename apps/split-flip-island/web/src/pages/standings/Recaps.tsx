// The public weekly recaps, inside Standings > Season (Matt, Nov 5): one tab per finished league
// night, newest first. Each team's own recap is on its Home (Tonight and Recaps tabs).
// A link to #week-3 (the recap pop-up, old /standings/recaps links) opens that week's tab.
import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router';
import Box from '@mui/material/Box';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import { recapWeeks, seasonRecap, type SeasonRecap } from '../../../../shared/league/recaps';
import { useLeague } from '../../hooks';
import EmptyNote from '../../ui/EmptyNote';
import { SeasonRecapCard } from '../../ui/Recaps';

export default function Recaps() {
  const league = useLeague();
  const { hash } = useLocation();
  const recaps = useMemo(() => recapWeeks(league).map((w) => seasonRecap(league, w)).filter((r): r is SeasonRecap => !!r), [league]);
  const asked = /^#week-(\d+)$/.exec(hash)?.[1];
  const [week, setWeek] = useState<number | undefined>(asked ? Number(asked) : undefined);
  // A new #week-N while the page is open (the recap pop-up's link) switches to that week.
  useEffect(() => { if (asked) setWeek(Number(asked)); }, [asked]);
  if (recaps.length === 0) return <EmptyNote>The first recap comes out when the first league night ends.</EmptyNote>;
  const shown = recaps.find((r) => r.week === week) ?? recaps[0]!;
  return (
    <Box sx={{ maxWidth: 760 }}>
      <Tabs value={shown.week} onChange={(_, v: number) => setWeek(v)} variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile aria-label="Weekly recaps" sx={{ borderBottom: 1, borderColor: 'divider', mb: 2 }}>
        {recaps.map((r) => <Tab key={r.week} value={r.week} label={`Week ${r.week}`} sx={{ minWidth: 0, px: 2 }} />)}
      </Tabs>
      <SeasonRecapCard r={shown} />
    </Box>
  );
}
