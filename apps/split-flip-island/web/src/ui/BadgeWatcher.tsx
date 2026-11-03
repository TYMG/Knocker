// Confetti and a toast when your team earns a new badge (Matt, Nov 3). The first time this phone
// sees the team, it remembers what's there without cheering, so nobody gets a flood of old ones.
import { useEffect, useMemo } from 'react';
import { teamBadges } from '../../../shared/league/badges';
import { useAppDispatch, useLeague, useLiveOn, useMe } from '../hooks';
import { showToast } from '../store';
import { celebrate } from './celebrate';

export default function BadgeWatcher() {
  const league = useLeague();
  const me = useMe();
  const dispatch = useAppDispatch();
  // The live league only: in the sample, demo actions would bury their own messages under badge toasts.
  const liveOn = useLiveOn();
  const teamId = liveOn && me.isTeam && me.team.status === 'approved' ? me.team.teamId : undefined;
  const ids = useMemo(() => (teamId ? teamBadges(league, teamId).map((b) => `${b.id}|${b.name}`) : []), [league, teamId]);
  const key = ids.join(',');
  useEffect(() => {
    if (!teamId) return;
    const name = `sfi-badges:${teamId}`;
    let seen: string[] | null = null;
    try { const raw = localStorage.getItem(name); seen = raw ? (JSON.parse(raw) as string[]) : null; } catch { return; }
    const now = key ? key.split(',') : [];
    try { localStorage.setItem(name, JSON.stringify(now)); } catch { /* private mode */ }
    if (seen === null) return;
    const fresh = now.filter((id) => !seen!.includes(id)).map((id) => id.split('|')[1]!);
    if (fresh.length === 0) return;
    dispatch(showToast(fresh.length === 1 ? `New badge: ${fresh[0]}!` : `New badges: ${fresh.slice(0, 3).join(', ')}${fresh.length > 3 ? '…' : ''}`));
    celebrate('first');
  }, [key, teamId, dispatch]);
  return null;
}
