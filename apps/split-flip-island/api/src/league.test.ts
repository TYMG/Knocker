// The league engine: one rule book on the server. Run through the real request handler against
// an in-memory database.
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = await vi.hoisted(async () => {
  process.env.TOKEN_SECRET = 'test-token-secret-test-token-secret';
  process.env.ORIGIN_SECRET = 'test-origin-secret';
  process.env.PHOTOS_BUCKET = 'photos';
  process.env.TABLE_NAME = 'test';
  process.env.LEAGUE_ID = 'sfi-s1';
  const { FakeBucket, FakeTable } = await import('./testing/fake-aws.js');
  return { table: new FakeTable(), bucket: new FakeBucket() };
});

vi.mock('./db.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('./db.js')>();
  return {
    ...real,
    ddb: { send: fake.table.send },
    s3: { send: fake.bucket.send },
    queryAll: async (input: { ExpressionAttributeValues: Record<string, string> }) => fake.table.all(input.ExpressionAttributeValues[':pk'])
  };
});

const sms = vi.hoisted(() => ({ texts: [] as { to: string; body: string }[] }));
vi.mock('./textsender.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('./textsender.js')>();
  return { ...real, sendText: async (to: string, body: string) => { sms.texts.push({ to, body }); } };
});

const { handler } = await import('./index.js');
const { hashPassword, issueToken, issueAdminToken } = await import('./auth.js');
const { testTotp, testCode } = await import('./testing/twoStep.js');
const { createLeagueState, applyAction, loadLeagueState } = await import('./leagueStore.js');
const { newLeague } = await import('../../shared/league/new.js');

const L = 'LEAGUE#sfi-s1';

let addressCounter = 0;
async function call(method: string, path: string, opts: { body?: unknown; headers?: Record<string, string> } = {}) {
  const event = {
    rawPath: path, headers: { 'x-origin-verify': 'test-origin-secret', 'x-viewer-ip': `10.0.0.${++addressCounter}`, ...opts.headers }, // each call from its own address unless a test says so isBase64Encoded: false,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    requestContext: { http: { method } }
  } as unknown as APIGatewayProxyEventV2;
  const out = (await handler(event)) as APIGatewayProxyStructuredResultV2;
  return { status: out.statusCode!, body: JSON.parse(out.body as string) as Record<string, any> };
}
const asTeam = (teamId: string) => ({ headers: { 'x-team-token': issueToken(teamId, 'sfi-s1') } });
// Logged in with both steps (the log-in itself is tested in approval.test.ts). Every request
// also carries a fresh authenticator code, as the app sends for a hard change (a getter, so each
// request gets one that hasn't been used).
async function asAdmin(name = 'Matt') {
  const headers: Record<string, string> = { 'x-admin-token': issueAdminToken(name, 'sfi-s1', 1) };
  Object.defineProperty(headers, 'x-admin-code', { enumerable: true, get: () => freshCode(name) });
  return { headers };
}
/** Asks for nothing but the log-in: no code. */
async function asAdminNoCode(name = 'Matt') {
  return { headers: { 'x-admin-token': issueAdminToken(name, 'sfi-s1', 1) } };
}
function freshCode(name = 'Matt') {
  const item = fake.table.get('ADMIN#sfi-s1', `ADMIN#${name.toLowerCase()}`);
  if (item) delete item.totpStep;
  return testCode();
}
const act = (type: string, payload: unknown, who: { headers: Record<string, string> }) => call('POST', '/api/league/action', { ...who, body: { type, payload } });

function team(teamId: string, teamName: string, status: 'approved' | 'pending' = 'approved') {
  return {
    teamId, teamName, players: ['Riley', 'Sam'] as [string, string], pronouns: ['she/her', ''] as [string, string], phone1: '', phone2: '',
    texts: [true, false] as [boolean, boolean], photo: '', status, createdAt: '2026-11-01T00:00:00.000Z', firstWeek: 1
  };
}

// League night: Thursday Nov 5, 2026, 7 PM Eastern (midnight UTC).
async function setUp() {
  const league = newLeague({ firstNight: '2026-11-05', opensAt: '19:00', closesAt: '21:00', machines: [{ machineId: 'godzilla', name: 'Godzilla' }, { machineId: 'venom', name: 'Venom' }] }, '2026-11-01T12:00:00.000Z');
  league.teams = [team('aaaa1111', 'Left & Right'), team('bbbb2222', 'Tilt Me Tender'), team('cccc3333', 'Waiting Room', 'pending')];
  await createLeagueState(league, 'test');
  fake.table.put({ PK: L, SK: 'TEAM#aaaa1111#PRIVATE', type: 'private', pinHash: 'x', phone1: '2025550101', phone2: '2025550102' });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-05T23:20:00.000Z')); // 6:20 PM, before the night opens on its own
  fake.table.items.clear();
  fake.table.put({ PK: 'ADMIN#sfi-s1', SK: 'ADMIN#matt', type: 'admin', name: 'Matt', passHash: hashPassword('correct horse battery'), tokenVersion: 1, createdAt: '2026-10-06T00:00:00.000Z', totp: testTotp() });
  await setUp();
});
afterEach(() => vi.useRealTimers());

describe('the league on the server', () => {
  it('serves the league, with private details only for those allowed to see them', async () => {
    const visitor = await call('GET', '/api/league');
    expect(visitor.status).toBe(200);
    expect(visitor.body.version).toBe(1);
    expect(visitor.body.league.role).toBe('visitor');
    expect(visitor.body.league.teams).toEqual([]); // visitors see the schedule and counts, not the league
    expect(visitor.body.league.outsider).toEqual({ approvedTeams: 2, pendingTeams: 1 });
    expect(visitor.body.league.weeks.length).toBeGreaterThan(0);
    for (const k of ['scores', 'lines', 'log', 'machines', 'locations', 'challenges', 'forfeits']) expect(visitor.body.league[k]).toEqual([]);
    expect(JSON.stringify(visitor.body.league)).not.toContain('Tilt Me Tender'); // no team names

    const pending = (await call('GET', '/api/league', asTeam('cccc3333'))).body.league;
    expect(pending.teams.map((t: any) => t.teamId)).toEqual(['cccc3333']); // a team waiting for approval sees only itself
    expect(pending.outsider).toBeTruthy();

    const mine = await call('GET', '/api/league', asTeam('aaaa1111'));
    expect(mine.body.league.myTeamId).toBe('aaaa1111');
    expect(mine.body.league.teams.find((t: any) => t.teamId === 'aaaa1111').texts).toEqual([true, false]);
    expect(mine.body.league.teams.find((t: any) => t.teamId === 'bbbb2222').texts).toBeUndefined();

    const admin = await call('GET', '/api/league', await asAdmin());
    expect(admin.body.league.role).toBe('admin');
    expect(admin.body.league.teams.find((t: any) => t.teamId === 'aaaa1111').phone1).toBe('2025550101');
  });

  it('applies a rule as the logged-in team, saves it in order, and refuses one that breaks the rules', async () => {
    const admin = await asAdmin();
    expect((await act('openNight', { by: 'admin' }, admin)).body.version).toBe(2);
    const asked = await act('requestCheckIn', { teamId: 'bbbb2222' }, asTeam('aaaa1111')); // teamId is ignored: always your own team
    expect(asked.status).toBe(200);
    expect(Object.keys(asked.body.league.checkInRequests)).toEqual(['aaaa1111']);
    expect((await act('checkIn', 'aaaa1111', admin)).status).toBe(200);
    const joined = await act('joinLine', { machineId: 'godzilla', notify: false }, asTeam('aaaa1111'));
    expect(joined.body.league.lines[0].teamIds).toEqual(['aaaa1111']);
    // Not checked in: the rule changes nothing, so it's refused.
    expect((await act('joinLine', { machineId: 'godzilla', notify: false }, asTeam('bbbb2222'))).status).toBe(409);

    const saved = await loadLeagueState();
    expect(saved!.version).toBe(5);
    expect(saved!.league.role).toBe('visitor'); // no viewer is ever saved
    expect(fake.table.all('HISTORY#sfi-s1').map((h) => (h.action as { type: string }).type)).toEqual(['setup', 'openNight', 'requestCheckIn', 'checkIn', 'joinLine']);
  });

  it('keeps teams and admins to their own actions', async () => {
    expect((await act('closeNight', undefined, asTeam('aaaa1111'))).status).toBe(403);
    expect((await act('signUp', {}, await asAdmin())).status).toBe(403);
    expect((await act('requestCheckIn', undefined, asTeam('cccc3333'))).status).toBe(403); // not approved yet
    expect((await act('openNight', undefined, { headers: {} })).status).toBe(401);
  });

  it('never loses a change when two phones save at the same moment', async () => {
    await applyAction({ kind: 'admin', name: 'Matt' }, { type: 'openNight', payload: { by: 'admin' } });
    await Promise.all([
      applyAction({ kind: 'team', teamId: 'aaaa1111' }, { type: 'requestCheckIn' }),
      applyAction({ kind: 'team', teamId: 'bbbb2222' }, { type: 'requestCheckIn' })
    ]);
    const saved = await loadLeagueState();
    expect(Object.keys(saved!.league.checkInRequests ?? {}).sort()).toEqual(['aaaa1111', 'bbbb2222']);
    expect(saved!.version).toBe(4);
  });

  it('opens the night only on its date and close to its time', async () => {
    vi.setSystemTime(new Date('2026-11-04T23:40:00.000Z')); // the day before
    await expect(applyAction({ kind: 'league' }, { type: 'openNight' })).rejects.toThrow();
    vi.setSystemTime(new Date('2026-11-05T22:00:00.000Z')); // 5 PM: too early
    await expect(applyAction({ kind: 'league' }, { type: 'openNight' })).rejects.toThrow();
    vi.setSystemTime(new Date('2026-11-05T23:31:00.000Z'));
    const opened = await applyAction({ kind: 'league' }, { type: 'openNight' });
    expect(opened.league.weeks[0].state).toBe('open');
  });
});

describe('subs', () => {
  it('both partners can be subbed out the same night, by two different people outside the league; that uses both subs', async () => {
    const admin = await asAdmin();
    await act('openNight', { by: 'admin' }, admin);
    const me = asTeam('aaaa1111');
    // A league player can't sub, and one person can't sub for both partners: those are dropped.
    await act('requestCheckIn', { subs: [{ outPlayer: 0, subName: 'Sam' }, { outPlayer: 1, subName: 'Jordan' }] }, me);
    expect((await loadLeagueState())!.league.pendingSubs?.aaaa1111).toEqual([{ outPlayer: 1, subName: 'Jordan' }]); // Sam plays for Tilt Me Tender
    await act('cancelCheckInRequest', undefined, me);
    await act('requestCheckIn', { subs: [{ outPlayer: 0, subName: 'Jordan' }, { outPlayer: 1, subName: 'jordan' }] }, me);
    expect((await loadLeagueState())!.league.pendingSubs?.aaaa1111).toHaveLength(1);
    await act('cancelCheckInRequest', undefined, me);
    await act('requestCheckIn', { subs: [{ outPlayer: 0, subName: 'Jordan' }, { outPlayer: 1, subName: 'Casey' }] }, me);
    expect((await act('checkIn', 'aaaa1111', admin)).status).toBe(200);
    const l = (await loadLeagueState())!.league;
    expect(l.subs!.filter((x) => x.teamId === 'aaaa1111').map((x) => [x.outPlayer, x.subName])).toEqual([[0, 'Jordan'], [1, 'Casey']]);
    expect(l.log.map((x) => x.action)).toContain('Left & Right says they are here with two subs');
  });
});

describe('team photos', () => {
  it('an approved team changes its photo: a new file each time, the old one deleted; a team waiting for approval cannot', async () => {
    const upload = () => {
      const key = `leagues/sfi-s1/pending/${crypto.randomUUID()}.jpg`;
      fake.bucket.objects.set(key, new Uint8Array([7]));
      return key;
    };
    const first = await call('POST', '/api/me/photo', { ...asTeam('aaaa1111'), body: { photoKey: upload() } });
    expect(first.status).toBe(200);
    const kept1 = (await loadLeagueState())!.league.teams.find((t) => t.teamId === 'aaaa1111')!.photo;
    expect(kept1).toMatch(/^leagues\/sfi-s1\/teams\/aaaa1111-[0-9a-f-]{36}\.jpg$/);
    expect(fake.bucket.objects.has(kept1)).toBe(true);
    await call('POST', '/api/me/photo', { ...asTeam('aaaa1111'), body: { photoKey: upload() } });
    const kept2 = (await loadLeagueState())!.league.teams.find((t) => t.teamId === 'aaaa1111')!.photo;
    expect(kept2).not.toBe(kept1);
    expect(fake.bucket.objects.has(kept1)).toBe(false); // the old one is gone
    expect((await loadLeagueState())!.league.log.map((x) => x.action)).toContain('Left & Right changed their team photo');
    expect((await call('POST', '/api/me/photo', { ...asTeam('cccc3333'), body: { photoKey: upload() } })).status).toBe(403);
    expect((await call('POST', '/api/me/photo', { ...asTeam('aaaa1111'), body: { photoKey: 'leagues/sfi-s1/teams/bbbb2222.jpg' } })).status).toBe(400);
    expect((await act('setTeamPhoto', { photo: 'x.jpg' }, asTeam('aaaa1111'))).status).toBe(403); // only through the endpoint
  });
});

describe('the sub list', () => {
  it('a solo player offers to sub; a team asks; a yes is theirs for the night, and only one team a night', async () => {
    const traits = { why: 'win', energy: 'loud', experience: 'some', style: 'coach' };
    const dana = (await call('POST', '/api/waitlist', { body: { name: 'Dana', phone: '2025550177', pin: '4826', traits, wants: 'anyone' } })).body;
    const asDana = { headers: { 'x-solo-token': dana.token } };
    const admin = await asAdmin();
    await act('openNight', { by: 'admin' }, admin);
    // Not on the sub list yet: teams don't see her name, and can't ask her.
    const seen = async () => (await call('GET', '/api/league', asTeam('aaaa1111'))).body.league;
    expect((await seen()).waitlist.find((w: any) => w.id === dana.soloId).name).toBe('');
    expect((await act('askSub', { soloId: dana.soloId, outPlayer: 0 }, asTeam('aaaa1111'))).status).toBe(409);
    expect((await call('POST', '/api/solo/sub-list', { ...asDana, body: { on: true } })).status).toBe(200);
    expect((await seen()).waitlist.find((w: any) => w.id === dana.soloId)).toMatchObject({ name: 'Dana', subbing: true });

    // A team can only ask for itself (the teamId is ignored).
    expect((await act('askSub', { soloId: dana.soloId, outPlayer: 0, teamId: 'bbbb2222' }, asTeam('aaaa1111'))).status).toBe(200);
    expect((await act('askSub', { soloId: dana.soloId, outPlayer: 1 }, asTeam('bbbb2222'))).status).toBe(200);
    const mine = (await call('GET', '/api/league', asDana)).body.league.subAsks;
    expect(mine.map((x: any) => x.teamName).sort()).toEqual(['Left & Right', 'Tilt Me Tender']);
    const fromLR = mine.find((x: any) => x.teamId === 'aaaa1111');
    const fromTMT = mine.find((x: any) => x.teamId === 'bbbb2222');
    expect((await seen()).subAsks).toEqual([expect.objectContaining({ teamId: 'aaaa1111', soloName: 'Dana' })]); // only its own asks

    expect((await call('POST', '/api/solo/sub-answer', { ...asDana, body: { askId: fromLR.id, yes: true } })).status).toBe(200);
    await call('POST', '/api/solo/sub-answer', { ...asDana, body: { askId: fromTMT.id, yes: true } }); // one team a night
    const asks = (await loadLeagueState())!.league.subAsks!;
    expect(asks.map((x) => [x.teamId, x.answer])).toEqual([['aaaa1111', 'yes'], ['bbbb2222', undefined]]);

    // She checks in as their sub like anyone outside the league.
    await act('requestCheckIn', { subs: [{ outPlayer: 0, subName: 'Dana' }] }, asTeam('aaaa1111'));
    await act('checkIn', 'aaaa1111', admin);
    expect((await loadLeagueState())!.league.subs!.map((x) => x.subName)).toEqual(['Dana']);
  });
});

describe('past seasons', () => {
  const ownerAdmin = async () => {
    fake.table.put({ PK: 'ADMIN#sfi-s1', SK: 'ADMIN#matt', type: 'admin', name: 'Matt', passHash: hashPassword('correct horse battery'), tokenVersion: 1, createdAt: '2026-10-06T00:00:00.000Z', owner: true, totp: testTotp() });
    return asAdmin();
  };

  it('Start over keeps the season; anyone can look back at it, with nothing private', async () => {
    const me = await ownerAdmin();
    expect((await call('POST', '/api/admin/league/start-over', { ...me, body: { confirm: 'START OVER', password: 'correct horse battery' } })).status).toBe(200);
    const list = (await call('GET', '/api/seasons')).body;
    expect(list.trash).toBeUndefined(); // visitors don't see the trash
    expect(list.seasons).toEqual([expect.objectContaining({ seasonId: '2026-11-05', title: 'November 2026 season', teams: 2 })]);
    const past = (await call('GET', '/api/seasons/2026-11-05')).body;
    expect(past.league.teams.map((t: any) => t.teamName)).toEqual(['Left & Right', 'Tilt Me Tender']); // the pending sign-up isn't part of it
    expect(JSON.stringify(past)).not.toMatch(/2025550|pinHash|traits/);
    expect((await call('GET', '/api/seasons/2026-12-01')).status).toBe(404);
  });

  it('an admin saves the season any time; the owner deletes it (with a code) to a 30-day trash and can restore it', async () => {
    const me = await ownerAdmin();
    expect((await call('POST', '/api/admin/seasons/archive', { ...me, body: { title: 'Season 1' } })).body.title).toBe('Season 1');
    expect((await call('POST', '/api/admin/seasons/archive', me)).body.title).toBe('Season 1'); // saving again keeps the title
    // The champions' photo.
    const base = 'leagues/sfi-s1/seasons/2026-11-05/champions-0f8fad5b-d9cb-469f-a165-70867728950e';
    fake.bucket.objects.set(`${base}.jpg`, new Uint8Array(1));
    expect((await call('POST', '/api/admin/seasons/2026-11-05/photo', { ...me, body: { photoKey: `${base}.jpg`, thumbKey: `${base}-thumb.jpg` } })).status).toBe(200);
    expect((await call('GET', '/api/seasons')).body.seasons[0].championPhoto).toBe(`/${base}.jpg`);

    expect((await call('POST', '/api/admin/seasons/2026-11-05/delete', await asAdminNoCode())).status).toBe(428); // needs a fresh code
    const notOwner = { headers: { 'x-admin-token': issueAdminToken('Jo', 'sfi-s1', 1) } };
    fake.table.put({ PK: 'ADMIN#sfi-s1', SK: 'ADMIN#jo', type: 'admin', name: 'Jo', passHash: 'x', tokenVersion: 1, createdAt: '2026-10-06T00:00:00.000Z', totp: testTotp() });
    expect((await call('POST', '/api/admin/seasons/2026-11-05/delete', notOwner)).status).toBe(403);
    expect((await call('POST', '/api/admin/seasons/2026-11-05/delete', me)).status).toBe(200);
    expect((await call('GET', '/api/seasons')).body.seasons).toEqual([]);
    expect((await call('GET', '/api/seasons/2026-11-05')).status).toBe(404);
    expect((await call('GET', '/api/seasons', me)).body.trash).toHaveLength(1);
    expect((await call('POST', '/api/admin/seasons/2026-11-05/restore', me)).status).toBe(200);
    expect((await call('GET', '/api/seasons')).body.seasons).toHaveLength(1);

    // In the trash for more than 30 days: gone for good, photo and all.
    const { emptyTrash } = await import('./seasons.js');
    await call('POST', '/api/admin/seasons/2026-11-05/delete', me);
    expect(await emptyTrash(Date.now() + 29 * 86_400_000)).toBe(0);
    expect(await emptyTrash(Date.now() + 31 * 86_400_000)).toBe(1);
    expect((await call('GET', '/api/seasons', me)).body).toEqual({ seasons: [], trash: [] });
    expect(fake.bucket.objects.has(`${base}.jpg`)).toBe(false);
  });
});

describe('finals scores', () => {
  // A championship with four teams, locked in, game 1 on Godzilla in seed order.
  async function finalsUnderway() {
    const s = (await loadLeagueState())!.league;
    s.teams.push(team('dddd4444', 'Drain Gang'), team('eeee5555', 'Flip City'));
    const ids = ['aaaa1111', 'bbbb2222', 'dddd4444', 'eeee5555'];
    s.finals.championship = { ...s.finals.championship, teamIds: ids, locked: true, games: [{ machineId: 'godzilla', places: null, order: ids, picks: [] }] };
    fake.table.items.delete(`${L}|STATE`);
    await createLeagueState(s, 'test');
    return ids;
  }
  // The keys /api/uploads (purpose "finals") hands out, with the photo already in the bucket.
  async function finalsPhoto(teamId: string, _admin?: unknown) {
    const base = `leagues/sfi-s1/finals/${teamId}-${crypto.randomUUID()}`;
    fake.bucket.objects.set(`${base}.jpg`, new Uint8Array([1]));
    return { photoKey: `${base}.jpg`, thumbKey: `${base}-thumb.jpg` };
  }

  it('every finals score goes in with a photo of the display, and no authenticator code', async () => {
    const ids = await finalsUnderway();
    const admin = await asAdminNoCode(); // the finals need no code
    const body = { bracket: 'championship', teamId: ids[0], score: 1_000_000 };
    expect((await call('POST', '/api/admin/finals/score', { ...admin, body })).status).toBe(400); // no photo
    expect((await act('finalsScore', { ...body, photo: 'x.jpg' }, await asAdmin())).status).toBe(403); // not through the plain action
    const other = await finalsPhoto(ids[1]!, admin);
    expect((await call('POST', '/api/admin/finals/score', { ...admin, body: { ...body, ...other } })).status).toBe(400); // someone else's photo
    for (const [i, id] of ids.entries()) {
      const photo = await finalsPhoto(id, admin);
      expect((await call('POST', '/api/admin/finals/score', { ...admin, body: { bracket: 'championship', teamId: id, score: (4 - i) * 1_000_000, ...photo } })).status).toBe(200);
    }
    const game = (await loadLeagueState())!.league.finals.championship.games[0]!;
    expect(game.places).toEqual({ aaaa1111: 1, bbbb2222: 2, dddd4444: 3, eeee5555: 4 });
    expect(game.photos!.aaaa1111!.photo).toMatch(/^leagues\/sfi-s1\/finals\/aaaa1111-/);
    // Members see the photos as addresses; visitors see no finals at all.
    const seen = (await call('GET', '/api/league', asTeam('bbbb2222'))).body.league.finals.championship.games[0].photos.aaaa1111.photo;
    expect(seen).toMatch(/aaaa1111-.*\.jpg/);
    expect((await call('GET', '/api/league')).body.league.finals.championship.games).toEqual([]);
  });

  it('a tie at the top is a one-ball playoff, each score with a photo; level again plays another ball', async () => {
    const ids = await finalsUnderway();
    const s = (await loadLeagueState())!.league;
    // Three games played, the top two level on 10 points.
    const f = s.finals.championship;
    f.games = [
      { machineId: 'godzilla', places: { aaaa1111: 1, bbbb2222: 2, dddd4444: 3, eeee5555: 4 }, order: ids },
      { machineId: 'venom', places: { aaaa1111: 2, bbbb2222: 1, dddd4444: 3, eeee5555: 4 }, order: ids },
      { machineId: 'jaws', places: { aaaa1111: 2, bbbb2222: 2, dddd4444: 1, eeee5555: 4 }, order: ids }
    ];
    fake.table.items.delete(`${L}|STATE`);
    for (const k of [...fake.table.items.keys()]) if (k.startsWith('HISTORY#')) fake.table.items.delete(k);
    await createLeagueState(s, 'test');
    const admin = await asAdminNoCode();
    const ball = async (teamId: string, score: number) => call('POST', '/api/admin/finals/score', { ...admin, body: { bracket: 'championship', teamId, score, playoff: true, ...(await finalsPhoto(teamId, admin)) } });
    expect((await ball('dddd4444', 5)).status).toBe(409); // not in the playoff
    await ball('aaaa1111', 500);
    await ball('bbbb2222', 500); // level again
    let final = (await loadLeagueState())!.league.finals.championship;
    expect([final.winnerId, final.playoff?.round]).toEqual([undefined, 2]);
    await ball('aaaa1111', 900);
    await ball('bbbb2222', 400);
    final = (await loadLeagueState())!.league.finals.championship;
    expect(final.winnerId).toBe('aaaa1111');
    expect(Object.keys(final.playoff!.photos)).toEqual(['aaaa1111', 'bbbb2222']);
  });
});

describe('league setup, pause and start over', () => {
  const owner = async () => {
    fake.table.put({ PK: 'ADMIN#sfi-s1', SK: 'ADMIN#matt', type: 'admin', name: 'Matt', passHash: hashPassword('correct horse battery'), tokenVersion: 1, createdAt: '2026-10-06T00:00:00.000Z', owner: true, totp: testTotp() });
    return asAdmin();
  };
  const setupBody = { firstNight: '2027-01-14', opensAt: '19:00', closesAt: '21:00', machines: ['Godzilla', 'Venom'], teamCap: 10 };

  it('an admin sets the season scoring (Option 2 until changed); a team cannot', async () => {
    const admin = await asAdmin();
    expect((await call('GET', '/api/league', admin)).body.league.scoring).toBeUndefined(); // Option 2
    expect((await act('setScoring', 'option1', asTeam('aaaa1111'))).status).toBe(403);
    expect((await act('setScoring', 'option3', admin)).status).toBe(400);
    expect((await act('setScoring', 'option1', admin)).body.league.scoring).toBe('option1');
    expect((await loadLeagueState())!.league.log.map((l) => l.action)).toContain('Admin set the season scoring to Option 1, machine points add up');
  });

  it('an admin sets the share-card account and hashtag, cleaned; a team cannot', async () => {
    const admin = await asAdmin();
    expect((await act('setSocial', { handle: '@x', hashtag: '#y' }, asTeam('aaaa1111'))).status).toBe(403);
    expect((await act('setSocial', 'nope', admin)).status).toBe(400);
    const out = await act('setSocial', { handle: '  @@Split Flip<script>!', hashtag: 'Split Flipper Island' }, admin);
    expect(out.status).toBe(200);
    expect(out.body.league.social).toEqual({ handle: '@SplitFlipscript', hashtag: '#SplitFlipperIsland' });
  });

  it('an admin sets a machine guide: any https rule sheet, a YouTube video only', async () => {
    const admin = await asAdmin();
    const machineId = (await call('GET', '/api/league', admin)).body.league.machines[0].machineId;
    expect((await act('setMachineGuide', { machineId, rules: 'https://x.com', video: '' }, asTeam('aaaa1111'))).status).toBe(403);
    expect((await act('setMachineGuide', { machineId, rules: '', video: 'https://vimeo.com/1' }, admin)).status).toBe(400);
    expect((await act('setMachineGuide', { machineId, rules: 'javascript:alert(1)', video: '' }, admin)).status).toBe(400);
    const out = await act('setMachineGuide', { machineId, rules: 'tiltforums.com/t/rules/1', video: 'https://youtu.be/abc' }, admin);
    expect(out.status).toBe(200);
    expect(out.body.league.machines[0].guide).toEqual({ rules: 'https://tiltforums.com/t/rules/1', video: 'https://youtu.be/abc' });
    expect((await act('setMachineGuide', { machineId, rules: '', video: '' }, admin)).body.league.machines[0].guide).toBeUndefined();
  });

  it('a team reports a machine problem once, it shows to everyone and goes to admins, and an admin clears it', async () => {
    const admin = await asAdmin();
    const machineId = (await call('GET', '/api/league', admin)).body.league.machines[0].machineId;
    expect((await act('reportMachine', { machineId, problem: 'On fire' }, asTeam('aaaa1111'))).status).toBe(400);
    const out = await act('reportMachine', { machineId, problem: 'Stuck ball', note: '  ball   behind the ramp ' }, asTeam('aaaa1111'));
    expect(out.status).toBe(200);
    const m = out.body.league.machines.find((x: { machineId: string }) => x.machineId === machineId);
    expect(m.reports).toHaveLength(1);
    expect(m.reports[0]).toMatchObject({ problem: 'Stuck ball', note: 'ball behind the ramp' });
    expect((await act('reportMachine', { machineId, problem: 'Tilt too touchy' }, asTeam('aaaa1111'))).status).toBe(409); // one open report per team
    expect((await act('clearMachineReports', machineId, asTeam('aaaa1111'))).status).toBe(403);
    const cleared = await act('clearMachineReports', machineId, admin);
    expect(cleared.body.league.machines.find((x: { machineId: string }) => x.machineId === machineId).reports).toBeUndefined();
  });

  it('a team sends in an Instagram post once a night and an admin counts it', async () => {
    const admin = await asAdmin();
    expect((await act('submitSocialPost', 'https://example.com/p/abc', asTeam('aaaa1111'))).status).toBe(400);
    const out = await act('submitSocialPost', 'instagram.com/p/AbC_123-x/?igsh=xyz', asTeam('aaaa1111'));
    expect(out.status).toBe(200);
    const post = out.body.league.socialPosts[0];
    expect(post).toMatchObject({ url: 'https://www.instagram.com/p/AbC_123-x/', status: 'waiting' });
    expect((await act('submitSocialPost', 'https://www.instagram.com/reel/Zzzzz9/', asTeam('aaaa1111'))).status).toBe(409); // one a night
    expect((await act('judgeSocialPost', { id: post.id, count: true }, asTeam('aaaa1111'))).status).toBe(403);
    expect((await act('judgeSocialPost', { id: post.id, count: true }, admin)).body.league.socialPosts[0].status).toBe('counted');
  });

  it('pausing stops the night opening by itself and new sign-ups, and resuming brings them back', async () => {
    const admin = await asAdmin();
    expect((await act('setPaused', true, admin)).body.league.paused).toBe(true);
    await expect(applyAction({ kind: 'league' }, { type: 'openNight' })).rejects.toThrow();
    expect((await act('setPaused', true, admin)).status).toBe(409); // already paused
    expect((await act('setPaused', false, asTeam('aaaa1111'))).status).toBe(403);
    expect((await act('setPaused', false, admin)).status).toBe(200);
    vi.setSystemTime(new Date('2026-11-05T23:31:00.000Z'));
    expect((await applyAction({ kind: 'league' }, { type: 'openNight' })).league.weeks[0]!.state).toBe('open');
    const log = (await loadLeagueState())!.league.log.map((l) => l.action);
    expect(log).toEqual(expect.arrayContaining(['Admin paused the league', 'Admin resumed the league']));
  });

  it('only the owner can start over, with the words, and it keeps the admin accounts', async () => {
    const notOwner = await asAdmin();
    expect((await call('POST', '/api/admin/league/start-over', { ...notOwner, body: { confirm: 'START OVER' } })).status).toBe(403);
    const me = await owner();
    expect((await call('GET', '/api/league', me)).body.league.adminIsOwner).toBe(true);
    expect((await call('POST', '/api/admin/league/start-over', { ...me, body: { confirm: 'start' } })).status).toBe(400);
    expect((await call('POST', '/api/admin/league/start-over', { ...me, body: { confirm: 'start over', password: 'wrong password' } })).status).toBe(403); // the password again, too
    expect(await loadLeagueState()).not.toBeNull();
    const done = await call('POST', '/api/admin/league/start-over', { ...me, body: { confirm: 'start over', password: 'correct horse battery' } });
    expect(done.status).toBe(200);
    expect(done.body.deleted).toBeGreaterThan(0);
    expect(await loadLeagueState()).toBeNull();
    expect(fake.table.get(L, 'TEAM#aaaa1111#PRIVATE')).toBeUndefined();
    expect(fake.table.all('HISTORY#sfi-s1')).toHaveLength(0);
    expect(fake.table.get('ADMIN#sfi-s1', 'ADMIN#matt')).toBeDefined();
    const none = await call('GET', '/api/league', me);
    expect(none.body.league).toBeNull();
    expect(none.body.viewer).toEqual({ role: 'admin', adminName: 'Matt', adminIsOwner: true });
  });

  it('sets up a season only when there is none, from the admin page', async () => {
    const me = await owner();
    expect((await call('POST', '/api/admin/league/setup', { ...me, body: setupBody })).status).toBe(409); // one exists
    await call('POST', '/api/admin/league/start-over', { ...me, body: { confirm: 'START OVER', password: 'correct horse battery' } });
    expect((await call('POST', '/api/admin/league/setup', { ...me, body: { ...setupBody, machines: [] } })).status).toBe(400);
    expect((await call('POST', '/api/admin/league/setup', { ...me, body: { ...setupBody, closesAt: '18:00' } })).status).toBe(400);
    expect((await call('POST', '/api/admin/league/setup', { body: setupBody })).status).toBe(401);
    expect((await call('POST', '/api/admin/league/setup', { ...me, body: setupBody })).status).toBe(201);
    const l = (await loadLeagueState())!.league;
    expect(l.weeks.map((w) => w.date).slice(0, 3)).toEqual(['2027-01-14', '2027-01-21', '2027-01-28']);
    expect(l.machines.map((m) => m.machineId)).toEqual(['godzilla', 'venom']);
    expect(l.teamCap).toBe(10);
    expect(l.night).toEqual({ opensAt: '19:00', closesAt: '21:00', extraMinutes: 0 });
  });
});

describe('an admin entering a score for a team', () => {
  it('works with a reason, with or without a photo, only on an open night', async () => {
    const admin = await asAdmin();
    const body = { teamId: 'aaaa1111', machineId: 'godzilla', score: 1_250_000, reason: 'phone died', noPhoto: true };
    expect((await call('POST', '/api/admin/scores', { ...admin, body })).status).toBe(409); // night not open yet
    await act('openNight', { by: 'admin' }, admin);
    expect((await call('POST', '/api/admin/scores', { ...admin, body: { ...body, reason: 'x' } })).status).toBe(400);
    expect((await call('POST', '/api/admin/scores', { ...admin, body: { ...body, teamId: 'cccc3333' } })).status).toBe(400); // pending team
    expect((await call('POST', '/api/admin/scores', { ...admin, body: { ...body, noPhoto: false } })).status).toBe(400); // photo needed
    expect((await call('POST', '/api/admin/scores', { ...asTeam('aaaa1111'), body })).status).toBe(401);
    expect((await call('POST', '/api/admin/scores', { ...admin, body })).status).toBe(201);

    const key = 'leagues/sfi-s1/scores/2026-11-05/aaaa1111-0f8fad5b-d9cb-469f-a165-70867728950e';
    fake.bucket.objects.set(`${key}.jpg`, new Uint8Array([1]));
    fake.bucket.objects.set(`${key}-thumb.jpg`, new Uint8Array([1]));
    expect((await call('POST', '/api/admin/scores', { ...admin, body: { ...body, score: 900, noPhoto: false, photoKey: `${key}.jpg`, thumbKey: `${key}-thumb.jpg` } })).status).toBe(201);

    const scores = (await loadLeagueState())!.league.scores;
    expect(scores.map((x) => [x.score, x.enteredBy, x.photo ?? null, x.check])).toEqual([[1_250_000, 'admin', null, 'checked'], [900, 'admin', `${key}.jpg`, 'checked']]);
    expect((await call('GET', '/api/league', asTeam('bbbb2222'))).body.league.scores[1].photo).toBe(`/${key}.jpg`);
  });
});

describe('solo players and the matchmaker', () => {
  const traits = { why: 'win', energy: 'loud', experience: 'some', style: 'coach' };
  const join = (body: Record<string, unknown>) => call('POST', '/api/waitlist', { body: { pin: '4826', traits, wants: 'anyone', ...body } });
  const asSolo = (token: string) => ({ headers: { 'x-solo-token': token } });
  const pick = (token: string, toId: string, picked = true) => call('POST', '/api/solo/pick', { ...asSolo(token), body: { toId, picked } });

  it('join with phone, PIN and answers kept private; others see only how many are waiting', async () => {
    expect((await join({ name: '', phone: '2025550199' })).status).toBe(400);
    expect((await join({ name: 'Jo', phone: '555' })).status).toBe(400);
    expect((await join({ name: 'Jo', phone: '2025550199', pin: '1234' })).status).toBe(400);
    expect((await join({ name: 'Jo', phone: '2025550199', traits: { ...traits, why: 'nap' } })).status).toBe(400);
    expect((await join({ name: 'Jo', phone: '2025550199', wants: 'robots' })).status).toBe(400);
    const jo = await join({ name: 'Jo', pronouns: 'they/them', phone: '(202) 555-0199', texts: true });
    expect(jo.status).toBe(201);
    expect(jo.body.token).toBeTruthy();
    expect((await join({ name: 'Joanne', phone: '2025550199' })).status).toBe(409); // that phone is already waiting
    await join({ name: 'Kai', phone: '2025550188', wants: 'women' });

    const visitor = (await call('GET', '/api/league')).body.league;
    expect(visitor.waitlist).toHaveLength(2);
    expect(visitor.waitlist.every((w: any) => w.name === '' && !w.traits && !w.pronouns)).toBe(true);
    expect(JSON.stringify(visitor)).not.toMatch(/555\D{0,2}01\d\d/);

    const admin = (await call('GET', '/api/league', await asAdmin())).body.league;
    expect(admin.waitlist.map((w: any) => [w.name, w.traits?.why, w.wants, w.likes, w.fitsWith])).toEqual([
      ['Jo', 'win', undefined, undefined, []], ['Kai', 'win', undefined, undefined, []] // Kai wants women; Jo is they/them
    ]);
  });

  it('log back in with phone number and PIN', async () => {
    await join({ name: 'Jo', phone: '2025550199' });
    expect((await call('POST', '/api/solo/login', { body: { phone: '202-555-0199', pin: '0000' } })).status).toBe(401);
    expect((await call('POST', '/api/solo/login', { body: { phone: '2025550100', pin: '4826' } })).status).toBe(401);
    const ok = await call('POST', '/api/solo/login', { body: { phone: '(202) 555-0199', pin: '4826' } });
    expect(ok.status).toBe(200);
    const me = (await call('GET', '/api/league', asSolo(ok.body.token))).body.league;
    expect(me.mySoloId).toBe(ok.body.soloId);
    expect(me.waitlist[0].name).toBe('Jo');
  });

  it('swipe on nameless players who fit them; a match shows names; pairing needs both to say yes', async () => {
    const ana = (await join({ name: 'Ana', pronouns: 'she/her', phone: '2025550111', wants: 'women', texts: true })).body;
    const bea = (await join({ name: 'Bea', pronouns: 'she/they', phone: '2025550112', texts: true })).body;
    const cal = (await join({ name: 'Cal', pronouns: 'he/him', phone: '2025550113' })).body;
    const seen = async (who: any) => (await call('GET', '/api/league', asSolo(who.token))).body.league.waitlist;
    const swipe = (who: any, toId: string, like: boolean) => call('POST', '/api/solo/swipe', { ...asSolo(who.token), body: { toId, like } });
    const ask = (who: any, toId: string) => call('POST', '/api/solo/ask', { ...asSolo(who.token), body: { toId } });
    const answer = (who: any, fromId: string, accept: boolean) => call('POST', '/api/solo/answer', { ...asSolo(who.token), body: { fromId, accept } });

    expect((await seen(ana)).map((w: any) => [w.id, w.name, w.pronouns, w.wants])).toEqual([[ana.soloId, 'Ana', 'she/her', 'women'], [bea.soloId, '', undefined, undefined]]);
    expect((await seen(cal)).map((w: any) => w.id)).toEqual([bea.soloId, cal.soloId]); // not Ana: she asked for women

    expect((await swipe(ana, cal.soloId, true)).body).toEqual({}); // doesn't fit: nothing happens
    await swipe(ana, bea.soloId, true);
    await swipe(cal, bea.soloId, true);
    // Bea can't tell who swiped right on her.
    expect(JSON.stringify(await seen(bea))).not.toMatch(/likes":\["w/);
    expect((await ask(ana, bea.soloId)).body).toEqual({}); // not a match yet: refused quietly
    await swipe(bea, cal.soloId, false); // a pass: Cal never finds out
    expect((await seen(cal)).find((w: any) => w.id === bea.soloId)).toEqual(expect.objectContaining({ name: '' }));
    await swipe(bea, ana.soloId, true); // a match
    const match = (await seen(ana)).find((w: any) => w.id === bea.soloId);
    expect([match.name, match.pronouns, match.matched, match.askedMe]).toEqual(['Bea', 'she/they', true, false]);

    // Ana asks; Bea is told, and says not now; the request is gone. Ana asks again; Bea says yes.
    await ask(ana, bea.soloId);
    expect((await seen(bea)).find((w: any) => w.id === ana.soloId).askedMe).toBe(true);
    expect((await answer(bea, ana.soloId, false)).body).toEqual({});
    expect((await seen(bea)).find((w: any) => w.id === ana.soloId).askedMe).toBe(false);
    expect((await loadLeagueState())!.league.teams).toHaveLength(3);
    await ask(ana, bea.soloId);
    process.env.SMS_ORIGINATION = '+18555550100';
    // Phones are confirmed with a texted code before the league texts them.
    sms.texts.length = 0;
    for (const who of [ana, bea]) {
      expect((await call('GET', '/api/solo/texts', asSolo(who.token))).body).toEqual({ texts: true, confirmed: false });
      expect((await call('POST', '/api/solo/texts/confirm-start', asSolo(who.token))).status).toBe(200);
      const code = /your code is (\d{6})/.exec(sms.texts.at(-1)!.body)![1]!;
      expect((await call('POST', '/api/solo/texts/confirm', { ...asSolo(who.token), body: { code: code === '000000' ? '111111' : '000000' } })).status).toBe(401);
      expect((await call('POST', '/api/solo/texts/confirm', { ...asSolo(who.token), body: { code } })).body).toEqual({ texts: true, confirmed: true });
    }
    expect(JSON.stringify(fake.table.all(L))).not.toMatch(/your code/); // only a hash of the code is kept
    sms.texts.length = 0;
    const made = await answer(bea, ana.soloId, true);
    delete process.env.SMS_ORIGINATION;
    expect(made.body.teamName).toBe('Ana & Bea');
    // Both had said yes to texts: each is told who their partner is.
    expect(sms.texts.map((t) => [t.to, t.body.includes('you and Bea') || t.body.includes('you and Ana')])).toEqual([['+12025550111', true], ['+12025550112', true]]);
    expect(sms.texts[0]!.body).toContain('you and Bea are a team');

    const l = (await loadLeagueState())!.league;
    const team = l.teams.find((t) => t.teamName === 'Ana & Bea')!;
    expect([team.status, team.needsSetup, team.texts]).toEqual(['approved', true, [true, true]]);
    expect(l.waitlist.map((w) => [w.name, w.likes])).toEqual([['Cal', []]]); // Cal's like of Bea is gone with her
    expect(fake.table.all(L).filter((i) => /^(WAITLIST|SOLOPHONE)#/.test(String(i.SK)))).toHaveLength(2); // Cal's only

    // Ana's phone switches over to the team by itself, then the two finish setting up.
    const handoff = (await call('GET', '/api/league', asSolo(ana.token))).body;
    expect(handoff.league.myTeamId).toBe(team.teamId);
    const asTeamNow = { headers: { 'x-team-token': handoff.teamToken } };
    expect((await call('POST', '/api/me/pin', { ...asTeamNow, body: { currentPin: '', newPin: '5830' } })).status).toBe(409);
    expect((await call('POST', '/api/me/setup', { ...asTeamNow, body: { teamName: 'Left & Right', pin: '5830' } })).status).toBe(409); // taken
    expect((await call('POST', '/api/me/setup', { ...asTeamNow, body: { teamName: 'Bumper Crop', pin: '1234' } })).status).toBe(400); // easy PIN
    const setUp = await call('POST', '/api/me/setup', { ...asTeamNow, body: { teamName: 'Bumper Crop', pin: '5830' } });
    expect(setUp.status).toBe(200);
    const after = (await loadLeagueState())!.league.teams.find((t) => t.teamId === team.teamId)!;
    expect([after.teamName, after.needsSetup]).toEqual(['Bumper Crop', undefined]);
    expect((await call('POST', '/api/login', { body: { teamName: 'Bumper Crop', pin: '5830' } })).status).toBe(200);
    expect((await call('POST', '/api/login', { body: { teamName: 'Ana & Bea', pin: '5830' } })).status).toBe(401); // the old name is free
    expect((await call('POST', '/api/me/setup', { ...asTeamNow, body: { pin: '6941' } })).status).toBe(409); // only once
  });

  it('when both ask each other, that counts as both saying yes', async () => {
    const ana = (await join({ name: 'Ana', phone: '2025550111' })).body;
    const bea = (await join({ name: 'Bea', phone: '2025550112' })).body;
    for (const [who, to] of [[ana, bea], [bea, ana]] as const) await call('POST', '/api/solo/swipe', { ...asSolo(who.token), body: { toId: to.soloId, like: true } });
    await call('POST', '/api/solo/ask', { ...asSolo(ana.token), body: { toId: bea.soloId } });
    const made = await call('POST', '/api/solo/ask', { ...asSolo(bea.token), body: { toId: ana.soloId } });
    expect(made.body.teamName).toBe('Ana & Bea');
  });

  it('an admin pairs them, with a temporary PIN; a taken name gets a number', async () => {
    const left = (await join({ name: 'Left', phone: '2025550101' })).body;
    await join({ name: 'Right', phone: '2025550102' });
    const admin = await asAdmin();
    const ids = (await call('GET', '/api/league', admin)).body.league.waitlist.map((w: any) => w.id);
    expect((await call('POST', '/api/admin/waitlist/pair', { body: { ids } })).status).toBe(401);
    expect((await call('POST', '/api/admin/waitlist/pair', { ...admin, body: { ids: [ids[0], ids[0]] } })).status).toBe(400);
    const paired = await call('POST', '/api/admin/waitlist/pair', { ...admin, body: { ids } });
    expect(paired.body.teamName).toBe('Left & Right 2'); // "Left & Right" is already a team
    expect((await call('POST', '/api/login', { body: { teamName: 'Left & Right 2', pin: paired.body.pin } })).status).toBe(200);
    const priv = fake.table.get(L, `TEAM#${paired.body.teamId}#PRIVATE`)!;
    expect([priv.phone1, priv.phone2]).toEqual(['2025550101', '2025550102']);
    expect((await call('GET', '/api/league', asSolo(left.token))).body.teamToken).toBeTruthy();
  });

  it('leave the waitlist, or an admin takes them off', async () => {
    const jo = (await join({ name: 'Jo', phone: '2025550199' })).body;
    const kai = (await join({ name: 'Kai', phone: '2025550188' })).body;
    expect((await call('POST', '/api/solo/leave', asSolo(jo.token))).status).toBe(200);
    expect((await call('GET', '/api/league', asSolo(jo.token))).body.soloGone).toBe(true);
    expect((await join({ name: 'Jo', phone: '2025550199' })).status).toBe(201); // the phone is free again
    expect((await call('POST', '/api/admin/waitlist/remove', { ...(await asAdmin()), body: { id: kai.soloId } })).status).toBe(200);
    expect((await loadLeagueState())!.league.waitlist.map((w) => w.name)).toEqual(['Jo']);
  });
});

describe('the turn clock on the server', () => {
  const at = (iso: string) => vi.setSystemTime(new Date(iso));
  async function bothInLine() {
    const admin = await asAdmin();
    await act('openNight', { by: 'admin' }, admin);
    await act('checkIn', 'aaaa1111', admin);
    await act('checkIn', 'bbbb2222', admin);
    await act('joinLine', { machineId: 'godzilla', notify: false }, asTeam('aaaa1111'));
    await act('joinLine', { machineId: 'godzilla', notify: false }, asTeam('bbbb2222'));
    return admin;
  }
  const godzilla = (body: Record<string, any>) => body.league.lines.find((l: any) => l.machineId === 'godzilla');

  it('forfeits a turn not started within 5 minutes, the next time anyone looks', async () => {
    await bothInLine();
    at('2026-11-05T23:24:30.000Z'); // 4.5 minutes in
    expect(godzilla((await call('GET', '/api/league', asTeam('bbbb2222'))).body).teamIds[0]).toBe('aaaa1111');
    at('2026-11-05T23:25:01.000Z');
    const seen = await call('GET', '/api/league', asTeam('bbbb2222'));
    expect(godzilla(seen.body).teamIds).toEqual(['bbbb2222']);
    expect(seen.body.league.forfeits).toMatchObject([{ teamId: 'aaaa1111', machineId: 'godzilla', by: 'clock' }]);
    // Looking again forfeits nothing more: the next team has its own 5 minutes.
    expect((await call('GET', '/api/league', asTeam('bbbb2222'))).body.league.forfeits).toHaveLength(1);
  });

  it("won't let a team start a turn that already ran out", async () => {
    await bothInLine();
    at('2026-11-05T23:26:00.000Z');
    expect((await act('startTurn', 'godzilla', asTeam('aaaa1111'))).status).toBe(409);
    expect(godzilla((await call('GET', '/api/league', asTeam('bbbb2222'))).body).teamIds).toEqual(['bbbb2222']);
  });

  it('stops while the league is paused, and gives a fresh 5 minutes on resume', async () => {
    const admin = await bothInLine();
    await act('setPaused', true, admin);
    at('2026-11-05T23:35:00.000Z'); // well past 5 minutes, but paused
    expect(godzilla((await call('GET', '/api/league', asTeam('bbbb2222'))).body).teamIds[0]).toBe('aaaa1111');
    await act('setPaused', false, admin);
    at('2026-11-05T23:39:00.000Z');
    expect(godzilla((await call('GET', '/api/league', asTeam('bbbb2222'))).body).teamIds[0]).toBe('aaaa1111');
    at('2026-11-05T23:40:01.000Z');
    expect(godzilla((await call('GET', '/api/league', asTeam('bbbb2222'))).body).teamIds).toEqual(['bbbb2222']);
  });

  it('is checked by the 5-minute league clock too', async () => {
    await bothInLine();
    at('2026-11-05T23:26:00.000Z');
    await handler({ task: 'reminders' } as never);
    expect((await loadLeagueState())!.league.forfeits).toHaveLength(1);
  });
});

describe('the night opens and closes on its own', () => {
  const at = (iso: string) => vi.setSystemTime(new Date(iso));
  const week1 = async () => (await loadLeagueState())!.league.weeks[0]!;

  it('opens the next time anyone looks, from 30 minutes before; an admin can open it early that day', async () => {
    at('2026-11-05T22:00:00.000Z'); // 5 PM: too early on its own
    await call('GET', '/api/league');
    expect((await week1()).state).toBe('upcoming');
    expect((await act('openNight', { by: 'admin' }, await asAdmin())).status).toBe(200);
    expect((await week1()).state).toBe('open');
    expect((await loadLeagueState())!.league.log[0]!.action).toBe('Admin opened week 1');
  });

  it('closes on its own at closing time (plus added minutes), but not while paused', async () => {
    at('2026-11-05T23:35:00.000Z');
    await call('GET', '/api/league'); // opens on its own
    expect((await week1()).state).toBe('open');
    const admin = await asAdmin();
    expect((await act('addMinutes', 15, admin)).status).toBe(200);
    expect((await act('addMinutes', 500, admin)).status).toBe(409);
    at('2026-11-06T02:05:00.000Z'); // 9:05 PM: past 9, but 15 minutes were added
    await call('GET', '/api/league');
    expect((await week1()).state).toBe('open');
    await act('setPaused', true, admin);
    at('2026-11-06T02:20:00.000Z');
    await call('GET', '/api/league');
    expect((await week1()).state).toBe('open'); // paused: nothing happens on its own
    await act('setPaused', false, admin);
    // A late score is refused: the night closes first.
    const late = await call('POST', '/api/scores', { ...asTeam('aaaa1111'), body: { machineId: 'godzilla', score: 1000 } });
    expect(late.status).toBe(409);
    expect((await week1()).state).toBe('final');
    expect((await loadLeagueState())!.league.log.some((l) => l.action.startsWith('Week 1 closed'))).toBe(true);
  });

  it('is checked by the 5-minute league clock too', async () => {
    at('2026-11-05T23:31:00.000Z');
    await handler({ task: 'reminders' } as never);
    expect((await week1()).state).toBe('open');
    at('2026-11-06T02:01:00.000Z');
    await handler({ task: 'reminders' } as never);
    expect((await week1()).state).toBe('final');
  });

  it('refuses admin input that makes no sense', async () => {
    const admin = await asAdmin();
    expect((await act('postMessage', '   ', admin)).status).toBe(409);
    expect((await act('postMessage', 'x'.repeat(281), admin)).status).toBe(409);
    expect((await act('setNightTimes', { opensAt: '21:00', closesAt: '19:00' }, admin)).status).toBe(409);
    expect((await act('setNightTimes', { opensAt: '25:00' }, admin)).status).toBe(409);
    expect((await act('setNightTimes', { opensAt: '18:30' }, admin)).status).toBe(200);
    expect((await act('addMachine', { name: 'Godzilla', locationId: 'main' }, admin)).status).toBe(409); // already there
    expect((await act('addMachine', { name: 'Jaws', locationId: 'nowhere' }, admin)).status).toBe(409);
    expect((await act('addLocation', 'x'.repeat(41), admin)).status).toBe(409);
    const log = (await loadLeagueState())!.league.log.map((l) => l.action);
    expect(log.some((l) => l.startsWith('Admin set league nights to run 6:30'))).toBe(true);
  });
});

describe('a whole night on the server (weeks 3 and 4)', () => {
  it('check-in with a sub, a line and a turn; closing counts the no-show, which an admin can excuse', async () => {
    const admin = await asAdmin();
    await act('openNight', { by: 'admin' }, admin);
    // Left & Right ask to check in with a sub; the sub's name stays private to them and admins.
    expect((await act('requestCheckIn', null, asTeam('bbbb2222'))).status).toBe(200); // a bad payload is just "no subs"
    await act('cancelCheckInRequest', undefined, asTeam('bbbb2222'));
    expect((await act('requestCheckIn', { subs: [{ outPlayer: 1, subName: 'Jo' }] }, asTeam('aaaa1111'))).status).toBe(200);
    expect(JSON.stringify((await call('GET', '/api/league', asTeam('bbbb2222'))).body.league.pendingSubs)).not.toContain('Jo');
    expect((await act('checkIn', 'aaaa1111', admin)).status).toBe(200);
    // Tilt Me Tender never shows up.
    await act('joinLine', { machineId: 'godzilla', notify: true }, asTeam('aaaa1111'));
    // A team can only act for itself, whatever team id it sends.
    await act('leaveLine', 'aaaa1111', asTeam('bbbb2222')); // only takes Tilt Me Tender off lines (they're on none)
    expect((await loadLeagueState())!.league.lines.find((l) => l.machineId === 'godzilla')!.teamIds).toEqual(['aaaa1111']);
    expect((await act('startTurn', 'aaaa1111', asTeam('bbbb2222'))).status).toBe(409);
    expect((await act('challenge', { toTeamId: 'aaaa1111', machineId: 'godzilla', stake: 'lots' }, asTeam('aaaa1111'))).status).toBe(409);
    expect((await act('startTurn', undefined, asTeam('aaaa1111'))).status).toBe(200);
    expect((await act('leaveLine', undefined, asTeam('aaaa1111'))).status).toBe(200);
    const night = (await loadLeagueState())!.league;
    expect(night.lines.find((l) => l.machineId === 'godzilla')!.teamIds).toEqual([]);
    expect((await act('closeNight', undefined, admin)).status).toBe(200);
    const after = (await loadLeagueState())!.league;
    expect(after.weeks[0]!.state).toBe('final');
    expect(after.noShows?.map((n) => n.teamId)).toEqual(['bbbb2222']);
    // A no-show can be excused by an admin.
    expect((await act('excuseNoShow', after.noShows![0]!.id, admin)).status).toBe(200);
  });
});

describe('security, phase 1', () => {
  const from = (ip: string) => ({ headers: { 'x-viewer-ip': ip } });

  it('limits log-in tries and sign-ups from one address', async () => {
    const { LIMITS } = await import('./limits.js');
    for (let i = 0; i < LIMITS.login.max; i++) expect((await call('POST', '/api/login', { ...from('203.0.113.9'), body: { teamName: 'Nobody', pin: '1111' } })).status).toBe(401);
    expect((await call('POST', '/api/login', { ...from('203.0.113.9'), body: { teamName: 'Nobody', pin: '1111' } })).status).toBe(429);
    expect((await call('POST', '/api/login', { ...from('203.0.113.10'), body: { teamName: 'Nobody', pin: '1111' } })).status).toBe(401); // another address is fine
    const traits = { why: 'win', energy: 'loud', experience: 'some', style: 'coach' };
    // Sized for a full bar on one wifi (Nov 3).
    expect(LIMITS.signUp.max).toBeGreaterThanOrEqual(40);
    for (let i = 0; i < LIMITS.signUp.max; i++) {
      expect((await call('POST', '/api/waitlist', { ...from('198.51.100.7'), body: { name: `P${i}`, phone: `202555${String(1000 + i)}`, pin: '4826', traits, wants: 'anyone' } })).status).toBe(201);
    }
    expect((await call('POST', '/api/waitlist', { ...from('198.51.100.7'), body: { name: 'P9', phone: '2025550199', pin: '4826', traits, wants: 'anyone' } })).status).toBe(429);
    // Counters are kept under scrambled names: no addresses or phone numbers in the table.
    expect(JSON.stringify(fake.table.all('RATE#sfi-s1'))).not.toContain('198.51');
  });

  it('a team confirms each phone with a texted code; codes run out and allow 5 tries', async () => {
    const me = asTeam('aaaa1111');
    const lastCode = () => /your code is (\d{6})/.exec(sms.texts.at(-1)!.body)![1]!;
    expect((await call('POST', '/api/me/texts/confirm-start', { ...me, body: { player: 0 } })).status).toBe(409); // texting is off
    process.env.SMS_ORIGINATION = '+18555550100';
    try {
      vi.setSystemTime(new Date('2026-11-05T20:00:00.000Z'));
      expect((await call('POST', '/api/me/texts/confirm-start', { ...me, body: { player: 0 } })).status).toBe(200);
      expect(sms.texts.at(-1)!.to).toBe('+12025550101');
      vi.setSystemTime(new Date('2026-11-05T20:11:00.000Z')); // 11 minutes later
      expect((await call('POST', '/api/me/texts/confirm', { ...me, body: { player: 0, code: lastCode() } })).status).toBe(409);

      expect((await call('POST', '/api/me/texts/confirm-start', { ...me, body: { player: 0 } })).status).toBe(200);
      const code = lastCode();
      const wrong = code === '000000' ? '111111' : '000000';
      for (let i = 0; i < 5; i++) expect((await call('POST', '/api/me/texts/confirm', { ...me, body: { player: 0, code: wrong } })).status).toBe(401);
      expect((await call('POST', '/api/me/texts/confirm', { ...me, body: { player: 0, code } })).status).toBe(409); // too many tries

      expect((await call('POST', '/api/me/texts/confirm-start', { ...me, body: { player: 0 } })).status).toBe(200);
      const ok = await call('POST', '/api/me/texts/confirm', { ...me, body: { player: 0, code: lastCode() } });
      expect(ok.body.confirmed).toEqual([true, false]);
      expect((await call('GET', '/api/me/texts', me)).body.confirmed).toEqual([true, false]);
      expect((await call('POST', '/api/me/texts/confirm-start', { ...me, body: { player: 0 } })).status).toBe(409); // already confirmed
      expect((await call('POST', '/api/me/texts/confirm-start', { ...asTeam('bbbb2222'), body: { player: 2 } })).status).toBe(400);
    } finally {
      delete process.env.SMS_ORIGINATION;
    }
  });

  it('30 days after the finals, phone numbers and other personal details are deleted, once', async () => {
    const { forgetAfterSeason, forgetAt } = await import('./retention.js');
    const traits = { why: 'win', energy: 'loud', experience: 'some', style: 'coach' };
    expect((await call('POST', '/api/waitlist', { body: { name: 'Jo', phone: '2025550199', pin: '4826', traits, wants: 'anyone' } })).status).toBe(201);
    fake.table.put({ PK: 'PUSH#sfi-s1', SK: 'team:aaaa1111#x', endpoint: 'https://push.example/x' });
    const league = (await loadLeagueState())!.league;
    const due = forgetAt(league)!;
    expect(new Date(due).toISOString().slice(0, 10)).toBe(new Date(Date.parse(`${league.weeks.find((w) => w.week === 9)!.date}T12:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10));

    expect(await forgetAfterSeason(due - 60_000)).toEqual({ skipped: 'not yet' });
    expect(fake.table.get(L, 'TEAM#aaaa1111#PRIVATE')!.phone1).toBe('2025550101');
    const done = await forgetAfterSeason(due + 60_000);
    expect(done).toMatchObject({ teams: 1 });
    const priv = fake.table.get(L, 'TEAM#aaaa1111#PRIVATE')!;
    expect([priv.phone1, priv.phone2, priv.pinHash]).toEqual([undefined, undefined, 'x']); // the PIN stays: teams can still look back
    expect(fake.table.all(L).filter((i) => /^(WAITLIST#.*#PRIVATE|SOLOPHONE#)/.test(String(i.SK)))).toHaveLength(0);
    expect(fake.table.all('PUSH#sfi-s1')).toHaveLength(0);
    expect(JSON.stringify(fake.table.all(L).filter((i) => i.SK !== 'STATE'))).not.toMatch(/20255501/);
    expect((await loadLeagueState())!.league.teams.map((t) => t.teamName)).toContain('Left & Right'); // the season record stays
    expect(await forgetAfterSeason(due + 120_000)).toEqual({ skipped: 'already done' });
  });

  it('score changes and team changes need a fresh authenticator code, every time', async () => {
    const plain = await asAdminNoCode();
    await act('openNight', { by: 'admin' }, plain); // running the night needs no code
    expect((await act('withdrawTeam', { teamId: 'bbbb2222', reason: 'moved away' }, plain)).status).toBe(428);
    const withCode = (code: string) => ({ headers: { ...plain.headers, 'x-admin-code': code } });
    expect((await act('withdrawTeam', { teamId: 'bbbb2222', reason: 'moved away' }, withCode('000000'))).status).toBe(428);
    const code = freshCode();
    expect((await act('withdrawTeam', { teamId: 'bbbb2222', reason: 'moved away' }, withCode(code))).status).toBe(200);
    // The same code can't be used again.
    expect((await call('POST', '/api/admin/teams/aaaa1111/reset-pin', withCode(code))).status).toBe(428);
    expect((await call('POST', '/api/admin/teams/aaaa1111/reset-pin', plain)).status).toBe(428);
    expect((await call('POST', '/api/admin/teams/aaaa1111/rename', { ...plain, body: { teamName: 'New Name', reason: 'asked' } })).status).toBe(428);
    expect((await loadLeagueState())!.league.teams.find((t) => t.teamId === 'aaaa1111')!.teamName).toBe('Left & Right');
  });

  it('a log-in lasts a week, then the team types its PIN again', async () => {
    vi.setSystemTime(new Date('2026-11-05T23:00:00.000Z'));
    const phone = asTeam('aaaa1111');
    vi.setSystemTime(new Date('2026-11-12T22:59:00.000Z')); // a minute short of a week
    expect((await call('GET', '/api/league', phone)).status).toBe(200);
    vi.setSystemTime(new Date('2026-11-12T23:01:00.000Z'));
    expect((await call('GET', '/api/league', phone)).status).toBe(401);
  });

  it("an admin's Reset PIN signs out every phone the team was logged in on", async () => {
    vi.setSystemTime(new Date('2026-11-05T23:00:00.000Z'));
    const oldPhone = asTeam('aaaa1111');
    vi.setSystemTime(new Date('2026-11-05T23:20:00.000Z'));
    expect((await call('GET', '/api/league', oldPhone)).body.league.myTeamId).toBe('aaaa1111');
    expect((await call('POST', '/api/admin/teams/aaaa1111/reset-pin', await asAdmin())).status).toBe(200);
    vi.setSystemTime(new Date('2026-11-05T23:21:00.000Z'));
    expect((await call('GET', '/api/league', oldPhone)).status).toBe(401);
    expect((await act('requestCheckIn', undefined, oldPhone)).status).toBe(401);
    expect((await call('POST', '/api/me/pin', { ...oldPhone, body: { currentPin: '0000', newPin: '5830' } })).status).toBe(401);
    expect((await call('GET', '/api/league', asTeam('aaaa1111'))).status).toBe(200); // a fresh log-in works
    expect((await call('GET', '/api/league', asTeam('bbbb2222'))).status).toBe(200); // other teams untouched
  });

  it('a team renames itself any time; the rename goes in the league log and the name stays unique', async () => {
    const before = (await loadLeagueState())!.league;
    const other = before.teams.find((t) => t.teamId === 'bbbb2222')!.teamName;
    const rename = (teamName: string) => call('POST', '/api/me/name', { ...asTeam('aaaa1111'), body: { teamName } });
    expect((await rename(other)).status).toBe(409);
    expect((await rename('Tilt Kings')).status).toBe(200);
    const after = (await loadLeagueState())!.league;
    expect(after.teams.find((t) => t.teamId === 'aaaa1111')!.teamName).toBe('Tilt Kings');
    expect(after.log[0]!.action).toMatch(/renamed their team to Tilt Kings/);
  });

  it('takes a score only from a team whose turn it is on that machine (sign up, start, play, post)', async () => {
    const admin = await asAdmin();
    await act('openNight', { by: 'admin' }, admin);
    await act('checkIn', 'aaaa1111', admin);
    const base = 'leagues/sfi-s1/scores/2026-11-05/aaaa1111-0f8fad5b-d9cb-469f-a165-70867728950e';
    fake.bucket.objects.set(`${base}.jpg`, new Uint8Array(10));
    const body = { machineId: 'godzilla', score: 1000, photoKey: `${base}.jpg`, thumbKey: `${base}-thumb.jpg` };
    const post = () => call('POST', '/api/scores', { ...asTeam('aaaa1111'), body });
    expect((await post()).status).toBe(409); // not in line
    await act('joinLine', { machineId: 'godzilla', notify: false }, asTeam('aaaa1111'));
    expect((await post()).status).toBe(409); // in line, but hasn't started
    await act('startTurn', 'aaaa1111', asTeam('aaaa1111'));
    expect((await post()).status).toBe(201);
    const x = (await loadLeagueState())!.league.scores.find((y) => y.teamId === 'aaaa1111')!;
    expect(x.playMs).toBeGreaterThanOrEqual(0); // the game clock, from We started to the score
    expect((await loadLeagueState())!.league.lines.find((l) => l.machineId === 'godzilla')!.teamIds).not.toContain('aaaa1111'); // off the line
    // The log has the whole game (Nov 5): in line, started, finished with its time.
    const log = (await loadLeagueState())!.league.log.map((e) => `${e.kind}: ${e.action}`);
    expect(log.some((a) => /^line: .* got in line for Godzilla$/.test(a))).toBe(true);
    expect(log.some((a) => /^line: .* started a game on Godzilla$/.test(a))).toBe(true);
    expect(log.some((a) => /^score: .* submitted a score on Godzilla after a \d+-minute game$/.test(a))).toBe(true);
  });

  it('a score sent again (a phone that lost signal before it heard back) goes in once', async () => {
    const admin = await asAdmin();
    await act('openNight', { by: 'admin' }, admin);
    await act('checkIn', 'aaaa1111', admin);
    const base = 'leagues/sfi-s1/scores/2026-11-05/aaaa1111-0f8fad5b-d9cb-469f-a165-70867728950e';
    fake.bucket.objects.set(`${base}.jpg`, new Uint8Array(10));
    await act('joinLine', { machineId: 'godzilla', notify: false }, asTeam('aaaa1111'));
    await act('startTurn', 'aaaa1111', asTeam('aaaa1111'));
    const body = { machineId: 'godzilla', score: 1000, photoKey: `${base}.jpg`, thumbKey: `${base}-thumb.jpg` };
    expect((await call('POST', '/api/scores', { ...asTeam('aaaa1111'), body })).status).toBe(201);
    expect((await call('POST', '/api/scores', { ...asTeam('aaaa1111'), body })).status).toBe(201);
    expect((await loadLeagueState())!.league.scores.filter((x) => x.teamId === 'aaaa1111')).toHaveLength(1);
  });

  it('refuses a score photo that is not exactly the one uploaded for this team tonight, and oversized requests', async () => {
    const admin = await asAdmin();
    await act('openNight', { by: 'admin' }, admin);
    await act('checkIn', 'aaaa1111', admin);
    const uuid = '0f8fad5b-d9cb-469f-a165-70867728950e';
    const base = 'leagues/sfi-s1/scores/2026-11-05/aaaa1111-';
    fake.bucket.objects.set(`${base}${uuid}.jpg`, new Uint8Array(10));
    await act('joinLine', { machineId: 'godzilla', notify: false }, asTeam('aaaa1111'));
    await act('startTurn', 'aaaa1111', asTeam('aaaa1111'));
    const post = (photoKey: string, thumbKey: string) => call('POST', '/api/scores', { ...asTeam('aaaa1111'), body: { machineId: 'godzilla', score: 1000, photoKey, thumbKey } });
    expect((await post(`${base}../../../teams/x.jpg`, `${base}${uuid}-thumb.jpg`)).status).toBe(400);
    expect((await post(`${base}${uuid}.jpg`, `leagues/sfi-s1/scores/2026-11-05/bbbb2222-${uuid}-thumb.jpg`)).status).toBe(400);
    expect((await post(`${base}${uuid}.jpg`, `${base}${uuid}-thumb.jpg`)).status).toBe(201);
    expect((await call('POST', '/api/login', { body: { teamName: 'x'.repeat(40_000), pin: '1234' } })).status).toBe(413);
  });

  it('caps texts per phone per day', async () => {
    const { take, LIMITS } = await import('./limits.js');
    for (let i = 0; i < 3; i++) expect(await take('textsPerPhone', '+12025550101', LIMITS.textsPerPhone)).toBe(true);
    expect(await take('textsPerPhone', '+12025550101', LIMITS.textsPerPhone)).toBe(false);
    expect(await take('textsPerPhone', '+12025550102', LIMITS.textsPerPhone)).toBe(true);
  });

  it('backs the table up before Start over', async () => {
    fake.table.put({ PK: 'ADMIN#sfi-s1', SK: 'ADMIN#owner', type: 'admin', name: 'Owner', passHash: hashPassword('correct horse battery'), tokenVersion: 1, owner: true, createdAt: '2026-10-06T00:00:00.000Z', totp: testTotp() });
    fake.table.backups.length = 0;
    expect((await call('POST', '/api/admin/league/start-over', { ...(await asAdmin('Owner')), body: { confirm: 'START OVER', password: 'correct horse battery' } })).status).toBe(200);
    expect(fake.table.backups).toHaveLength(1);
    expect(fake.table.backups[0]).toMatch(/^test-before-start-over-Owner-/);
  });

  it('refuses changes once the league record is near its size limit', async () => {
    const { randomBytes } = await import('node:crypto');
    const state = (await loadLeagueState())!.league;
    state.log = Array.from({ length: 4000 }, (_, i) => ({ id: `x${i}`, at: state.now, kind: 'league' as const, action: randomBytes(120).toString('base64') }));
    fake.table.items.delete(`${L}|STATE`);
    await createLeagueState(state, 'test');
    expect((await act('postMessage', 'hello', await asAdmin())).status).toBe(503);
  });
});

describe('moderation', () => {
  it('refuses unkind names at sign-up and on the waitlist', async () => {
    const traits = { why: 'win', energy: 'loud', experience: 'some', style: 'coach' };
    const res = await call('POST', '/api/waitlist', { body: { name: 'f4ggot', phone: '2025550177', pin: '4826', traits, wants: 'anyone' } });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/isn't allowed/);
  });

  it('an admin renames a team (the old name is free again) and takes photos down; a team reports a photo', async () => {
    const admin = await asAdmin();
    expect((await call('POST', '/api/admin/teams/aaaa1111/rename', { ...admin, body: { teamName: 'Left Right Left', reason: 'asked' } })).status).toBe(200);
    expect((await call('POST', '/api/admin/teams/aaaa1111/rename', { ...admin, body: { teamName: 'Tilt Me Tender', reason: 'oops' } })).status).toBe(409);
    expect((await call('POST', '/api/admin/teams/aaaa1111/rename', asTeam('aaaa1111'))).status).toBe(401);
    const l = (await loadLeagueState())!.league;
    expect(l.teams.find((t) => t.teamId === 'aaaa1111')!.teamName).toBe('Left Right Left');
    expect(fake.table.get(L, 'TEAMNAME#left & right')).toBeUndefined();

    // A score with a photo, reported by another team, then taken down.
    await act('openNight', { by: 'admin' }, admin);
    await act('checkIn', 'aaaa1111', admin);
    const uuid = '0f8fad5b-d9cb-469f-a165-70867728950e';
    const base = 'leagues/sfi-s1/scores/2026-11-05/aaaa1111-';
    fake.bucket.objects.set(`${base}${uuid}.jpg`, new Uint8Array(10));
    await act('joinLine', { machineId: 'godzilla', notify: false }, asTeam('aaaa1111'));
    await act('startTurn', 'aaaa1111', asTeam('aaaa1111'));
    await call('POST', '/api/scores', { ...asTeam('aaaa1111'), body: { machineId: 'godzilla', score: 1000, photoKey: `${base}${uuid}.jpg`, thumbKey: `${base}${uuid}-thumb.jpg` } });
    const scoreId = (await loadLeagueState())!.league.scores.at(-1)!.scoreId;
    expect((await act('reportScorePhoto', scoreId, asTeam('bbbb2222'))).status).toBe(200);
    expect((await act('reportScorePhoto', scoreId, asTeam('bbbb2222'))).status).toBe(409); // once per team
    const seenByTeam = (await call('GET', '/api/league', asTeam('aaaa1111'))).body.league.scores.at(-1);
    expect(seenByTeam.reportedBy).toBeUndefined(); // nobody but admins learns who reported
    expect((await call('GET', '/api/league', admin)).body.league.scores.at(-1).reportedBy).toEqual(['bbbb2222']);
    expect((await act('hideScorePhoto', { scoreId, reason: 'not a score' }, admin)).status).toBe(200);
    const visitor = (await call('GET', '/api/league', asTeam('bbbb2222'))).body.league.scores.at(-1);
    expect([visitor.photo, visitor.thumb, visitor.photoSource]).toEqual([undefined, undefined, 'none']);
    expect((await call('GET', '/api/league', admin)).body.league.scores.at(-1).photo).toContain(uuid);
  });
});
