// A team's no-shows, subs and forfeited turns, and what the forfeits cost (Matt, Nov 2). Shows
// nothing at all for a team with none of these. A season total below zero gets a polite nudge.
import Card from '@mui/material/Card';
import Typography from '@mui/material/Typography';
import { useLeague } from '../hooks';
import { FORFEIT_LIMIT, FORFEIT_PENALTY, standingsOf, teamRecord } from '../sample/league';
import { Row, RowCard } from './Rows';
import Section from './Section';

const weeks = (list: number[]) => (list.length === 1 ? `week ${list[0]}` : `weeks ${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);

export default function TeamRecord({ teamId, mine }: { teamId: string; mine?: boolean }) {
  const league = useLeague();
  const record = teamRecord(league, teamId);
  const total = standingsOf(league).find((r) => r.team.teamId === teamId)?.points ?? 0;
  if (!record.any && total >= 0) return null;
  const they = mine ? 'You' : 'They';
  // What brought them here, named only if it happened: "1 no-show and 3 forfeited turns".
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const parts = [record.noShows.length ? plural(record.noShows.length, 'no-show') : '', record.forfeits ? plural(record.forfeits, 'forfeited turn') : ''].filter(Boolean);
  const costs = parts.length ? parts.join(' and ') : 'Missed nights';
  return (
    <Section title="Season record">
      {total < 0 && (
        <Card variant="outlined" sx={{ p: 2, mb: 1.5, borderColor: 'error.main' }} data-testid="below-zero">
          <Typography sx={{ fontWeight: 700, color: 'error.main' }}>{total} points: below zero for now</Typography>
          <Typography variant="body2" sx={{ mt: 0.5 }}>
            {mine
              ? `We miss you when you're not here. ${costs} add up. Show up, play your turns, and you'll climb back.`
              : `${costs} add up. Every night they play is a night they climb back.`}
          </Typography>
        </Card>
      )}
      {record.any && (
        <RowCard>
          {record.noShows.length > 0 && (
            <Row>
              <div>
              <Typography sx={{ fontWeight: 700 }}>{record.noShows.length} no-show{record.noShows.length === 1 ? '' : 's'}</Typography>
              <Typography variant="body2" color="textSecondary">{they} missed {weeks(record.noShows)}. A missed night scores nothing.</Typography>
              </div>
            </Row>
          )}
          {record.subs.map((x) => (
            <Row key={`${x.week}-${x.out}`}>
              <div>
              <Typography sx={{ fontWeight: 700 }}>{x.out} used their sub</Typography>
              <Typography variant="body2" color="textSecondary">Week {x.week}: {x.sub} played in for them.</Typography>
              </div>
            </Row>
          ))}
          {record.forfeits > 0 && (
            <Row>
              <div>
              <Typography sx={{ fontWeight: 700, color: record.penalty ? 'error.main' : undefined }}>
                {record.forfeits} forfeited turn{record.forfeits === 1 ? '' : 's'}{record.penalty ? `: −${record.penalty} points` : ''}
              </Typography>
              <Typography variant="body2" color="textSecondary">
                Every {FORFEIT_LIMIT}rd forfeit costs {FORFEIT_PENALTY} points.
                {record.forfeits % FORFEIT_LIMIT === FORFEIT_LIMIT - 1 ? ' One more and it costs again.' : ''}
              </Typography>
              </div>
            </Row>
          )}
        </RowCard>
      )}
    </Section>
  );
}
