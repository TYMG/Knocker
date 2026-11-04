// "Someone took your 1st" (Matt, Nov 4): while a night is open, a toast when another team passes
// you for 1st on a machine tonight, so you can get back in line. Live league only, like the badge
// toasts. The bar TV shows the same moment to the room (TvMoments "first").
import { useEffect, useMemo, useRef } from 'react';
import { countedMachines, currentWeek, machineBoard } from '../sample/league';
import { useAppDispatch, useLeague, useLiveOn, useMe } from '../hooks';
import { showToast } from '../store';

export default function FirstWatcher() {
  const league = useLeague();
  const me = useMe();
  const dispatch = useAppDispatch();
  const liveOn = useLiveOn();
  const teamId = liveOn && me.isTeam && me.team.status === 'approved' ? me.team.teamId : undefined;
  // Machine -> the team in 1st tonight.
  const tops = useMemo(() => {
    const week = currentWeek(league);
    if (!teamId || week.state !== 'open') return undefined;
    return { week: week.week, top: Object.fromEntries(countedMachines(league, week).map((id) => [id, machineBoard(league, week.week, id)[0]?.team.teamId])) };
  }, [league, teamId]);
  const last = useRef<typeof tops>(undefined);
  useEffect(() => {
    const before = last.current;
    last.current = tops;
    if (!tops || !before || before.week !== tops.week || !teamId) return;
    const lost = Object.keys(tops.top).filter((id) => before.top[id] === teamId && tops.top[id] && tops.top[id] !== teamId);
    if (lost.length === 0) return;
    const id = lost[0]!;
    const machine = league.machines.find((m) => m.machineId === id)?.name ?? 'a machine';
    const by = league.teams.find((t) => t.teamId === tops.top[id])?.teamName ?? 'Another team';
    dispatch(showToast(lost.length === 1 ? `${by} just took your 1st on ${machine}. Get back in line!` : `You lost 1st on ${lost.length} machines. ${by} took ${machine}.`));
  }, [tops, teamId, league.machines, league.teams, dispatch]);
  return null;
}
