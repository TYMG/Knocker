// Standings, "Bonus" tab (/standings/bonus), Matt, Nov 5: the season-end prizes in one place.
// Each bonus star opens to its race; then the 10 points for each season high.
import Stack from '@mui/material/Stack';
import { useMe } from '../../hooks';
import BonusStars from '../../ui/BonusStars';
import SeasonHighBonusList from '../../ui/SeasonHighBonusList';

export default function Bonus() {
  const { myTeamId } = useMe();
  return (
    <Stack spacing={4} sx={{ maxWidth: 760 }}>
      <BonusStars myTeamId={myTeamId} />
      <SeasonHighBonusList myTeamId={myTeamId} />
    </Stack>
  );
}
