// The stats card on a machine page: games, average, median, high and low, for the season and
// for tonight (or the last night it was played), side by side.
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Typography from '@mui/material/Typography';
import { playLabel, type PlayTime, type ScoreStats } from '../sample/league';

const ROWS: { key: keyof Omit<ScoreStats, 'top'>; label: string }[] = [
  { key: 'games', label: 'Games' },
  { key: 'average', label: 'Average' },
  { key: 'median', label: 'Median' },
  { key: 'high', label: 'High' },
  { key: 'low', label: 'Low' }
];

export default function MachineStats({ season, week, weekLabel, time, only = false }: { season: ScoreStats; week?: ScoreStats; weekLabel: string; /** Game times (Nov 5): season and that night. */ time?: { season?: PlayTime; week?: PlayTime }; /** One column, no header (the machine page's tabs, Nov 5). */ only?: boolean }) {
  const cols = week ? 3 : 2;
  const cell = { py: 0.75, borderBottom: 1, borderColor: 'divider', fontVariantNumeric: 'tabular-nums' } as const;
  return (
    <Card sx={{ px: 2, py: 1.5 }}>
      <Box role="table" aria-label="Machine stats" sx={{ display: 'grid', gridTemplateColumns: `minmax(80px, auto) repeat(${cols - 1}, 1fr)`, columnGap: 2 }}>
        <Box role="row" sx={{ display: 'contents' }}>
          <Box role="columnheader" sx={{ ...cell, color: 'text.secondary' }} />
          <Box role="columnheader" sx={{ ...cell, fontWeight: 700, textAlign: 'right' }}>{only ? '' : 'Season'}</Box>
          {week && <Box role="columnheader" sx={{ ...cell, fontWeight: 700, textAlign: 'right' }}>{weekLabel}</Box>}
        </Box>
        {ROWS.map((r, i) => (
          <Box role="row" key={r.key} sx={{ display: 'contents', '& > *': i === ROWS.length - 1 ? { borderBottom: 0 } : {} }}>
            <Box role="rowheader" sx={{ ...cell, color: 'text.secondary' }}>{r.label}</Box>
            <Box role="cell" sx={{ ...cell, textAlign: 'right', fontWeight: 700 }}>{season[r.key].toLocaleString('en-US')}</Box>
            {week && <Box role="cell" sx={{ ...cell, textAlign: 'right' }}>{week[r.key].toLocaleString('en-US')}</Box>}
          </Box>
        ))}
        {time?.season && time.season.games > 0 && (['Average play time', 'Longest game'] as const).map((label) => {
          const val = (t?: PlayTime) => (!t || !t.games ? '' : label === 'Average play time' ? playLabel(t.ms / t.games) : playLabel(t.longest!.playMs!));
          return (
            <Box role="row" key={label} sx={{ display: 'contents' }}>
              <Box role="rowheader" sx={{ ...cell, color: 'text.secondary', borderBottom: 0 }}>{label}</Box>
              <Box role="cell" sx={{ ...cell, textAlign: 'right', fontWeight: 700, borderBottom: 0 }}>{val(time.season)}</Box>
              {week && <Box role="cell" sx={{ ...cell, textAlign: 'right', borderBottom: 0 }}>{val(time.week)}</Box>}
            </Box>
          );
        })}
      </Box>
      <Typography variant="body2" color="textSecondary" sx={{ mt: 1 }}>
        Every game counts, second and third tries too.
      </Typography>
    </Card>
  );
}
