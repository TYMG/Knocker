// Talking to the league server. Used only when the "Live league" switch is on; the sample
// league never sends anything. Tokens are kept on this phone: a team's for a week (the server's
// own limit), an admin's until the browser is closed.
import type { AuthResponse, AdminAuthResponse, TwoStepSetup, UploadResponse, PresignedUpload, RegisterRequest } from '../../../shared/types';
import type { SampleState } from '../sample/types';
import { resizeImage } from '../lib/photos';

const TEAM_KEY = 'sfi-live-team';
const ADMIN_KEY = 'sfi-live-admin';
const SOLO_KEY = 'sfi-live-solo';
const PLAYER_KEY = 'sfi-live-player';

const read = (store: Storage, key: string) => { try { return store.getItem(key) ?? ''; } catch { return ''; } };
const write = (store: Storage, key: string, value: string) => { try { if (value) store.setItem(key, value); else store.removeItem(key); } catch { /* private window */ } };

export const tokens = {
  team: () => read(localStorage, TEAM_KEY),
  admin: () => read(sessionStorage, ADMIN_KEY),
  setTeam: (t: string) => write(localStorage, TEAM_KEY, t),
  setAdmin: (t: string) => write(sessionStorage, ADMIN_KEY, t),
  /** A solo player on the waitlist (kept a week, like a team's). */
  solo: () => read(localStorage, SOLO_KEY),
  setSolo: (t: string) => write(localStorage, SOLO_KEY, t),
  /** A player's own account (30 days, the server's limit). Sent with every call, beside the team's. */
  player: () => read(localStorage, PLAYER_KEY),
  setPlayer: (t: string) => write(localStorage, PLAYER_KEY, t),
  clear: () => { write(localStorage, TEAM_KEY, ''); write(sessionStorage, ADMIN_KEY, ''); write(localStorage, SOLO_KEY, ''); write(localStorage, PLAYER_KEY, ''); }
};

export class LiveError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

/**
 * Asks the admin for a code from their authenticator app; resolves '' if they cancel. Set by
 * AdminCodeDialog. A hard change (a score, removing or renaming a team, a PIN reset) is answered
 * with 428 until a fresh code comes with it (Matt, Oct 30).
 */
let askForCode: ((message: string) => Promise<string>) | null = null;
export const setCodeAsker = (ask: typeof askForCode) => { askForCode = ask; };

async function call<T>(path: string, body?: unknown, code?: string): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  // An admin who is also signed in as a team acts as the admin.
  if (tokens.admin()) headers['x-admin-token'] = tokens.admin();
  else if (tokens.team()) headers['x-team-token'] = tokens.team();
  else if (tokens.solo()) headers['x-solo-token'] = tokens.solo();
  // Phone notifications are the exception: an admin on a team wants both the team's alerts and
  // the admins' (machine problems), so the phone signs up as both.
  if (path.startsWith('push/') && tokens.admin() && tokens.team()) headers['x-team-token'] = tokens.team();
  if (tokens.player()) headers['x-player-token'] = tokens.player();
  if (code) headers['x-admin-code'] = code;
  const res = await fetch(`/api/${path}`, { method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = (data as { error?: string }).error ?? `The league server said ${res.status}.`;
    // A hard change: ask for the code and send it again (the asker shows why, e.g. a wrong code).
    if (res.status === 428 && askForCode && tokens.admin()) {
      const typed = await askForCode(message);
      if (!typed) throw new LiveError('Not changed: no code was typed.', 428);
      return call<T>(path, body, typed);
    }
    // A token the server no longer accepts: forget it, so the next call goes as a visitor.
    if (res.status === 401 && (tokens.admin() || tokens.team() || tokens.solo() || tokens.player()) && !path.includes('login') && !path.startsWith('players/me/') && !path.startsWith('players/reset')) tokens.clear();
    throw new LiveError(message, res.status);
  }
  return data as T;
}

/** One call with a given admin token instead of the saved ones (the two-step setup). */
async function callWith<T>(path: string, adminToken: string, body: unknown): Promise<T> {
  const res = await fetch(`/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-token': adminToken }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new LiveError((data as { error?: string }).error ?? `The league server said ${res.status}.`, res.status);
  return data as T;
}

export interface PlayerView { playerId: string; name: string; pronouns?: string; private: boolean; mustChange?: boolean }
export interface AdminPlayerRow { playerId: string; name: string; pronouns?: string; private: boolean; createdAt: string; team?: { teamId: string; teamName: string; status: string; seat: 0 | 1 }; mustChange?: boolean }
export interface PlayerAuth { playerToken: string; player: PlayerView; team?: AuthResponse }
export interface InviteView { inviteId: string; teamName: string; from: string; to: string; createdAt: string }
/** Keeps a player's log-in, and their team's when they're on one. */
function keepPlayer(r: PlayerAuth) {
  tokens.setPlayer(r.playerToken);
  if (r.team) tokens.setTeam(r.team.token);
}

/** A past season, as the list shows it (api/src/seasons.ts). */
export interface SeasonSummary {
  seasonId: string; title: string; startDate: string; endDate: string; teams: number;
  champion?: { teamId: string; teamName: string }; secondChance?: { teamId: string; teamName: string };
  championPhoto?: string; championThumb?: string; archivedAt: string; deletedAt?: string;
}

/** teamToken: a solo player whose phone is now on a team. soloGone: they left the waitlist. */
export interface LeagueResponse { version: number; league: SampleState; teamToken?: string; soloToken?: string; soloGone?: boolean }
/** What GET /api/league says when there is no league yet. */
export interface NoLeagueResponse { version: 0; league: null; viewer: { role: 'visitor' | 'team' | 'admin'; adminName: string; adminIsOwner: boolean } }

export const live = {
  /** A player's career across every season (api/src/players.ts). */
  player: (playerId: string) => call<import('../../../shared/league/players').Career>(`players/${encodeURIComponent(playerId)}`),
  league: () => call<LeagueResponse | NoLeagueResponse>('league'),
  action: (type: string, payload: unknown) => call<LeagueResponse>('league/action', { type, payload }),

  async logIn(teamName: string, pin: string) {
    const r = await call<AuthResponse>('login', { teamName, pin });
    tokens.setTeam(r.token);
    void import('./push').then((p) => p.resendPush());
    return r;
  },
  /**
   * Admin log-in, two steps. With the password alone the server answers needsCode (send it
   * again with the 6-digit code) or setupToken (no authenticator yet: add one with the calls below).
   */
  async adminLogIn(name: string, password: string, code?: string) {
    const r = await call<AdminAuthResponse>('admin/login', { name, password, ...(code ? { code } : {}) });
    if (r.token) tokens.setAdmin(r.token);
    return r;
  },
  /** A key for the admin's authenticator app. The setup token is held by the page, never saved. */
  startTwoStep: (setupToken: string) => callWith<TwoStepSetup>('admin/2fa/start', setupToken, {}),
  async confirmTwoStep(setupToken: string, code: string) {
    const r = await callWith<AdminAuthResponse>('admin/2fa/confirm', setupToken, { code });
    if (r.token) tokens.setAdmin(r.token);
    return r;
  },
  logOut: () => tokens.clear(),

  /** Sign-up: the photo goes straight to storage first, then the team is created with it. */
  async signUp(request: Omit<RegisterRequest, 'photoKey'>, photoDataUrl: string) {
    const up = await call<UploadResponse>('uploads', { purpose: 'team' });
    await upload(up.photo, await dataUrlToBlob(photoDataUrl));
    const r = await call<AuthResponse>('teams', { ...request, photoKey: up.photo.key });
    tokens.setTeam(r.token);
    return r;
  },

  // ---- Player accounts (api/src/players.ts, playerTeams.ts) ----

  async createPlayer(body: { name: string; pronouns?: string; phone: string; password: string }) {
    const r = await call<PlayerAuth>('players', body);
    tokens.setPlayer(r.playerToken);
    return r;
  },
  async logInPlayer(phone: string, password: string) {
    const r = await call<PlayerAuth>('players/login', { phone, password });
    keepPlayer(r);
    return r;
  },
  resetStart: (phone: string) => call<{ ok: true; textsOff?: boolean }>('players/reset/start', { phone }),
  async resetFinish(phone: string, code: string, password: string) {
    const r = await call<PlayerAuth>('players/reset', { phone, code, password });
    keepPlayer(r);
    return r;
  },
  me: () => call<{ player: PlayerView }>('players/me'),
  updateMe: (body: { private?: boolean; pronouns?: string }) => call<{ player: PlayerView }>('players/me', body),
  async changePassword(current: string, password: string) {
    const r = await call<PlayerAuth>('players/me/password', { current, password });
    tokens.setPlayer(r.playerToken);
    return r;
  },
  async deleteAccount(password: string) {
    await call<{ ok: true }>('players/me/delete', { password });
    tokens.setPlayer('');
  },
  invites: () => call<{ received: InviteView[]; sent: InviteView[] }>('players/invites'),
  /** Starts a team: the photo goes up first. Team only: the team is made now; invite: the partner says yes later. */
  async startTeam(body: { teamName: string; pin: string; texts: boolean; partner: { invite: string } | { teamOnly: { name: string; pronouns?: string; phone: string } } }, photoDataUrl: string) {
    const up = await call<UploadResponse>('uploads', { purpose: 'team' });
    await upload(up.photo, await dataUrlToBlob(photoDataUrl));
    const r = await call<AuthResponse | { invited: InviteView }>('players/team', { ...body, photoKey: up.photo.key });
    if ('token' in r) tokens.setTeam(r.token);
    return r;
  },
  async answerInvite(inviteId: string, accept: boolean) {
    const r = await call<AuthResponse | { ok: true }>('players/invites/answer', { inviteId, accept });
    if ('token' in r) tokens.setTeam(r.token);
    return r;
  },
  cancelInvite: (inviteId: string) => call<{ ok: true }>('players/invites/cancel', { inviteId }),

  /** A score: the photo and a small copy go to storage, then the score is posted with them. */
  /** A score's photo goes up first; its keys are kept so a retry never uploads it twice (outbox.ts). */
  async uploadScorePhoto(photoDataUrl: string) {
    const up = await call<UploadResponse>('uploads', { purpose: 'score' });
    const photo = await dataUrlToBlob(photoDataUrl);
    await upload(up.photo, photo);
    await upload(up.thumb!, await resizeImage(photo, 320, 0.75));
    return { photoKey: up.photo.key, thumbKey: up.thumb!.key };
  },
  postScore: (machineId: string, score: number, keys: { photoKey: string; thumbKey: string }) => call<{ version: number }>('scores', { machineId, score, ...keys }),

  /** An admin enters a score for a team: the photo (if any) uploads first. */
  async adminEnterScore(p: { teamId: string; machineId: string; score: number; reason: string; noPhoto: boolean }, photoDataUrl?: string) {
    let keys: { photoKey?: string; thumbKey?: string } = {};
    if (!p.noPhoto && photoDataUrl) {
      const up = await call<UploadResponse>('uploads', { purpose: 'score', teamId: p.teamId });
      const photo = await dataUrlToBlob(photoDataUrl);
      await upload(up.photo, photo);
      await upload(up.thumb!, await resizeImage(photo, 320, 0.75));
      keys = { photoKey: up.photo.key, thumbKey: up.thumb!.key };
    }
    return call<{ version: number }>('admin/scores', { ...p, ...keys });
  },

  /** One finals (or playoff) score: the photo uploads first, then the server saves the score with it. */
  async adminFinalsScore(p: { bracket: string; teamId: string; score: number; playoff: boolean }, photoDataUrl: string) {
    const up = await call<UploadResponse>('uploads', { purpose: 'finals', teamId: p.teamId });
    const photo = await dataUrlToBlob(photoDataUrl);
    await upload(up.photo, photo);
    await upload(up.thumb!, await resizeImage(photo, 320, 0.75));
    return call<{ version: number }>('admin/finals/score', { ...p, photoKey: up.photo.key, thumbKey: up.thumb!.key });
  },

  async joinWaitlist(body: { name: string; pronouns: string; phone: string; texts: boolean; pin: string; traits: unknown; wants: string }) {
    const r = await call<{ ok: true; waiting: number; soloId: string; token: string }>('waitlist', body);
    tokens.clear();
    tokens.setSolo(r.token);
    return r;
  },
  async soloLogIn(phone: string, pin: string) {
    const r = await call<{ soloId: string; token: string }>('solo/login', { phone, pin });
    tokens.clear();
    tokens.setSolo(r.token);
    void import('./push').then((p) => p.resendPush());
    return r;
  },
  swipe: (toId: string, like: boolean) => call<object>('solo/swipe', { toId, like }),
  askToPair: (toId: string) => call<{ teamId?: string; teamName?: string }>('solo/ask', { toId }),
  cancelAsk: () => call<object>('solo/cancel-ask', {}),
  answerPair: (fromId: string, accept: boolean) => call<{ teamId?: string; teamName?: string }>('solo/answer', { fromId, accept }),
  /** A team paired from the waitlist sets itself up: name, photo (uploaded first, if any) and PIN. */
  /** An approved team's new photo: up to pending/, then the server keeps it (POST /api/me/photo). */
  async changeTeamPhoto(photoDataUrl: string) {
    const up = await call<UploadResponse>('uploads', { purpose: 'team' });
    await upload(up.photo, await dataUrlToBlob(photoDataUrl));
    return call<{ ok: true; photo: string }>('me/photo', { photoKey: up.photo.key });
  },
  async finishSetup(teamName: string, pin: string, photoDataUrl?: string) {
    let photoKey: string | undefined;
    if (photoDataUrl) {
      const up = await call<UploadResponse>('uploads', { purpose: 'team' });
      await upload(up.photo, await dataUrlToBlob(photoDataUrl));
      photoKey = up.photo.key;
    }
    return call<{ ok: true; teamName: string }>('me/setup', { teamName, pin, photoKey });
  },
  leaveWaitlist: () => call<{ ok: true }>('solo/leave', {}),
  // Past seasons (api/src/seasons.ts).
  seasons: () => call<{ seasons: SeasonSummary[]; trash?: SeasonSummary[] }>('seasons'),
  pastSeason: (id: string) => call<{ season: SeasonSummary; league: SampleState }>(`seasons/${id}`),
  archiveSeason: (title?: string) => call<SeasonSummary>('admin/seasons/archive', title ? { title } : {}),
  deleteSeason: (id: string) => call<{ ok: true; restoreUntil: string }>(`admin/seasons/${id}/delete`, {}),
  restoreSeason: (id: string) => call<{ ok: true }>(`admin/seasons/${id}/restore`, {}),
  async seasonPhoto(id: string, photoDataUrl: string) {
    const up = await call<UploadResponse>('uploads', { purpose: 'champion', seasonId: id });
    const photo = await dataUrlToBlob(photoDataUrl);
    await upload(up.photo, photo);
    await upload(up.thumb!, await resizeImage(photo, 480, 0.8));
    return call<{ ok: true }>(`admin/seasons/${id}/photo`, { photoKey: up.photo.key, thumbKey: up.thumb!.key });
  },
  /** The sub list: offer to sub, and answer a team that asked. */
  setSubList: (on: boolean) => call<{ ok?: true }>('solo/sub-list', { on }),
  answerSubAsk: (askId: string, yes: boolean) => call<{ ok?: true }>('solo/sub-answer', { askId, yes }),
  removeSolo: (id: string) => call<{ ok: true }>('admin/waitlist/remove', { id }),
  pairWaitlist: (ids: [string, string]) => call<{ teamId: string; teamName: string; pin: string }>('admin/waitlist/pair', { ids }),

  pushKey: () => call<{ publicKey: string }>('push/key'),
  pushSubscribe: (sub: PushSubscriptionJSON) => call<{ ok: true }>('push/subscribe', sub),
  pushUnsubscribe: (endpoint: string) => call<{ ok: true }>('push/unsubscribe', { endpoint }),

  changePin: (currentPin: string, newPin: string) => call<{ ok: true }>('me/pin', { currentPin, newPin }),
  /** A team renames itself (Nov 5). */
  renameMyTeam: (teamName: string) => call<{ ok: true; teamName: string }>('me/name', { teamName }),
  setTexts: (player: 0 | 1, optIn: boolean) => call<{ texts: [boolean, boolean] }>('me/texts', { player, optIn }),
  // Confirming a phone with a texted code, before the league texts it (phoneCheck.ts).
  teamTexts: () => call<{ texts: [boolean, boolean]; confirmed: [boolean, boolean] }>('me/texts'),
  teamConfirmStart: (player: 0 | 1) => call<{ sent: true }>('me/texts/confirm-start', { player }),
  teamConfirm: (player: 0 | 1, code: string) => call<{ texts: [boolean, boolean]; confirmed: [boolean, boolean] }>('me/texts/confirm', { player, code }),
  soloTexts: () => call<{ texts: boolean; confirmed: boolean }>('solo/texts'),
  soloConfirmStart: () => call<{ sent: true }>('solo/texts/confirm-start', {}),
  soloConfirm: (code: string) => call<{ texts: boolean; confirmed: boolean }>('solo/texts/confirm', { code }),
  approve: (teamId: string) => call<{ ok: true }>(`admin/teams/${teamId}/approve`, {}),
  remove: (teamId: string, reason: string) => call<{ ok: true }>(`admin/teams/${teamId}/remove`, { reason }),
  resetPin: (teamId: string) => call<{ pin: string }>(`admin/teams/${teamId}/reset-pin`, {}),
  /** Player accounts, for admins (api/src/playerAdmin.ts). */
  adminPlayers: () => call<{ players: AdminPlayerRow[] }>('admin/players'),
  resetPlayerPassword: (playerId: string) => call<{ password: string }>(`admin/players/${playerId}/reset-password`, {}),
  removePlayer: (playerId: string, reason: string) => call<{ ok: true }>(`admin/players/${playerId}/remove`, { reason }),
  linkSeat: (teamId: string, seat: 0 | 1, playerId: string) => call<{ ok: true }>(`admin/teams/${teamId}/link-seat`, { seat, playerId }),
  renameTeam: (teamId: string, teamName: string, reason: string) => call<{ ok: true; teamName: string }>(`admin/teams/${teamId}/rename`, { teamName, reason }),
  setupLeague: (body: { firstNight: string; opensAt: string; closesAt: string; machines: string[]; teamCap: number }) => call<{ ok: true }>('admin/league/setup', body),
  startOver: (confirm: string, password: string) => call<{ deleted: number }>('admin/league/start-over', { confirm, password })
};

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  return (await fetch(dataUrl)).blob();
}

async function upload(target: PresignedUpload, file: Blob) {
  const form = new FormData();
  for (const [k, v] of Object.entries(target.fields)) form.append(k, v);
  form.append('file', file);
  const res = await fetch(target.url, { method: 'POST', body: form });
  if (!res.ok) throw new LiveError("Couldn't upload the photo. Check your signal and try again.", res.status);
}
