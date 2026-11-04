// A player with an account starts a team (Matt, Nov 4: "player first, then team"):
//
//   POST /api/players/team             {teamName, photoKey, pin, texts?, partner}
//        partner {invite: phone}       a partner with an account: they get an invite and say yes
//                                      in the app; then the team is made and waits for an admin
//        partner {teamOnly: {name, pronouns?, phone}}   a partner without an account: the team is
//                                      made now. Only the team is tracked for them, not their career
//   GET  /api/players/invites          invites sent to me, and the one I sent
//   POST /api/players/invites/answer   {inviteId, accept}
//   POST /api/players/invites/cancel   {inviteId}: take back the one I sent
//
// An invite is kept for 7 days in the PLAYERS partition (INVITE#<id>), with the PIN already hashed
// and the team photo's key. Nothing about it is in the league record until the partner says yes.

import { randomUUID } from 'node:crypto';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { DeleteCommand, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { pinProblem } from '../../shared/pin.js';
import { PLAYER_NAME_MAX, PRONOUNS_MAX, type AuthResponse } from '../../shared/types.js';
import { hashPin } from './auth.js';
import { ddb, queryAll, table } from './db.js';
import { cleanPlayers, makeTeam } from './handlers.js';
import { loadLeagueState } from './leagueStore.js';
import { limitAddress } from './limits.js';
import { findPlayerByPhone, getPlayer, playerPhone, PLAYERS_PK, publicProfile, requirePlayer, type PlayerItem } from './players.js';
import { notify, sharePhones } from './push.js';
import { HttpError, nowIso, parseBody, text } from './util.js';

const INVITE_DAYS = 7;
const inviteKey = (id: string) => ({ PK: PLAYERS_PK, SK: `INVITE#${id}` });

interface InviteItem {
  PK: string; SK: string; type: 'invite';
  inviteId: string;
  fromPlayerId: string; fromName: string;
  toPlayerId: string; toName: string;
  teamName: string; photoKey: string; pinHash: string;
  /** The inviter's own "text me" choice; the partner picks theirs in Settings later. */
  fromTexts: boolean;
  createdAt: string; exp: number;
}

export interface InviteView { inviteId: string; teamName: string; from: string; to: string; createdAt: string }
const viewOf = (i: InviteItem): InviteView => ({ inviteId: i.inviteId, teamName: i.teamName, from: i.fromName, to: i.toName, createdAt: i.createdAt });

async function invitesOf(playerId: string): Promise<{ received: InviteItem[]; sent: InviteItem[] }> {
  const all = (await queryAll<InviteItem>({ KeyConditionExpression: 'PK = :pk AND begins_with(SK, :p)', ExpressionAttributeValues: { ':pk': PLAYERS_PK, ':p': 'INVITE#' } }))
    .filter((i) => i.type === 'invite' && i.exp > Date.now());
  return { received: all.filter((i) => i.toPlayerId === playerId), sent: all.filter((i) => i.fromPlayerId === playerId) };
}

/** Whether a player is already on a team in the league (waiting for approval counts). */
async function onATeam(playerId: string) {
  const league = (await loadLeagueState())?.league;
  return !!league?.teams.some((t) => t.status !== 'withdrawn' && t.playerIds?.includes(playerId));
}

export async function myInvites(event: APIGatewayProxyEventV2): Promise<{ received: InviteView[]; sent: InviteView[] }> {
  const me = await requirePlayer(event);
  const { received, sent } = await invitesOf(me.playerId);
  return { received: received.map(viewOf), sent: sent.map(viewOf) };
}

export async function startTeam(event: APIGatewayProxyEventV2): Promise<AuthResponse | { invited: InviteView }> {
  await limitAddress(event, 'signUp');
  const me = await requirePlayer(event);
  const body = parseBody<{ teamName?: unknown; photoKey?: unknown; pin?: unknown; texts?: unknown; partner?: { invite?: unknown; teamOnly?: { name?: unknown; pronouns?: unknown; phone?: unknown } } }>(event);
  if (await onATeam(me.playerId)) throw new HttpError(409, "You're already on a team this season.");
  if ((await invitesOf(me.playerId)).sent.length) throw new HttpError(409, 'You already invited a partner. Take that invite back first.');
  const pin = text(body.pin);
  const badPin = pinProblem(pin);
  if (badPin) throw new HttpError(400, badPin);
  const teamName = text(body.teamName);
  const photoKey = text(body.photoKey);
  const texts = Array.isArray(body.texts) ? body.texts[0] === true : body.texts === true;
  const myPhone = playerPhone(me);
  const mine = { name: me.name, ...(me.pronouns ? { pronouns: me.pronouns } : {}) };

  // A partner without an account: the team is made now.
  const only = body.partner?.teamOnly;
  if (only && typeof only === 'object') {
    const [, partner] = cleanPlayers([mine, { name: text(only.name), pronouns: text(only.pronouns) }]);
    return makeTeam({ teamName, players: [mine, partner], phone1: myPhone, phone2: text(only.phone), pinHash: hashPin(pin), photoKey, texts: [texts, false], playerIds: [me.playerId, null], profiles: [publicProfile(me)] });
  }

  // A partner with an account: they get an invite.
  const phone = text(body.partner?.invite).replace(/\D/g, '').replace(/^1(\d{10})$/, '$1');
  if (phone.length !== 10) throw new HttpError(400, "Enter your partner's 10-digit phone number, or add them as team only.");
  const partner = await findPlayerByPhone(phone);
  if (!partner) throw new HttpError(404, "There's no account with that number. Ask your partner to make one, or add them as team only.");
  if (partner.playerId === me.playerId) throw new HttpError(400, "That's your own number.");
  if (await onATeam(partner.playerId)) throw new HttpError(409, `${partner.name} is already on a team this season.`);
  // The name and photo are checked now, so the partner's yes doesn't fail on them later.
  await makeTeam({ teamName, players: [mine, { name: partner.name }], phone1: myPhone, phone2: playerPhone(partner), pinHash: '', photoKey, texts: [texts, false] }, { nameOnly: true });
  const inviteId = randomUUID();
  const item: InviteItem = {
    ...inviteKey(inviteId), type: 'invite', inviteId, fromPlayerId: me.playerId, fromName: me.name, toPlayerId: partner.playerId, toName: partner.name,
    teamName: teamName.trim().replace(/\s+/g, ' '), photoKey, pinHash: hashPin(pin), fromTexts: texts, createdAt: nowIso(), exp: Date.now() + INVITE_DAYS * 86_400_000
  };
  await ddb.send(new PutCommand({ TableName: table(), Item: item }));
  await notify([`player:${partner.playerId}`], 'Team invite', `${me.name} invited you to be partners on ${item.teamName}. Open the app to say yes.`, '/account');
  return { invited: viewOf(item) };
}

export async function answerInvite(event: APIGatewayProxyEventV2): Promise<AuthResponse | { ok: true }> {
  const me = await requirePlayer(event);
  const body = parseBody<{ inviteId?: unknown; accept?: unknown }>(event);
  const invite = (await ddb.send(new GetCommand({ TableName: table(), Key: inviteKey(text(body.inviteId)) }))).Item as InviteItem | undefined;
  if (!invite || invite.toPlayerId !== me.playerId || invite.exp < Date.now()) throw new HttpError(404, 'That invite has run out or was taken back.');
  await ddb.send(new DeleteCommand({ TableName: table(), Key: inviteKey(invite.inviteId) }));
  if (body.accept !== true) return { ok: true };
  const from = await getPlayer(invite.fromPlayerId);
  if (!from) throw new HttpError(404, 'The player who invited you no longer has an account.');
  if (await onATeam(me.playerId) || await onATeam(from.playerId)) throw new HttpError(409, 'One of you is already on a team this season.');
  const p = (x: PlayerItem) => ({ name: x.name.slice(0, PLAYER_NAME_MAX), ...(x.pronouns ? { pronouns: x.pronouns.slice(0, PRONOUNS_MAX) } : {}) });
  const made = await makeTeam({
    teamName: invite.teamName, players: [p(from), p(me)], phone1: playerPhone(from), phone2: playerPhone(me), pinHash: invite.pinHash,
    photoKey: invite.photoKey, texts: [invite.fromTexts, false], playerIds: [from.playerId, me.playerId], profiles: [publicProfile(from), publicProfile(me)]
  });
  // Both partners' phones hear the team's news from now on (once the team is approved).
  await sharePhones([`player:${from.playerId}`, `player:${me.playerId}`], `team:${made.team.teamId}`);
  await notify([`player:${from.playerId}`], `${me.name} said yes!`, `You're partners on ${made.team.teamName}. The league admin approves new teams.`, '/account');
  return made;
}

export async function cancelInvite(event: APIGatewayProxyEventV2): Promise<{ ok: true }> {
  const me = await requirePlayer(event);
  const invite = (await ddb.send(new GetCommand({ TableName: table(), Key: inviteKey(text(parseBody<{ inviteId?: unknown }>(event).inviteId)) }))).Item as InviteItem | undefined;
  if (invite && invite.fromPlayerId === me.playerId) await ddb.send(new DeleteCommand({ TableName: table(), Key: inviteKey(invite.inviteId) }));
  return { ok: true };
}
