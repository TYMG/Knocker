// Check in teams: used at the door as teams arrive. One tap per team. Teams that have not shown
// up are listed first because they are the ones the admin is looking for; checked-in teams sit
// below with the time and an Undo for a tap on the wrong row.

import Button from '@mui/material/Button';
import { playersLine } from '../../ui/players';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useAppDispatch, useLeague } from '../../hooks';
import { nightStatus, teamsIn } from '../../sample/league';
import { sample } from '../../sample/slice';
import { clock } from '../../sample/time';
import type { STeam } from '../../sample/types';
import { showToast } from '../../store';
import EmptyNote from '../../ui/EmptyNote';
import Page from '../../ui/Page';
import { Row, RowCard, RowText } from '../../ui/Rows';
import Section from '../../ui/Section';
import Split from '../../ui/Split';
import TeamAvatar from '../../ui/TeamAvatar';
import CodeBox from '../../ui/CodeBox';
import { ADMIN_HOME, NightClosed } from './nightShared';
import { checkInWindow } from '../../sample/league';

/** First names help the admin match a face to a team at the door. */
const players = (team: STeam) => playersLine(team);

export default function CheckIn() {
  const league = useLeague();
  const dispatch = useAppDispatch();
  const night = nightStatus(league);
  // Only teams that count this week. A team approved tonight starts next week.
  const teams = teamsIn(league, night.week.week);
  const here = teams.filter((t) => league.checkIns[t.teamId]).sort((a, b) => (league.checkIns[a.teamId]! < league.checkIns[b.teamId]! ? 1 : -1)); // newest first
  const requests = league.checkInRequests ?? {};
  // Teams that tapped "I'm here" in the app, oldest first: they have been waiting longest.
  const waiting = teams.filter((t) => !league.checkIns[t.teamId] && requests[t.teamId]).sort((a, b) => (requests[a.teamId]! < requests[b.teamId]! ? -1 : 1));
  const missing = teams.filter((t) => !league.checkIns[t.teamId] && !requests[t.teamId]).sort((a, b) => a.teamName.localeCompare(b.teamName));

  const win = checkInWindow(league);
  if (!night.open && !win.open) {
    return (
      <Page title="Check in teams" back={ADMIN_HOME}>
        <NightClosed week={night.week.week}>Teams are checked in only while a league night is open.</NightClosed>
      </Page>
    );
  }

  const tonightSubs = (league.subs ?? []).filter((x) => x.week === night.week.week);
  const summary = !night.open ? `The night opens in ${win.minutesToOpen} minutes. Teams can check in now.` : teams.length === 0 ? 'No teams are in the league this week.' : missing.length === 0 ? `All ${teams.length} teams are here` : `${here.length} of ${teams.length} teams are here`;

  return (
    <Page width="split" title="Check in teams" subtitle={summary} back={ADMIN_HOME}>
      <Split spacing={3} ratio="1fr 1fr" left={<>
        <Section small title="Check in by QR code">
          {/* The same code is on the bar TV. Scanning opens "I'm here"; you still confirm below. */}
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
            <CodeBox to="/check-in" size={132} />
            <Stack spacing={1} sx={{ minWidth: 0 }}>
              <Typography variant="body2">Teams scan this (or the code on the bar TV) to tap "I'm here". They show up under "Says they're here" for you to confirm.</Typography>
              <Button size="small" variant="outlined" onClick={() => window.print()} sx={{ alignSelf: 'flex-start' }}>Print it</Button>
            </Stack>
          </Stack>
        </Section>
        {waiting.length > 0 && (
          <Section small title="Says they're here" aside={waiting.length}>
            <RowCard>
              {waiting.map((t) => (
                <Row key={t.teamId} sx={{ py: 1.5 }}>
                  <TeamAvatar team={t} size={44} />
                  <RowText
                    primary={t.teamName}
                    secondary={(() => {
                      const subs = league.pendingSubs?.[t.teamId] ?? [];
                      const base = `${players(t)}. Tapped "I'm here" at ${clock(requests[t.teamId]!)}`;
                      if (subs.length === 0) return base;
                      const list = subs.map((x) => `${x.subName} in for ${t.players[x.outPlayer]}`).join(' and ');
                      return `${base}. ${subs.length === 2 ? 'Two subs' : 'Sub'}: ${list} (${subs.length === 2 ? 'both subs for the season' : 'their one sub this season'})`;
                    })()}
                  />
                  <Stack direction="row" spacing={0.5} sx={{ flexShrink: 0 }}>
                    <Button
                      aria-label={`${t.teamName} is not here`}
                      onClick={() => {
                        dispatch(sample.declineCheckIn(t.teamId));
                        dispatch(showToast(`${t.teamName} can tap "I'm here" again when they arrive`));
                      }}
                      sx={{ minHeight: 48 }}
                    >
                      Not here
                    </Button>
                    <Button
                      variant="contained"
                      color="secondary"
                      aria-label={`Confirm ${t.teamName} is here`}
                      onClick={() => {
                        dispatch(sample.checkIn(t.teamId));
                        dispatch(showToast(`Checked in ${t.teamName}`));
                      }}
                      sx={{ minHeight: 48, whiteSpace: 'nowrap' }}
                    >
                      Confirm
                    </Button>
                  </Stack>
                </Row>
              ))}
            </RowCard>
          </Section>
        )}

        <Section small title="Not here yet" aside={missing.length || undefined}>
          {missing.length === 0 ? (
            <EmptyNote>{teams.length === 0 ? 'Nobody to check in.' : waiting.length ? 'Everyone else is here or waiting above.' : 'Everyone is here.'}</EmptyNote>
          ) : (
            <RowCard>
              {missing.map((t) => (
                <Row key={t.teamId} sx={{ py: 1.5 }}>
                  <TeamAvatar team={t} size={44} />
                  <RowText primary={t.teamName} secondary={players(t)} />
                  <Button
                    variant="contained"
                    color="secondary"
                    size="large"
                    aria-label={`Check in ${t.teamName}`}
                    onClick={() => {
                      dispatch(sample.checkIn(t.teamId));
                      dispatch(showToast(`Checked in ${t.teamName}`));
                    }}
                    sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}
                  >
                    Check in
                  </Button>
                </Row>
              ))}
            </RowCard>
          )}
        </Section>

      </>} right={<>
        <Section small title="Checked in" aside={here.length || undefined}>
          {here.length === 0 ? (
            <EmptyNote>Nobody is checked in yet.</EmptyNote>
          ) : (
            <RowCard>
              {here.map((t) => (
                <Row key={t.teamId}>
                  <TeamAvatar team={t} />
                  <RowText
                    primary={t.teamName}
                    secondary={(() => {
                      const subs = tonightSubs.filter((x) => x.teamId === t.teamId);
                      return `Checked in at ${clock(league.checkIns[t.teamId]!)}${subs.length ? `. ${subs.length === 2 ? 'Subs' : 'Sub'}: ${subs.map((x) => `${x.subName} in for ${t.players[x.outPlayer]}`).join(', ')}` : ''}`;
                    })()}
                  />
                  <Button
                    aria-label={`Undo check-in for ${t.teamName}`}
                    onClick={() => {
                      dispatch(sample.undoCheckIn(t.teamId));
                      dispatch(showToast(`${t.teamName} is no longer checked in`));
                    }}
                    sx={{ flexShrink: 0, minHeight: 48 }}
                  >
                    Undo
                  </Button>
                </Row>
              ))}
            </RowCard>
          )}
        </Section>
      </>} />
    </Page>
  );
}
