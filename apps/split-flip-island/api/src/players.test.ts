// Player accounts (Nov 4): phone and password, a texted code for a forgotten password, careers.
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
  return { ...real, ddb: { send: fake.table.send }, s3: { send: fake.bucket.send }, queryAll: async (input: { ExpressionAttributeValues: Record<string, string> }) => fake.table.all(input.ExpressionAttributeValues[':pk']) };
});
const sms = vi.hoisted(() => ({ texts: [] as { to: string; body: string }[] }));
vi.mock('./textsender.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('./textsender.js')>();
  return { ...real, sendText: async (to: string, body: string) => { sms.texts.push({ to, body }); } };
});

const { handler } = await import('./index.js');
const { issueToken } = await import('./auth.js');
const { createLeagueState, applyAction } = await import('./leagueStore.js');
const { newLeague } = await import('../../shared/league/new.js');

let n = 0;
async function call(method: string, path: string, opts: { body?: unknown; headers?: Record<string, string> } = {}) {
  const event = {
    rawPath: path, headers: { 'x-origin-verify': 'test-origin-secret', 'x-viewer-ip': `10.1.0.${++n}`, ...opts.headers },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body), requestContext: { http: { method } }
  } as unknown as APIGatewayProxyEventV2;
  const out = (await handler(event)) as APIGatewayProxyStructuredResultV2;
  return { status: out.statusCode!, body: JSON.parse(out.body as string) as Record<string, any> };
}
const asPlayer = (token: string) => ({ headers: { 'x-player-token': token } });
const make = (name: string, phone: string, password = 'flippers on the left side') => call('POST', '/api/players', { body: { name, phone, password } });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-05T23:20:00.000Z'));
  fake.table.items.clear();
  sms.texts.length = 0;
  const league = newLeague({ firstNight: '2026-11-05', opensAt: '19:00', closesAt: '21:00', machines: [{ machineId: 'godzilla', name: 'Godzilla' }] }, '2026-11-01T12:00:00.000Z');
  await createLeagueState(league, 'test');
});
afterEach(() => { vi.useRealTimers(); delete process.env.SMS_ORIGINATION; });

describe('player accounts', () => {
  it('makes an account with a good password, one per phone, and never sends the phone back', async () => {
    expect((await make('Riley', '2025550101', 'password1')).status).toBe(400); // too short
    expect((await make('Riley', '2025550101', 'Password123456!')).body.error).toMatch(/most-guessed/);
    expect((await make('Riley', '2025550101', 'my 2025550101 phone')).body.error).toMatch(/phone number/);
    const ok = await make('Riley', '(202) 555-0101');
    expect(ok.status).toBe(201);
    expect(ok.body.player).toEqual({ playerId: expect.stringMatching(/^pl-/), name: 'Riley', private: false });
    expect(JSON.stringify(ok.body)).not.toContain('555');
    expect((await make('Someone', '2025550101')).status).toBe(409);
    // Nothing stored shows the phone in the clear.
    expect(JSON.stringify([...fake.table.items.values()])).not.toContain('2025550101');
  });

  it('logs in with phone and password, counting wrong tries, and logs in as the team too', async () => {
    const made = await make('Riley', '2025550101');
    const id = made.body.player.playerId;
    expect((await call('POST', '/api/players/login', { body: { phone: '2025550101', password: 'wrong wrong wrong' } })).status).toBe(401);
    const login = await call('POST', '/api/players/login', { body: { phone: '202-555-0101', password: 'flippers on the left side' } });
    expect(login.status).toBe(200);
    expect(login.body.team).toBeUndefined();
    // On a team: the log-in brings the team's token.
    await applyAction({ kind: 'league' }, { type: 'signUp', payload: { teamName: 'Left & Right', players: [{ name: 'Riley', pronouns: '' }, { name: 'Morgan', pronouns: '' }], phone1: '', phone2: '', texts: [false, false], playerIds: [id, null], profiles: [{ playerId: id, name: 'Riley' }] } });
    const again = await call('POST', '/api/players/login', { body: { phone: '2025550101', password: 'flippers on the left side' } });
    expect(again.body.team.team.teamName).toBe('Left & Right');
    expect((await call('GET', '/api/players/me', asPlayer(again.body.playerToken))).body.player.name).toBe('Riley');
  });

  it('resets a forgotten password with a texted code, and old log-ins stop working', async () => {
    process.env.SMS_ORIGINATION = '+18555550100';
    const made = await make('Riley', '2025550101');
    const old = made.body.playerToken;
    expect((await call('POST', '/api/players/reset/start', { body: { phone: '2025559999' } })).body).toEqual({ ok: true }); // no account: same answer, no text
    expect(sms.texts).toHaveLength(0);
    await call('POST', '/api/players/reset/start', { body: { phone: '2025550101' } });
    const code = sms.texts[0]!.body.match(/\d{6}/)![0];
    expect((await call('POST', '/api/players/reset', { body: { phone: '2025550101', code: '000000', password: 'a brand new password' } })).status).toBe(401);
    const reset = await call('POST', '/api/players/reset', { body: { phone: '2025550101', code, password: 'a brand new password' } });
    expect(reset.status).toBe(200);
    expect((await call('GET', '/api/players/me', asPlayer(old))).status).toBe(401);
    expect((await call('POST', '/api/players/login', { body: { phone: '2025550101', password: 'a brand new password' } })).status).toBe(200);
  });

  it('shows a career to league members, hides a private one, and deletes an account for good', async () => {
    const riley = await make('Riley', '2025550101');
    const id = riley.body.player.playerId;
    await applyAction({ kind: 'league' }, { type: 'signUp', payload: { teamName: 'Left & Right', players: [{ name: 'Riley', pronouns: '' }, { name: 'Morgan', pronouns: '' }], phone1: '', phone2: '', texts: [false, false], playerIds: [id, null], profiles: [{ playerId: id, name: 'Riley' }] } });
    await applyAction({ kind: 'league' }, { type: 'signUp', payload: { teamName: 'Flip City', players: [{ name: 'Nico', pronouns: '' }, { name: 'Tess', pronouns: '' }], phone1: '', phone2: '', texts: [false, false] } });
    const state = await (await import('./leagueStore.js')).loadLeagueState();
    const teams = state!.league.teams;
    await applyAction({ kind: 'league' }, { type: 'approveTeam', payload: teams[0]!.teamId }).catch(() => undefined);
    await applyAction({ kind: 'league' }, { type: 'approveTeam', payload: teams[1]!.teamId }).catch(() => undefined);
    const flip = { headers: { 'x-team-token': issueToken(teams[1]!.teamId, 'sfi-s1') } };
    expect((await call('GET', `/api/players/${id}`)).status).toBe(403); // a visitor
    const seen = await call('GET', `/api/players/${id}`, flip);
    expect(seen.status).toBe(200);
    expect(seen.body.seasons[0]).toMatchObject({ teamName: 'Left & Right', partner: 'Morgan', current: true });
    await call('POST', '/api/players/me', { ...asPlayer(riley.body.playerToken), body: { private: true } });
    expect((await call('GET', `/api/players/${id}`, flip)).status).toBe(403);
    expect((await call('GET', `/api/players/${id}`, asPlayer(riley.body.playerToken))).status).toBe(200);
    expect((await call('POST', '/api/players/me/delete', { ...asPlayer(riley.body.playerToken), body: { password: 'nope nope nope' } })).status).toBe(401);
    expect((await call('POST', '/api/players/me/delete', { ...asPlayer(riley.body.playerToken), body: { password: 'flippers on the left side' } })).body).toEqual({ ok: true });
    expect((await call('GET', `/api/players/${id}`, flip)).status).toBe(404);
    const after = (await (await import('./leagueStore.js')).loadLeagueState())!.league;
    expect(after.teams[0]!.playerIds).toEqual([null, null]);
    expect(after.players ?? []).toEqual([]);
    expect((await make('Riley again', '2025550101')).status).toBe(201); // the phone is free again
  });

  it('starts a team: an invited partner says yes, or a partner joins as team only', async () => {
    const photo = () => { const k = `leagues/sfi-s1/pending/${crypto.randomUUID()}.jpg`; fake.bucket.objects.set(k, new Uint8Array([0xff, 0xd8, 0xff])); return k; };
    const riley = (await make('Riley', '2025550101')).body;
    const morgan = (await make('Morgan', '2025550102')).body;
    const start = (who: string, partner: unknown, teamName = 'Left & Right') => call('POST', '/api/players/team', { ...asPlayer(who), body: { teamName, photoKey: photo(), pin: '4821', partner } });
    expect((await start(riley.playerToken, { invite: '2025559999' })).status).toBe(404); // no account there
    const sent = await start(riley.playerToken, { invite: '202-555-0102' });
    expect(sent.body.invited).toMatchObject({ teamName: 'Left & Right', from: 'Riley', to: 'Morgan' });
    expect((await start(riley.playerToken, { invite: '2025550102' })).status).toBe(409); // one invite at a time
    const invites = await call('GET', '/api/players/invites', asPlayer(morgan.playerToken));
    expect(invites.body.received).toHaveLength(1);
    const yes = await call('POST', '/api/players/invites/answer', { ...asPlayer(morgan.playerToken), body: { inviteId: invites.body.received[0].inviteId, accept: true } });
    expect(yes.status).toBe(200);
    expect(yes.body.team).toMatchObject({ teamName: 'Left & Right', status: 'pending' });
    const league = (await (await import('./leagueStore.js')).loadLeagueState())!.league;
    const team = league.teams.find((t) => t.teamName === 'Left & Right')!;
    expect(team.playerIds).toEqual([riley.player.playerId, morgan.player.playerId]);
    expect(league.players!.map((p) => p.name).sort()).toEqual(['Morgan', 'Riley']);
    const priv = fake.table.get('LEAGUE#sfi-s1', `TEAM#${team.teamId}#PRIVATE`) as Record<string, string>;
    expect([priv.phone1, priv.phone2]).toEqual(['2025550101', '2025550102']); // the team's phones, for texts

    // Team only: made at once, the partner without an account.
    const dee = (await make('Dee', '2025550103')).body;
    const made = await start(dee.playerToken, { teamOnly: { name: 'Marcus', phone: '2025550104' } }, 'Outlane Lovers');
    expect(made.status).toBe(201);
    const ol = (await (await import('./leagueStore.js')).loadLeagueState())!.league.teams.find((t) => t.teamName === 'Outlane Lovers')!;
    expect(ol.playerIds).toEqual([dee.player.playerId, null]);
    expect((await start(dee.playerToken, { teamOnly: { name: 'Sam', phone: '2025550105' } }, 'Another')).status).toBe(409); // already on a team
  });
});
