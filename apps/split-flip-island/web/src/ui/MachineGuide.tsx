// "How to play it" on a machine page: the rule sheet and the YouTube tutorial an admin picked
// (Matt, Nov 3). Hidden when there are none, except to admins, who get a way to add them.
import { Link as RouterLink } from 'react-router';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import YouTubeIcon from '@mui/icons-material/YouTube';
import type { SMachine } from '../sample/types';
import Section from './Section';

export default function MachineGuide({ machine, isAdmin }: { machine: SMachine; isAdmin: boolean }) {
  const { rules, video } = machine.guide ?? {};
  if (!rules && !video) {
    if (!isAdmin) return null;
    return (
      <Section title="How to play it">
        <Typography color="textSecondary" sx={{ mb: 1 }}>No rule sheet or tutorial yet.</Typography>
        <Button component={RouterLink} to="/admin/machines" variant="outlined">Add a guide</Button>
      </Section>
    );
  }
  return (
    <Section title="How to play it">
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        {rules && (
          <Button variant="outlined" size="large" startIcon={<MenuBookIcon />} href={rules} target="_blank" rel="noopener noreferrer">
            Rule sheet
          </Button>
        )}
        {video && (
          <Button variant="outlined" size="large" startIcon={<YouTubeIcon />} href={video} target="_blank" rel="noopener noreferrer">
            Watch the tutorial
          </Button>
        )}
      </Stack>
      <Typography variant="body2" color="textSecondary" sx={{ mt: 1 }}>Opens in a new tab.</Typography>
    </Section>
  );
}
