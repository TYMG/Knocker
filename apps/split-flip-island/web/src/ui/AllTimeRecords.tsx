// All-time records on a machine (Matt, Nov 4): the best games ever on it, every season. The sample
// has this season and last; the live league asks the server for its archived seasons once.
import { useEffect, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { allTimeRecords } from '../../../shared/league/stats';
import { useLeague, useLiveOn } from '../hooks';
import { live } from '../live/client';
import { samplePast } from '../sample/pastSeason';
import type { SampleState } from '../sample/types';
import { formatScore } from '../lib/format';
import { ordinal } from '../sample/time';
import EmptyNote from './EmptyNote';
import { Row, RowCard, RowText } from './Rows';
import Section from './Section';
import Tag from './Tag';

type Past = { title: string; current: false; league: SampleState }[];
let pastCache: Promise<Past> | undefined;
const livePast = () => (pastCache ??= live.seasons()
  .then(({ seasons }) => Promise.all(seasons.map((x) => live.pastSeason(x.seasonId).then((p) => ({ title: p.season.title, current: false as const, league: p.league })))))
  .catch(() => { pastCache = undefined; return []; }));

export default function AllTimeRecords({ machineName }: { machineName: string }) {
  const league = useLeague();
  const liveOn = useLiveOn();
  const [past, setPast] = useState<Past | null>(liveOn ? null : [{ title: samplePast().season.title, current: false, league: samplePast().league }]);
  useEffect(() => {
    if (!liveOn) return;
    let alive = true;
    void livePast().then((p) => alive && setPast(p));
    return () => { alive = false; };
  }, [liveOn]);
  const rows = useMemo(() => allTimeRecords([{ title: 'This season', current: true, league }, ...(past ?? [])], machineName), [league, past, machineName]);
  return (
    <Section title="All-time records" aside={past ? `${past.length + 1} ${past.length ? 'seasons' : 'season'}` : undefined}>
      {rows.length === 0 ? <EmptyNote>No games on it yet, any season.</EmptyNote> : (
        <RowCard>
          {rows.map((r, i) => (
            <Row key={`${r.season}-${r.teamName}`}>
              <Typography sx={{ fontWeight: 700, width: 32, flexShrink: 0 }}>{ordinal(i + 1)}</Typography>
              <Box component="img" src={r.teamPhoto} alt="" sx={{ width: 36, height: 36, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
              <RowText primary={r.teamName} secondary={`${r.players.join(' & ')} · ${r.season}, week ${r.week}`} />
              <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                <Typography sx={{ fontWeight: 700 }}>{formatScore(r.score)}</Typography>
                {i === 0 && <Tag tone="live">Record</Tag>}
              </Box>
            </Row>
          ))}
        </RowCard>
      )}
    </Section>
  );
}
