// Past seasons (Matt, Nov 2): every season is kept, as a read-only record anyone can look at,
// until the owner deletes it. A deleted season sits in a trash for 30 days, where it can be
// restored; after that it's gone. A season is saved by an admin (Save this season) and always
// right before Start over.
//
//   GET  /api/seasons                         the list (admins also get the trash)
//   GET  /api/seasons/{id}                    one season: the league as it stood, photos and all
//   POST /api/admin/seasons/archive           save (or update) the current season {title?}
//   POST /api/admin/seasons/{id}/photo        the champions' photo {photoKey, thumbKey}
//   POST /api/admin/seasons/{id}/delete       owner, with a fresh authenticator code: to the trash
//   POST /api/admin/seasons/{id}/restore      owner: back from the trash
//
// What's kept: teams (names, players, pronouns, photos), every score with its photo, challenges,
// finals with their photos, forfeits, no-shows, subs, the scoring option and the league log.
// Never phone numbers, PINs, text settings, solo players' answers or anything else private.

import { gunzipSync, gzipSync } from 'node:zlib';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { DeleteCommand, GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import { confirmWithCode, requireAdmin } from './admin.js';
import { readAdminToken } from './auth.js';
import { ddb, leagueId, queryAll, s3, table } from './db.js';
import { loadLeagueState, type League } from './leagueStore.js';
import { mapPhotos } from './leagueApi.js';
import { env, HttpError, nowIso, parseBody, photoUrl, text } from './util.js';

/** How long a deleted season waits in the trash. */
export const TRASH_DAYS = 30;

export interface SeasonSummary {
  seasonId: string;
  title: string;
  startDate: string;
  endDate: string;
  teams: number;
  champion?: { teamId: string; teamName: string };
  secondChance?: { teamId: string; teamName: string };
  championPhoto?: string;
  championThumb?: string;
  archivedAt: string;
  /** Admins only: in the trash since then. */
  deletedAt?: string;
}

interface SeasonItem extends SeasonSummary { PK: string; SK: string; type: 'season'; archivedBy: string; data: Uint8Array }

const pk = () => `SEASONS#${leagueId()}`;
const seasonKey = (id: string) => ({ PK: pk(), SK: `SEASON#${id}` });
const SEASON_ID = /^\d{4}-\d{2}-\d{2}$/;

/** A season is known by the date of its first league night. */
const seasonIdOf = (l: League) => l.weeks[0]?.date ?? '';

function defaultTitle(l: League) {
  const d = new Date(`${seasonIdOf(l)}T12:00:00Z`);
  return `${d.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' })} ${d.getUTCFullYear()} season`;
}

/** The league as it goes into the record: everything public, nothing private or in-the-moment. */
export function forTheRecord(l: League): League {
  return {
    ...l,
    role: 'visitor', myTeamId: '', mySoloId: undefined, myPlayerId: undefined, adminOnTeam: false, adminName: '', adminIsOwner: false, outsider: undefined,
    teams: l.teams.filter((t) => t.status !== 'pending').map((t) => ({ ...t, phone1: '', phone2: '', texts: undefined, needsSetup: undefined, signedOutAt: undefined, expiresAt: undefined })),
    scores: l.scores.map(({ reportedBy: _r, ...x }) => (x.photoHidden ? { ...x, photo: undefined, thumb: undefined, photoSource: 'none' as const } : x)),
    waitlist: [], subAsks: [], pendingSubs: {}, checkInRequests: {}, checkIns: {}, lines: [], lineEvents: [], feed: [], message: null, paused: false
  };
}

const summaryOf = (item: SeasonItem, admin: boolean): SeasonSummary => ({
  seasonId: item.seasonId, title: item.title, startDate: item.startDate, endDate: item.endDate, teams: item.teams,
  ...(item.champion ? { champion: item.champion } : {}), ...(item.secondChance ? { secondChance: item.secondChance } : {}),
  ...(item.championPhoto ? { championPhoto: photoUrl(item.championPhoto) ?? undefined, championThumb: photoUrl(item.championThumb) ?? undefined } : {}),
  archivedAt: item.archivedAt, ...(admin && item.deletedAt ? { deletedAt: item.deletedAt } : {})
});

const getSeason = async (id: string) => (await ddb.send(new GetCommand({ TableName: table(), Key: seasonKey(id) }))).Item as SeasonItem | undefined;
const isAdmin = async (event: APIGatewayProxyEventV2) => (readAdminToken(event) ? (await requireAdmin(event), true) : false);

/** Saves the league as a past season (again, if it's already there: the champions' photo stays). */
export async function archiveLeague(l: League, by: string, title?: string): Promise<SeasonSummary> {
  const seasonId = seasonIdOf(l);
  if (!SEASON_ID.test(seasonId)) throw new HttpError(409, 'This league has no season dates to save.');
  const record = forTheRecord(l);
  const team = (id?: string) => (id ? record.teams.find((t) => t.teamId === id) : undefined);
  const champ = team(l.finals.championship.winnerId);
  const second = team(l.finals.secondChance.winnerId);
  const was = await getSeason(seasonId);
  const item: SeasonItem = {
    ...seasonKey(seasonId), type: 'season', seasonId,
    title: text(title).trim().slice(0, 60) || was?.title || defaultTitle(l),
    startDate: seasonId, endDate: l.weeks.at(-1)?.date ?? seasonId,
    teams: record.teams.filter((t) => t.status === 'approved').length,
    ...(champ ? { champion: { teamId: champ.teamId, teamName: champ.teamName } } : {}),
    ...(second ? { secondChance: { teamId: second.teamId, teamName: second.teamName } } : {}),
    ...(was?.championPhoto ? { championPhoto: was.championPhoto, championThumb: was.championThumb } : {}),
    archivedAt: nowIso(), archivedBy: by,
    data: gzipSync(JSON.stringify(record))
  };
  await ddb.send(new PutCommand({ TableName: table(), Item: item }));
  return summaryOf(item, true);
}

// ---------- Public ----------

export async function listSeasons(event: APIGatewayProxyEventV2): Promise<{ seasons: SeasonSummary[]; trash?: SeasonSummary[] }> {
  const admin = await isAdmin(event);
  const all = await queryAll<SeasonItem>({ KeyConditionExpression: 'PK = :pk', ExpressionAttributeValues: { ':pk': pk() } });
  const newestFirst = all.sort((a, b) => b.startDate.localeCompare(a.startDate));
  const seasons = newestFirst.filter((x) => !x.deletedAt).map((x) => summaryOf(x, admin));
  return admin ? { seasons, trash: newestFirst.filter((x) => x.deletedAt).map((x) => summaryOf(x, true)) } : { seasons };
}

export async function getPastSeason(event: APIGatewayProxyEventV2, seasonId: string): Promise<{ season: SeasonSummary; league: League }> {
  const item = SEASON_ID.test(seasonId) ? await getSeason(seasonId) : undefined;
  const admin = item?.deletedAt ? await isAdmin(event) : false;
  if (!item || (item.deletedAt && !admin)) throw new HttpError(404, 'That season was not found.');
  const league = JSON.parse(gunzipSync(Buffer.from(item.data)).toString('utf8')) as League;
  return { season: summaryOf(item, admin), league: mapPhotos(league) };
}

/** Every kept season (not in the trash), as stored: for player careers. */
export async function pastLeagues(): Promise<{ season: SeasonSummary; league: League }[]> {
  const all = await queryAll<SeasonItem>({ KeyConditionExpression: 'PK = :pk', ExpressionAttributeValues: { ':pk': pk() } });
  return all.filter((x) => !x.deletedAt).map((item) => ({ season: summaryOf(item, false), league: mapPhotos(JSON.parse(gunzipSync(Buffer.from(item.data)).toString('utf8')) as League) }));
}

// ---------- Admin ----------

export async function archiveNow(event: APIGatewayProxyEventV2): Promise<SeasonSummary> {
  const admin = await requireAdmin(event);
  const state = await loadLeagueState();
  if (!state) throw new HttpError(404, 'There is no league to save.');
  return archiveLeague(state.league, admin.name, parseBody<{ title?: string }>(event).title);
}

function championPhotoPair(seasonId: string, photo: string, thumb: string) {
  const base = `leagues/${leagueId()}/seasons/${seasonId}/champions-`;
  const m = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jpg$/.exec(photo.slice(base.length));
  return photo.startsWith(base) && !!m && thumb === `${base}${m[1]}-thumb.jpg`;
}

export async function seasonAdmin(event: APIGatewayProxyEventV2, seasonId: string, verb: 'photo' | 'delete' | 'restore') {
  const admin = await requireAdmin(event);
  const item = SEASON_ID.test(seasonId) ? await getSeason(seasonId) : undefined;
  if (!item) throw new HttpError(404, 'That season was not found.');
  if (verb === 'photo') {
    const { photoExists } = await import('./handlers.js');
    const body = parseBody<{ photoKey?: string; thumbKey?: string }>(event);
    const photo = text(body.photoKey), thumb = text(body.thumbKey);
    if (!championPhotoPair(seasonId, photo, thumb) || !(await photoExists(photo))) throw new HttpError(400, 'Add a photo of the champions.');
    if (item.championPhoto) await removePhoto(item.championPhoto, item.championThumb);
    await ddb.send(new UpdateCommand({ TableName: table(), Key: seasonKey(seasonId), UpdateExpression: 'SET championPhoto = :p, championThumb = :t', ExpressionAttributeValues: { ':p': photo, ':t': thumb } }));
    return { ok: true };
  }
  // Deleting and restoring a season is the owner's call, like Start over.
  if (!admin.owner) throw new HttpError(403, 'Only the league owner can delete or restore a season.');
  if (verb === 'delete') {
    await confirmWithCode(event, admin);
    await ddb.send(new UpdateCommand({ TableName: table(), Key: seasonKey(seasonId), UpdateExpression: 'SET deletedAt = :at', ExpressionAttributeValues: { ':at': nowIso() } }));
    console.log('Season moved to the trash', JSON.stringify({ seasonId, by: admin.name }));
    return { ok: true, restoreUntil: new Date(Date.now() + TRASH_DAYS * 86_400_000).toISOString() };
  }
  await ddb.send(new UpdateCommand({ TableName: table(), Key: seasonKey(seasonId), UpdateExpression: 'REMOVE deletedAt' }));
  console.log('Season restored', JSON.stringify({ seasonId, by: admin.name }));
  return { ok: true };
}

async function removePhoto(photo?: string, thumb?: string) {
  for (const key of [photo, thumb]) {
    if (!key?.startsWith('leagues/')) continue;
    try { await s3.send(new DeleteObjectCommand({ Bucket: env('PHOTOS_BUCKET'), Key: key })); } catch (err) { console.error('Could not delete photo', key, err); }
  }
}

/** Seasons in the trash for more than 30 days are deleted for good (the scheduled task runs this). */
export async function emptyTrash(now = Date.now()): Promise<number> {
  const all = await queryAll<SeasonItem>({ KeyConditionExpression: 'PK = :pk', ExpressionAttributeValues: { ':pk': pk() } });
  const old = all.filter((x) => x.deletedAt && Date.parse(x.deletedAt) < now - TRASH_DAYS * 86_400_000);
  for (const x of old) {
    await removePhoto(x.championPhoto, x.championThumb);
    await ddb.send(new DeleteCommand({ TableName: table(), Key: seasonKey(x.seasonId) }));
    console.log('Season deleted for good', JSON.stringify({ seasonId: x.seasonId }));
  }
  return old.length;
}
