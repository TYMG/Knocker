// Admin home: Instagram posts teams sent in for Social Media Master (Matt, Nov 3). Count one once
// @POCPBC has accepted it as a Collab; turn it down if it isn't one. Shown only when any wait.
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useAppDispatch, useLeague } from '../../hooks';
import { socialOf, team } from '../../sample/league';
import { sample } from '../../sample/slice';
import { showToast } from '../../store';
import Section from '../../ui/Section';

export default function SocialPosts() {
  const league = useLeague();
  const dispatch = useAppDispatch();
  const waiting = (league.socialPosts ?? []).filter((p) => p.status === 'waiting');
  if (waiting.length === 0) return null;
  const handle = socialOf(league).handle || 'the league';
  return (
    <Section title="Instagram posts to count">
      <Typography color="textSecondary" sx={{ mb: 1.5 }}>
        Count a post once {handle} has accepted it as a Collab. Each counted post goes toward Social Media Master.
      </Typography>
      <Stack spacing={1.5}>
        {waiting.map((p) => {
          const name = team(league, p.teamId).teamName;
          return (
            <Card key={p.id} sx={{ p: 2 }}>
              <Typography sx={{ fontWeight: 700 }}>{name}, week {p.week}</Typography>
              <Link href={p.url} target="_blank" rel="noopener noreferrer" sx={{ wordBreak: 'break-all' }}>{p.url}</Link>
              <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
                <Button variant="contained" onClick={() => { dispatch(sample.judgeSocialPost({ id: p.id, count: true })); dispatch(showToast(`Counted ${name}'s post.`)); }}>Count it</Button>
                <Button variant="outlined" onClick={() => { dispatch(sample.judgeSocialPost({ id: p.id, count: false, reason: 'Not a Collab with the league' })); dispatch(showToast(`Turned down ${name}'s post.`)); }}>Not a Collab</Button>
              </Stack>
            </Card>
          );
        })}
      </Stack>
    </Section>
  );
}
