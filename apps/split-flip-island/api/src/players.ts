// Player accounts (Matt, Nov 4): each person can have their own account, which follows them from
// team to team and season to season. Log in with phone number and password; a forgotten password
// is reset by a texted code. An account is optional: a player can play "team only", and then only
// the team is tracked.
//
//   POST /api/players                    {name, pronouns?, phone, password}: make an account
//   POST /api/players/login              {phone, password}: also logs in as the player's team, if any
//   POST /api/players/reset/start        {phone}: texts a code if there's an account (always answers ok;
//                                        {textsOff} while the league can't text yet)
//   POST /api/players/reset              {phone, code, password}: new password, every old session ends
//   GET  /api/players/me                 the account (and its team invites, see playerTeams.ts)
//   POST /api/players/me                 {private?, pronouns?}
//   POST /api/players/me/password        {current, password}
//   POST /api/players/me/delete          {password}: the account and its phone are deleted for good
//   GET  /api/players/{id}               a career, across every season (league members, or the player)
//
// Stored in the PLAYERS partition, outside any one league:
//   PLAYER#<id>          name, pronouns, private, the phone (sealed with the server's key, for
//                        texts and the team's phone), a scrambled phone key, the password hash
//   PLAYERPHONE#<key>    the phone's scrambled key -> player id: one account per phone
// The phone is never sent back, never logged, and stays only while the account exists (Matt,
// Nov 4); team-only phones still go 30 days after the finals.

import { randomUUID } from 'node:crypto';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { DeleteCommand, GetCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { nameProblem } from '../../shared/moderation.js';
import { passwordProblem } from '../../shared/password.js';
import { resetCodeText } from '../../shared/sms.js';
import { playerCareer, teamOfPlayer, type Career } from '../../shared/league/players.js';
import type { SPlayer } from '../../shared/league/types.js';
import { PLAYER_NAME_MAX, PRONOUNS_MAX, type Team } from '../../shared/types.js';
import { requireAdmin } from './admin.js';
import { clearLoginStrikes, hashPassword, issuePlayerToken, issueToken, phoneLookup, readAdminToken, readPlayerToken, readToken, takeLoginStrike, verifyPassword } from './auth.js';
import { ddb, leagueId, table } from './db.js';
import { toTeam } from './handlers.js';
import { applyAction, loadLeagueState, type League } from './leagueStore.js';
import { limitAddress } from './limits.js';
import { checkCode, sendCode, type PhoneCode } from './phoneCheck.js';
import { pastLeagues } from './seasons.js';
import { textingOn } from './textsender.js';
import { seal, unseal } from './totp.js';
import { HttpError, nowIso, parseBody, text } from './util.js';

export const PLAYERS_PK = 'PLAYERS';
export const playerKey = (playerId: string) => ({ PK: PLAYERS_PK, SK: `PLAYER#${playerId}` });
const phoneKey = (phone: string) => ({ PK: PLAYERS_PK, SK: `PLAYERPHONE#${phoneLookup(phone)}` });

export interface PlayerItem {
  PK: string; SK: string; type: 'player';
  playerId: string;
  name: string;
  pronouns?: string;
  private?: boolean;
  /** The phone, sealed (AES-GCM with the server's key). */
  phoneSealed: string;
  passwordHash: string;
  /** Goes up when the password changes; older log-ins stop working. */
  version: number;
  createdAt: string;
  failures?: number;
  lastFailureAt?: number;
  resetCode?: PhoneCode;
  resetVerified?: boolean;
  /** An admin set a temporary password: the player picks their own at the next log-in. */
  mustChange?: boolean;
}

export interface PlayerView { playerId: string; name: string; pronouns?: string; private: boolean; mustChange?: boolean }
export interface PlayerAuthResponse { playerToken: string; player: PlayerView; team?: { token: string; team: Team } }

const tenDigits = (raw: unknown) => {
  const d = text(raw).replace(/\D/g, '');
  return d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
};
const viewOf = (p: PlayerItem): PlayerView => ({ playerId: p.playerId, name: p.name, ...(p.pronouns ? { pronouns: p.pronouns } : {}), private: p.private === true, ...(p.mustChange ? { mustChange: true } : {}) });
export const publicProfile = (p: PlayerItem): SPlayer => ({ playerId: p.playerId, name: p.name, ...(p.pronouns ? { pronouns: p.pronouns } : {}), ...(p.private ? { private: true } : {}) });

export const getPlayer = async (playerId: string) => (await ddb.send(new GetCommand({ TableName: table(), Key: playerKey(playerId) }))).Item as PlayerItem | undefined;
const playerByPhone = async (phone: string) => {
  const ref = (await ddb.send(new GetCommand({ TableName: table(), Key: phoneKey(phone) }))).Item as { playerId?: string } | undefined;
  return ref?.playerId ? getPlayer(ref.playerId) : undefined;
};
/** A player's phone, unsealed: for the team's texts. Never sent to a page. */
export const playerPhone = (p: PlayerItem) => unseal(p.phoneSealed);
export const findPlayerByPhone = playerByPhone;

/** The logged-in player, checked against the account (deleted, or the password changed since: 401). */
export async function requirePlayer(event: APIGatewayProxyEventV2): Promise<PlayerItem> {
  const token = readPlayerToken(event);
  const denied = new HttpError(401, 'Log in with your phone number and password.');
  if (!token) throw denied;
  const p = await getPlayer(token.playerId);
  if (!p || p.version !== token.version) throw denied;
  return p;
}

/** The player's team in the league now (a sign-up waiting for approval counts), with a team log-in. */
function teamLogIn(league: League | undefined, playerId: string) {
  if (!league) return undefined;
  const pending = league.teams.find((t) => t.status === 'pending' && t.playerIds?.includes(playerId));
  const team = teamOfPlayer(league, playerId)?.team ?? pending;
  if (!team || team.status === 'withdrawn') return undefined;
  return { token: issueToken(team.teamId, leagueId()), team: toTeam(team) };
}

// ---------- Making an account ----------

export async function createPlayer(event: APIGatewayProxyEventV2): Promise<PlayerAuthResponse> {
  await limitAddress(event, 'signUp');
  const body = parseBody<{ name?: unknown; pronouns?: unknown; phone?: unknown; password?: unknown }>(event);
  const name = text(body.name).trim().replace(/\s+/g, ' ');
  const pronouns = text(body.pronouns).trim().slice(0, PRONOUNS_MAX);
  const phone = tenDigits(body.phone);
  const password = text(body.password);
  if (name.length < 1 || name.length > PLAYER_NAME_MAX) throw new HttpError(400, `Your name: 1 to ${PLAYER_NAME_MAX} characters.`);
  const unkind = nameProblem(name, 'person');
  if (unkind) throw new HttpError(400, unkind);
  if (phone.length !== 10) throw new HttpError(400, 'Enter a 10-digit phone number.');
  const weak = passwordProblem(password, phone);
  if (weak) throw new HttpError(400, weak);

  const playerId = `pl-${randomUUID()}`;
  const item: PlayerItem = { ...playerKey(playerId), type: 'player', playerId, name, ...(pronouns ? { pronouns } : {}), phoneSealed: seal(phone), passwordHash: hashPassword(password), version: 1, createdAt: nowIso() };
  try {
    await ddb.send(new TransactWriteCommand({ TransactItems: [
      // One account per phone.
      { Put: { TableName: table(), Item: { ...phoneKey(phone), type: 'playerPhone', playerId }, ConditionExpression: 'attribute_not_exists(PK)' } },
      { Put: { TableName: table(), Item: item, ConditionExpression: 'attribute_not_exists(PK)' } }
    ] }));
  } catch (err) {
    if ((err as Error).name === 'TransactionCanceledException') throw new HttpError(409, 'There is already an account with that phone number. Log in, or reset the password.');
    throw err;
  }
  return { playerToken: issuePlayerToken(playerId, item.version), player: viewOf(item) };
}

// ---------- Logging in ----------

export async function loginPlayer(event: APIGatewayProxyEventV2): Promise<PlayerAuthResponse> {
  await limitAddress(event, 'login');
  const body = parseBody<{ phone?: unknown; password?: unknown }>(event);
  const phone = tenDigits(body.phone);
  const password = text(body.password);
  const wrong = new HttpError(401, "That phone number and password don't match.");
  const p = phone.length === 10 ? await playerByPhone(phone) : undefined;
  if (!p) throw wrong;
  // Every attempt is counted before the password is checked; a right one clears the count.
  if (!(await takeLoginStrike(playerKey(p.playerId)))) throw new HttpError(429, 'Too many wrong passwords. Wait 15 minutes, or reset your password.');
  if (!verifyPassword(password, p.passwordHash)) throw wrong;
  await clearLoginStrikes(playerKey(p.playerId));
  const team = teamLogIn((await loadLeagueState())?.league, p.playerId);
  return { playerToken: issuePlayerToken(p.playerId, p.version), player: viewOf(p), ...(team ? { team } : {}) };
}

// ---------- A forgotten password ----------

export async function resetStart(event: APIGatewayProxyEventV2): Promise<{ ok: true; textsOff?: true }> {
  const phone = tenDigits(parseBody<{ phone?: unknown }>(event).phone);
  if (phone.length !== 10) throw new HttpError(400, 'Enter a 10-digit phone number.');
  // Before the league's number is approved nothing can be texted. Every number gets the same
  // answer, so it still doesn't show which numbers have accounts; an admin can reset it instead.
  if (!textingOn()) return { ok: true, textsOff: true };
  await limitAddress(event, 'phoneCodes');
  const p = await playerByPhone(phone);
  // The same answer either way, so nobody can find out which numbers have accounts.
  if (p) await sendCode(event, playerKey(p.playerId), 'resetCode', phone, resetCodeText);
  return { ok: true };
}

export async function resetFinish(event: APIGatewayProxyEventV2): Promise<PlayerAuthResponse> {
  await limitAddress(event, 'login');
  const body = parseBody<{ phone?: unknown; code?: unknown; password?: unknown }>(event);
  const phone = tenDigits(body.phone);
  const password = text(body.password);
  const p = phone.length === 10 ? await playerByPhone(phone) : undefined;
  if (!p) throw new HttpError(409, 'That code has run out. Send a new one.');
  const weak = passwordProblem(password, phone);
  if (weak) throw new HttpError(400, weak);
  await checkCode(playerKey(p.playerId), 'resetCode', 'resetVerified', p.resetCode, text(body.code));
  const version = p.version + 1;
  await ddb.send(new UpdateCommand({
    TableName: table(), Key: playerKey(p.playerId),
    UpdateExpression: 'SET passwordHash = :h, version = :v REMOVE resetVerified, failures, lastFailureAt, mustChange',
    ExpressionAttributeValues: { ':h': hashPassword(password), ':v': version }
  }));
  const team = teamLogIn((await loadLeagueState())?.league, p.playerId);
  return { playerToken: issuePlayerToken(p.playerId, version), player: viewOf({ ...p, version }), ...(team ? { team } : {}) };
}

// ---------- The account ----------

export async function getMe(event: APIGatewayProxyEventV2): Promise<{ player: PlayerView }> {
  return { player: viewOf(await requirePlayer(event)) };
}

export async function updateMe(event: APIGatewayProxyEventV2): Promise<{ player: PlayerView }> {
  const p = await requirePlayer(event);
  const body = parseBody<{ private?: unknown; pronouns?: unknown }>(event);
  const next: PlayerItem = {
    ...p,
    ...(typeof body.private === 'boolean' ? { private: body.private } : {}),
    ...(typeof body.pronouns === 'string' ? { pronouns: body.pronouns.trim().slice(0, PRONOUNS_MAX) } : {})
  };
  await ddb.send(new UpdateCommand({
    TableName: table(), Key: playerKey(p.playerId),
    UpdateExpression: 'SET #private = :p, pronouns = :n', ExpressionAttributeNames: { '#private': 'private' },
    ExpressionAttributeValues: { ':p': next.private === true, ':n': next.pronouns ?? '' }
  }));
  // The league's copy of the public profile follows (if the player is on a team in it).
  const state = await loadLeagueState();
  if (state?.league.players?.some((x) => x.playerId === p.playerId)) await applyAction({ kind: 'league' }, { type: 'playerProfile', payload: publicProfile(next) }).catch(() => undefined);
  return { player: viewOf(next) };
}

export async function changePassword(event: APIGatewayProxyEventV2): Promise<PlayerAuthResponse> {
  const p = await requirePlayer(event);
  const body = parseBody<{ current?: unknown; password?: unknown }>(event);
  if (!(await takeLoginStrike(playerKey(p.playerId)))) throw new HttpError(429, 'Too many wrong passwords. Wait 15 minutes.');
  if (!verifyPassword(text(body.current), p.passwordHash)) throw new HttpError(401, "Your current password isn't right.");
  const password = text(body.password);
  const weak = passwordProblem(password, playerPhone(p));
  if (weak) throw new HttpError(400, weak);
  const version = p.version + 1;
  await ddb.send(new UpdateCommand({ TableName: table(), Key: playerKey(p.playerId), UpdateExpression: 'SET passwordHash = :h, version = :v REMOVE failures, lastFailureAt, mustChange', ExpressionAttributeValues: { ':h': hashPassword(password), ':v': version } }));
  return { playerToken: issuePlayerToken(p.playerId, version), player: viewOf({ ...p, mustChange: false }) };
}

export async function deleteMe(event: APIGatewayProxyEventV2): Promise<{ ok: true }> {
  const p = await requirePlayer(event);
  if (!(await takeLoginStrike(playerKey(p.playerId)))) throw new HttpError(429, 'Too many wrong passwords. Wait 15 minutes.');
  if (!verifyPassword(text(parseBody<{ password?: unknown }>(event).password), p.passwordHash)) throw new HttpError(401, "That password isn't right.");
  const phone = playerPhone(p);
  await ddb.send(new DeleteCommand({ TableName: table(), Key: playerKey(p.playerId) }));
  if (phone) await ddb.send(new DeleteCommand({ TableName: table(), Key: phoneKey(phone) }));
  // In this league the player's seat becomes "team only"; the team and its scores stay.
  const state = await loadLeagueState();
  if (state?.league.players?.some((x) => x.playerId === p.playerId) || state?.league.teams.some((t) => t.playerIds?.includes(p.playerId))) {
    await applyAction({ kind: 'league' }, { type: 'forgetPlayer', payload: p.playerId }).catch(() => undefined);
  }
  return { ok: true };
}

// ---------- A career ----------

export async function getCareer(event: APIGatewayProxyEventV2, playerId: string): Promise<Career> {
  const state = await loadLeagueState();
  const league = state?.league;
  const self = readPlayerToken(event)?.playerId === playerId ? await requirePlayer(event).then(() => true, () => false) : false;
  const admin = readAdminToken(event) ? await requireAdmin(event).then(() => true, () => false) : false;
  const teamId = readToken(event)?.teamId;
  const member = admin || self || !!league?.teams.some((t) => t.teamId === teamId && t.status === 'approved');
  if (!member) throw new HttpError(403, 'Player pages are for the league\'s players. Log in first.');
  const p = await getPlayer(playerId);
  if (!p) throw new HttpError(404, 'That player was not found.');
  if (p.private && !self && !admin) throw new HttpError(403, `${p.name} keeps their career private.`);
  const sources = [
    ...(league ? [{ seasonId: 'now', title: 'This season', current: true, league }] : []),
    ...(await pastLeagues()).map((x) => ({ seasonId: x.season.seasonId, title: x.season.title, current: false, league: x.league }))
  ];
  // The profile is the account's, wherever the seasons have an older copy.
  for (const src of sources) src.league = { ...src.league, players: [...(src.league.players ?? []).filter((x) => x.playerId !== playerId), publicProfile(p)] };
  const career = playerCareer(sources, playerId);
  return career ?? { player: publicProfile(p), seasons: [], subs: [], totals: { seasons: 0, games: 0, titles: 0 }, machines: [], careerBadges: [], progress: [] };
}
