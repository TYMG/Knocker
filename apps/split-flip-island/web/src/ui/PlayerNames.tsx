// A team's players, each name linking to their career page when they have a player account
// (Matt, Nov 4). A "team only" partner is plain text.
import { Fragment } from 'react';
import { Link as RouterLink } from 'react-router';
import Link from '@mui/material/Link';
import type { STeam } from '../sample/types';
import { playerLabel } from './players';

export default function PlayerNames({ team, joiner = ' · ' }: { team: STeam; joiner?: string }) {
  const seats = ([0, 1] as const).filter((i) => team.players[i]);
  return (
    <>
      {seats.map((i, k) => {
        const label = playerLabel(team.players[i], team.pronouns?.[i]);
        const id = team.playerIds?.[i];
        return (
          <Fragment key={i}>
            {k > 0 && joiner}
            {id ? <Link component={RouterLink} to={`/players/${id}`} color="inherit" underline="always">{label}</Link> : label}
          </Fragment>
        );
      })}
    </>
  );
}
