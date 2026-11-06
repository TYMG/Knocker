// The Machines tab in the bottom bar (/machines), Matt, Nov 5: one sortable, searchable table of
// every machine, so it still works when the league has dozens. Tonight's status and the season's
// stats side by side. Each machine's own page has its scores and how to play it.
import { useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router';
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import InputAdornment from '@mui/material/InputAdornment';
import Link from '@mui/material/Link';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TableSortLabel from '@mui/material/TableSortLabel';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import SearchIcon from '@mui/icons-material/Search';
import ReportProblemIcon from '@mui/icons-material/ReportProblem';
import Tooltip from '@mui/material/Tooltip';
import { useLeague } from '../hooks';
import { currentWeek, isDown, machineTable, playLabel, playTime, shortScore } from '../sample/league';
import type { SMachine } from '../sample/types';
import EmptyNote from '../ui/EmptyNote';
import MachineArt from '../ui/MachineArt';
import Page from '../ui/Page';

// Matt, Nov 5: Machine, Games, High, Average, Low. Tonight's status is an icon by the name,
// shown only when a machine is down or out (it's in play most of the time).
type Col = 'name' | 'games' | 'high' | 'average' | 'low' | 'time';
const NUMBERS: { key: Exclude<Col, 'name'>; label: string }[] = [
  { key: 'games', label: 'Games' },
  { key: 'high', label: 'High' },
  { key: 'average', label: 'Average' },
  { key: 'low', label: 'Low' },
  // Nov 5: time elapsed goes with every set of game stats.
  { key: 'time', label: 'Avg game' }
];
type Status = 'In play' | 'Down' | 'Out tonight' | '';

interface Line { machine: SMachine; status: Status; games: number; average?: number; high?: number; low?: number; /** Average game length, ms. */ time?: number }

export default function Machines() {
  const league = useLeague();
  const week = currentWeek(league);
  const open = week.state === 'open';
  const lines = useMemo<Line[]>(() => {
    const stats = new Map(machineTable(league).map((r) => [r.machine.machineId, r]));
    const times = playTime(league).byMachine;
    return league.machines.filter((m) => !m.removed).map((m) => {
      const r = stats.get(m.machineId);
      const picked = open && week.machineIds.includes(m.machineId);
      const status: Status = !picked ? '' : week.out[m.machineId] ? 'Out tonight' : isDown(week, m.machineId) ? 'Down' : 'In play';
      const t = times.get(m.machineId);
      return { machine: m, status, games: r?.games ?? 0, average: r?.average, high: r?.high, low: r?.low, time: t?.games ? t.ms / t.games : undefined };
    });
  }, [league, week, open]);
  const [query, setQuery] = useState('');
  const [by, setBy] = useState<Col>('games');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const value = (l: Line): string | number => (by === 'name' ? l.machine.name : l[by] ?? -1);
    const out = lines.filter((l) => !q || l.machine.name.toLowerCase().includes(q)).sort((a, b) => {
      const x = value(a), y = value(b);
      const c = typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number);
      return (dir === 'asc' ? c : -c) || a.machine.name.localeCompare(b.machine.name);
    });
    return out;
  }, [lines, query, by, dir]);
  const sortBy = (c: Col) => {
    if (c === by) setDir(dir === 'asc' ? 'desc' : 'asc');
    else { setBy(c); setDir(c === 'name' ? 'asc' : 'desc'); }
  };
  const head = (c: Col, label: string, align: 'left' | 'right' = 'right') => (
    <TableCell key={c} align={align} sortDirection={by === c ? dir : false}>
      <TableSortLabel active={by === c} direction={by === c ? dir : align === 'left' ? 'asc' : 'desc'} onClick={() => sortBy(c)}>{label}</TableSortLabel>
    </TableCell>
  );

  return (
    <Page width="wide" title="Machines" subtitle="Tap a machine for its scores, stats and how to play it: rule sheet and tutorial. Scores are posted from Lines, after your game.">
      <Box sx={{ maxWidth: 960 }}>
        <TextField
          value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a machine" size="small" fullWidth
          slotProps={{ htmlInput: { 'aria-label': 'Find a machine' }, input: { startAdornment: <InputAdornment position="start"><SearchIcon /></InputAdornment> } }}
          sx={{ mb: 2, maxWidth: 420 }}
        />
        {shown.length === 0 ? (
          <EmptyNote>{lines.length === 0 ? 'No machines yet.' : `No machine called "${query.trim()}".`}</EmptyNote>
        ) : (
          <Card sx={{ overflowX: 'auto' }}>
            <Table size="small" aria-label="Machine stats">
              <TableHead>
                <TableRow>
                  <TableCell sortDirection={by === 'name' ? dir : false} sx={{ position: 'sticky', left: 0, bgcolor: 'background.paper', zIndex: 1 }}>
                    <TableSortLabel active={by === 'name'} direction={by === 'name' ? dir : 'asc'} onClick={() => sortBy('name')}>Machine</TableSortLabel>
                  </TableCell>
                  {NUMBERS.map((c) => head(c.key, c.label))}
                </TableRow>
              </TableHead>
              <TableBody>
                {shown.map((l) => (
                  <TableRow key={l.machine.machineId}>
                    <TableCell sx={{ position: 'sticky', left: 0, bgcolor: 'background.paper', zIndex: 1 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 130 }}>
                        <MachineArt machine={l.machine} size={28} />
                        <Link component={RouterLink} to={`/machines/${l.machine.machineId}`} sx={{ fontWeight: 700 }}>{l.machine.name}</Link>
                        {(l.status === 'Down' || l.status === 'Out tonight') && (
                          <Tooltip title={l.status === 'Down' ? 'Down for now' : 'Out tonight'}>
                            <ReportProblemIcon fontSize="small" color="secondary" aria-label={l.status === 'Down' ? 'Down for now' : 'Out tonight'} role="img" sx={{ flexShrink: 0 }} />
                          </Tooltip>
                        )}
                      </Box>
                    </TableCell>
                    <TableCell align="right">{l.games}</TableCell>
                    {(['high', 'average', 'low'] as const).map((k) => (
                      <TableCell key={k} align="right" title={l[k]?.toLocaleString('en-US')} sx={{ fontVariantNumeric: 'tabular-nums' }}>{l[k] === undefined ? '–' : shortScore(l[k]!)}</TableCell>
                    ))}
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{l.time === undefined ? '–' : playLabel(l.time)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
        <Typography variant="body2" color="textSecondary" sx={{ mt: 1.5 }}>
          {open ? <><ReportProblemIcon fontSize="inherit" color="secondary" sx={{ verticalAlign: '-0.15em' }} /> means down or out tonight. </> : null}Every game this season, second and third tries too. Tap a column to sort. Scores are rounded: 61M is 61 million.
        </Typography>
      </Box>
    </Page>
  );
}
