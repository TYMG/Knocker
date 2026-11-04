// Admin tools for player accounts (Matt, Nov 4). Never a phone number, never a password kept.
//
//   GET  /api/admin/players                         every account: name, pronouns, private,
//                                                   made when, and their team this season
//   POST /api/admin/players/{id}/reset-password     a temporary password, shown once; the player
//                                                   picks their own at the next log-in (fresh code)
//   POST /api/admin/players/{id}/remove             {reason}: deleted for good, seats become team only
//                                                   (fresh code)
//   POST /api/admin/teams/{teamId}/link-seat        {seat, playerId}: a team-only seat becomes that
//                                                   player's account (fresh code)

import { randomInt } from 'node:crypto';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { DeleteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { confirmWithCode, requireAdmin } from './admin.js';
import { hashPassword, phoneLookup } from './auth.js';
import { ddb, queryAll, table } from './db.js';
import { applyAction, loadLeagueState } from './leagueStore.js';
import { getPlayer, playerKey, playerPhone, PLAYERS_PK, publicProfile, type PlayerItem } from './players.js';
import { HttpError, parseBody, text } from './util.js';

export interface AdminPlayerRow {
  playerId: string; name: string; pronouns?: string; private: boolean; createdAt: string;
  team?: { teamId: string; teamName: string; status: string; seat: 0 | 1 };
  mustChange?: boolean;
}

export async function listPlayers(event: APIGatewayProxyEventV2): Promise<{ players: AdminPlayerRow[] }> {
  await requireAdmin(event);
  const league = (await loadLeagueState())?.league;
  const items = (await queryAll<PlayerItem>({ KeyConditionExpression: 'PK = :pk AND begins_with(SK, :p)', ExpressionAttributeValues: { ':pk': PLAYERS_PK, ':p': 'PLAYER#' } }))
    .filter((p) => p.type === 'player');
  const players = items.map((p): AdminPlayerRow => {
    const team = league?.teams.find((t) => t.status !== 'withdrawn' && t.playerIds?.includes(p.playerId));
    const seat = team?.playerIds?.indexOf(p.playerId) as 0 | 1 | undefined;
    return {
      playerId: p.playerId, name: p.name, ...(p.pronouns ? { pronouns: p.pronouns } : {}), private: p.private === true, createdAt: p.createdAt,
      ...(team && seat !== undefined ? { team: { teamId: team.teamId, teamName: team.teamName, status: team.status, seat } } : {}),
      ...(p.mustChange ? { mustChange: true } : {})
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
  return { players };
}

/** Easy to read out at the bar: no 0/O or 1/l. Three groups of four. */
export function temporaryPassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  const group = () => Array.from({ length: 4 }, () => letters[randomInt(0, letters.length)]).join('');
  return `${group()}-${group()}-${group()}`;
}

export async function resetPlayerPassword(event: APIGatewayProxyEventV2, playerId: string): Promise<{ password: string }> {
  const admin = await requireAdmin(event);
  const p = await getPlayer(playerId);
  if (!p) throw new HttpError(404, 'That player was not found.');
  await confirmWithCode(event, admin);
  const password = temporaryPassword();
  await ddb.send(new UpdateCommand({
    TableName: table(), Key: playerKey(playerId),
    UpdateExpression: 'SET passwordHash = :h, version = :v, mustChange = :t REMOVE failures, lastFailureAt, resetCode',
    ExpressionAttributeValues: { ':h': hashPassword(password), ':v': p.version + 1, ':t': true }
  }));
  await applyAction({ kind: 'admin', name: admin.name }, { type: 'playerPasswordReset', payload: { name: p.name } }).catch(() => undefined);
  return { password };
}

export async function removePlayer(event: APIGatewayProxyEventV2, playerId: string): Promise<{ ok: true }> {
  const admin = await requireAdmin(event);
  const p = await getPlayer(playerId);
  if (!p) throw new HttpError(404, 'That player was not found.');
  const reason = text(parseBody<{ reason?: unknown }>(event).reason).trim().slice(0, 200);
  if (!reason) throw new HttpError(400, 'Say why, for the league log.');
  await confirmWithCode(event, admin);
  const phone = playerPhone(p);
  await ddb.send(new DeleteCommand({ TableName: table(), Key: playerKey(playerId) }));
  if (phone) await ddb.send(new DeleteCommand({ TableName: table(), Key: { PK: PLAYERS_PK, SK: `PLAYERPHONE#${phoneLookup(phone)}` } }));
  await applyAction({ kind: 'admin', name: admin.name }, { type: 'playerRemoved', payload: { playerId, name: p.name, reason } });
  return { ok: true };
}

export async function linkSeat(event: APIGatewayProxyEventV2, teamId: string): Promise<{ ok: true }> {
  const admin = await requireAdmin(event);
  const body = parseBody<{ seat?: unknown; playerId?: unknown }>(event);
  const seat = body.seat === 0 || body.seat === 1 ? body.seat : undefined;
  if (seat === undefined) throw new HttpError(400, 'Say which player: 0 or 1.');
  const league = (await loadLeagueState())?.league;
  const team = league?.teams.find((t) => t.teamId === teamId);
  if (!team) throw new HttpError(404, 'That team was not found.');
  if (team.playerIds?.[seat]) throw new HttpError(409, 'That seat already has a player account.');
  const p = await getPlayer(text(body.playerId));
  if (!p) throw new HttpError(404, 'That player was not found.');
  if (league!.teams.some((t) => t.status !== 'withdrawn' && t.playerIds?.includes(p.playerId))) throw new HttpError(409, `${p.name} is already on a team this season.`);
  await confirmWithCode(event, admin);
  await applyAction({ kind: 'admin', name: admin.name }, { type: 'linkSeat', payload: { teamId, seat, profile: publicProfile(p) } });
  return { ok: true };
}
