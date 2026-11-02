// Scores that survive bad bar wifi (Matt, Nov 2). When a phone loses signal while posting a
// score, the score and its photo stay on the phone and go out on their own once there's signal:
// when the phone says it's back online, every 15 seconds, and when the app comes back to the
// front. The photo uploads first and its storage keys are kept, so a retry never uploads twice;
// the server knows a score by its photo, so a retry that already went in isn't posted again.
//
// Only network trouble (no answer, or the server busy) keeps a score waiting. If the server
// says no (the night closed, the machine went out), the score is set aside with the reason, for
// the team to see and dismiss.
import { useSyncExternalStore } from 'react';
import { live, LiveError } from './client';

export interface WaitingScore {
  id: string;
  machineId: string;
  machineName: string;
  score: number;
  /** The photo, shrunk, as an image address. Dropped once it's uploaded. */
  photo?: string;
  keys?: { photoKey: string; thumbKey: string };
  at: string;
  /** Set when the server refused it: the reason, for the team. */
  refused?: string;
}

const KEY = 'sfi-outbox';
let items: WaitingScore[] = load();
const listeners = new Set<() => void>();
let sending = false;

function load(): WaitingScore[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as WaitingScore[]; } catch { return []; }
}
function save(next: WaitingScore[]) {
  items = next;
  // A full or blocked storage keeps the list in memory: it still sends while the app is open.
  try { localStorage.setItem(KEY, JSON.stringify(items)); } catch { /* memory only */ }
  for (const l of listeners) l();
}
const update = (id: string, change: Partial<WaitingScore>) => save(items.map((x) => (x.id === id ? { ...x, ...change } : x)));

/** No answer at all, or the server too busy to take it: worth trying again. */
export function isNetworkTrouble(err: unknown): boolean {
  if (!(err instanceof LiveError)) return true; // fetch failed: no signal
  return [0, 408, 429, 500, 502, 503, 504].includes(err.status);
}

/** Keeps a score that couldn't be sent. `keys` when its photo already went up. */
export function keepScore(s: { machineId: string; machineName: string; score: number; photo: string; keys?: WaitingScore['keys'] }) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  save([...items, { id, machineId: s.machineId, machineName: s.machineName, score: s.score, ...(s.keys ? { keys: s.keys } : { photo: s.photo }), at: new Date().toISOString() }]);
}

export const dismiss = (id: string) => save(items.filter((x) => x.id !== id));

/** Tries to send everything waiting, oldest first. Stops at the first sign of no signal. */
export async function sendWaiting(onSent?: (s: WaitingScore) => void): Promise<void> {
  if (sending) return;
  sending = true;
  try {
    for (const item of [...items]) {
      if (item.refused) continue;
      try {
        let keys = item.keys;
        if (!keys) {
          keys = await live.uploadScorePhoto(item.photo ?? '');
          update(item.id, { keys, photo: undefined });
        }
        await live.postScore(item.machineId, item.score, keys);
        dismiss(item.id);
        onSent?.(item);
      } catch (err) {
        if (isNetworkTrouble(err)) return;
        update(item.id, { refused: (err as Error).message });
      }
    }
  } finally {
    sending = false;
  }
}

/** Starts the retries. Call once when the app starts; returns the stop. */
export function startOutbox(onSent: (s: WaitingScore) => void): () => void {
  const tick = () => { if (items.some((x) => !x.refused) && (navigator.onLine ?? true)) void sendWaiting(onSent); };
  const timer = window.setInterval(tick, 15_000);
  window.addEventListener('online', tick);
  document.addEventListener('visibilitychange', tick);
  tick();
  return () => { window.clearInterval(timer); window.removeEventListener('online', tick); document.removeEventListener('visibilitychange', tick); };
}

/** The scores waiting on this phone (and any set aside), for the banner. */
export function useWaitingScores(): WaitingScore[] {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => items);
}
