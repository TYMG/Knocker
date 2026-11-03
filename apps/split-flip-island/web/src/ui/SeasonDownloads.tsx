// Download a season as spreadsheet files (CSV, opens in Excel, Numbers or Google Sheets):
// the standings (both scoring options and the tiebreak), every score, the challenges, and the
// league log. Made in the browser from what the page already has. Never phone numbers or PINs.
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import DownloadIcon from '@mui/icons-material/Download';
import { machine, season, scoringOf, team } from '../sample/league';
import type { SampleState } from '../sample/types';

const cell = (v: unknown) => {
  const t = v === undefined || v === null ? '' : String(v);
  // Quote anything with a comma, quote or line break; a leading = + - @ is made safe for spreadsheets.
  const safe = /^[=+\-@]/.test(t) && !/^-?\d/.test(t) ? `'${t}` : t;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const csv = (rows: unknown[][]) => rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';

function save(name: string, text: string) {
  const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function standingsCsv(l: SampleState) {
  const s = season(l);
  const official = scoringOf(l);
  const o1 = new Map(s.option1.map((r) => [r.team.teamId, r]));
  return csv([
    ['Place', 'Team', 'Players', `Points (${official === 'option2' ? 'Option 2, official' : 'Option 2'})`, `Points (${official === 'option1' ? 'Option 1, official' : 'Option 1'})`, 'Total machine points (tiebreak)', 'Forfeit penalty'],
    ...s[official].map((r) => [r.rank, r.team.teamName, r.team.players.filter(Boolean).join(' and '), s.option2.find((x) => x.team.teamId === r.team.teamId)?.points, o1.get(r.team.teamId)?.points, r.machinePoints, r.penalty ? -r.penalty : ''])
  ]);
}

export function scoresCsv(l: SampleState) {
  return csv([
    ['Week', 'Team', 'Machine', 'Score', 'Posted at', 'Entered by', 'Status', 'Reason'],
    ...l.scores.map((x) => [x.week, team(l, x.teamId).teamName, machine(l, x.machineId).name, x.score, x.at, x.enteredBy, x.status, x.reason ?? ''])
  ]);
}

export function challengesCsv(l: SampleState) {
  return csv([
    ['Week', 'From', 'To', 'Machine', 'Points', 'Status', 'Winner'],
    ...l.challenges.map((c) => [c.week, team(l, c.fromTeamId).teamName, team(l, c.toTeamId).teamName, machine(l, c.machineId).name, c.stake, c.status, c.winnerTeamId ? team(l, c.winnerTeamId).teamName : ''])
  ]);
}

export function logCsv(l: SampleState) {
  return csv([['When', 'Kind', 'What happened', 'Reason'], ...l.log.map((e) => [e.at, e.kind, e.action, e.reason ?? ''])]);
}

export default function SeasonDownloads({ league, name }: { league: SampleState; name: string }) {
  const slug = (t: string) => t.replace(/[^\w-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').toLowerCase();
  const file = (what: string) => `${slug(name)}-${slug(what)}.csv`;
  const items: [string, () => string][] = [
    ['Standings', () => standingsCsv(league)],
    ['Every score', () => scoresCsv(league)],
    ['Challenges', () => challengesCsv(league)],
    ['League log', () => logCsv(league)]
  ];
  return (
    <div>
      <Typography variant="body2" color="textSecondary" sx={{ mb: 1 }}>Spreadsheet files (CSV) that open in Excel, Numbers or Google Sheets. No phone numbers or PINs.</Typography>
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
        {items.map(([label, make]) => (
          <Button key={label} size="small" variant="outlined" startIcon={<DownloadIcon />} onClick={() => save(file(label), make())}>{label}</Button>
        ))}
      </Stack>
    </div>
  );
}
