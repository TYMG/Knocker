// Standings, "Machines" tab (/standings/machines): every machine played this season side by
// side, like Match Play's machine stats. Sort by any column to find the hardest and easiest.
import { useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router';
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Link from '@mui/material/Link';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TableSortLabel from '@mui/material/TableSortLabel';
import Typography from '@mui/material/Typography';
import { useLeague } from '../../hooks';
import { machineTable, shortScore, type MachineTableRow } from '../../sample/league';
import EmptyNote from '../../ui/EmptyNote';
import MachineArt from '../../ui/MachineArt';

type Col = 'name' | 'games' | 'teams' | 'average' | 'median' | 'high' | 'low';
const COLS: { key: Col; label: string }[] = [
  { key: 'games', label: 'Games' },
  { key: 'teams', label: 'Teams' },
  { key: 'average', label: 'Average' },
  { key: 'median', label: 'Median' },
  { key: 'high', label: 'High' },
  { key: 'low', label: 'Low' }
];

const value = (r: MachineTableRow, c: Col) => (c === 'name' ? r.machine.name : r[c]);

export default function MachineTable() {
  const league = useLeague();
  const rows = useMemo(() => machineTable(league), [league]);
  const [by, setBy] = useState<Col>('games');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  const sorted = useMemo(() => {
    const out = [...rows].sort((a, b) => {
      const x = value(a, by), y = value(b, by);
      return typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number);
    });
    return dir === 'desc' ? out.reverse() : out;
  }, [rows, by, dir]);
  const sortBy = (c: Col) => {
    if (c === by) setDir(dir === 'asc' ? 'desc' : 'asc');
    else { setBy(c); setDir(c === 'name' ? 'asc' : 'desc'); }
  };

  if (rows.length === 0) return <EmptyNote>No games yet. Machine stats start with the first score.</EmptyNote>;
  return (
    <Box sx={{ maxWidth: 900 }}>
      <Typography color="textSecondary" sx={{ mb: 2 }}>
        Every game this season, second and third tries too. Tap a column to sort. Scores are rounded: 61M is 61 million.
      </Typography>
      <Card sx={{ overflowX: 'auto' }}>
        <Table size="small" aria-label="Machine stats">
          <TableHead>
            <TableRow>
              <TableCell sortDirection={by === 'name' ? dir : false} sx={{ position: 'sticky', left: 0, bgcolor: 'background.paper', zIndex: 1 }}>
                <TableSortLabel active={by === 'name'} direction={by === 'name' ? dir : 'asc'} onClick={() => sortBy('name')}>Machine</TableSortLabel>
              </TableCell>
              {COLS.map((c) => (
                <TableCell key={c.key} align="right" sortDirection={by === c.key ? dir : false}>
                  <TableSortLabel active={by === c.key} direction={by === c.key ? dir : 'desc'} onClick={() => sortBy(c.key)}>{c.label}</TableSortLabel>
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {sorted.map((r) => (
              <TableRow key={r.machine.machineId}>
                <TableCell sx={{ position: 'sticky', left: 0, bgcolor: 'background.paper', zIndex: 1 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 130 }}>
                    <MachineArt machine={r.machine} size={28} />
                    <Link component={RouterLink} to={`/machines/${r.machine.machineId}`} sx={{ fontWeight: 700 }}>{r.machine.name}</Link>
                  </Box>
                </TableCell>
                <TableCell align="right">{r.games}</TableCell>
                <TableCell align="right">{r.teams}</TableCell>
                {(['average', 'median', 'high', 'low'] as const).map((k) => (
                  <TableCell key={k} align="right" title={r[k].toLocaleString('en-US')} sx={{ fontVariantNumeric: 'tabular-nums' }}>{shortScore(r[k])}</TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </Box>
  );
}
