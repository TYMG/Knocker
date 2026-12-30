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
const pushes = vi.hoisted(() => ({ sent: [] as { endpoint: string; title: string }[] }));
vi.mock('./webpush.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('./webpush.js')>();
  return { ...real, pushOn: () => true, sendPush: async (sub: { endpoint: string }, msg: { title: string }) => { pushes.sent.push({ endpoint: sub.endpoint, title: msg.title }); return 'sent' as const; } };
});
vi.mock('./textsender.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('./textsender.js')>();
  return { ...real, sendText: async (to: string, body: string) => { sms.texts.push({ to, body }); } };
});

const { handler } = await import('./index.js');
const { issueToken, issueAdminToken, hashPassword } = await import('./auth.js');
const { testTotp, testCode } = await import('./testing/twoStep.js');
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
  fake.table.put({ PK: 'ADMIN#sfi-s1', SK: 'ADMIN#matt', type: 'admin', name: 'Matt', passHash: hashPassword('correct horse battery'), tokenVersion: 1, createdAt: '2026-10-06T00:00:00.000Z', totp: testTotp() });
});
function asAdmin() {
  const headers: Record<string, string> = { 'x-admin-token': issueAdminToken('Matt', 'sfi-s1', 1) };
  Object.defineProperty(headers, 'x-admin-code', { enumerable: true, get: () => { const item = fake.table.get('ADMIN#sfi-s1', 'ADMIN#matt'); if (item) delete item.totpStep; return testCode(); } });
  return { headers };
}
afterEach(() => { vi.useRealTimers(); delete process.env.SMS_ORIGINATION; });

describe('player accounts', () => {
  it('makes an account with a good password, one per phone, and never sends the phone back', async () => {
    expect((await make('Riley', '2025550101', 'password1')).status).toBe(400); // too short
    expect((await make('Riley', '2025550101', 'Password123456!')).body.error).toMatch(/most-guessed/);
    expect((await make('Riley', '2025550101', 'my 2025550101 phone')).body.error).toMatch(/phone number/);
    const ok = await make('Riley', '(202) 555-0101');
    expect(ok.status).toBe(201);
    expect(ok.body.player).toEqual({ playerId: expect.stringMatching(/^pl-/), name: 'Riley', private: false });
    expect(JSON.stringify(ok.body)).not.toMatch(/555\D{0,2}01\d\d/);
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
    const made = await make('Riley', '2025550101');
    delete process.env.SMS_ORIGINATION; // the league can't text yet: the same answer for every number
    expect((await call('POST', '/api/players/reset/start', { body: { phone: '2025550101' } })).body).toEqual({ ok: true, textsOff: true });
    expect((await call('POST', '/api/players/reset/start', { body: { phone: '2025559999' } })).body).toEqual({ ok: true, textsOff: true });
    process.env.SMS_ORIGINATION = '+18555550100';
    const old = made.body.playerToken;
    expect((await call('POST', '/api/players/reset/start', { body: { phone: '2025559999' } })).body).toEqual({ ok: true }); // no account: same answer, no text
    expect(sms.texts).toHaveLength(0);
    await call('POST', '/api/players/reset/start', { body: { phone: '2025550101' } });
    expect(sms.texts[0]!.body).toContain('password reset code');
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
    // Morgan's phone has notifications on (as her player account): she hears about the invite.
    const phone = { endpoint: 'https://fcm.googleapis.com/fcm/send/morgan-phone', keys: { p256dh: Buffer.alloc(65, 4).toString('base64url'), auth: Buffer.alloc(16, 1).toString('base64url') } };
    expect((await call('POST', '/api/push/subscribe', { ...asPlayer(morgan.playerToken), body: phone })).status).toBe(200);
    pushes.sent.length = 0;
    const sent = await start(riley.playerToken, { invite: '202-555-0102' });
    expect(pushes.sent).toEqual([{ endpoint: phone.endpoint, title: 'Team invite' }]);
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
    // Morgan's phone now hears the team's news too.
    expect((fake.table.get('PUSH#sfi-s1', `team:${team.teamId}`) as { subs: { endpoint: string }[] }).subs.map((x) => x.endpoint)).toEqual([phone.endpoint]);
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

  it('admins list players, reset a password once, remove an account and link a team-only seat', async () => {
    const riley = (await make('Riley', '2025550101')).body;
    const jada = (await make('Jada', '2025550109')).body;
    await applyAction({ kind: 'league' }, { type: 'signUp', payload: { teamName: 'Left & Right', players: [{ name: 'Riley', pronouns: '' }, { name: 'Morgan', pronouns: '' }], phone1: '', phone2: '', texts: [false, false], playerIds: [riley.player.playerId, null], profiles: [{ playerId: riley.player.playerId, name: 'Riley' }] } });
    expect((await call('GET', '/api/admin/players', asPlayer(riley.playerToken))).status).toBe(401);
    const list = await call('GET', '/api/admin/players', asAdmin());
    expect(list.body.players.map((p: { name: string; team?: { teamName: string } }) => [p.name, p.team?.teamName ?? ''])).toEqual([['Jada', ''], ['Riley', 'Left & Right']]);
    // The phones made above, in any format. Not a bare 555: random player IDs can contain that.
    expect(JSON.stringify(list.body)).not.toMatch(/555\D{0,2}01\d\d/);

    // A temporary password, shown once; the old log-in stops; the player must pick their own.
    expect((await call('POST', `/api/admin/players/${riley.player.playerId}/reset-password`, { headers: { 'x-admin-token': issueAdminToken('Matt', 'sfi-s1', 1) } })).status).toBe(428); // needs a fresh code
    const reset = await call('POST', `/api/admin/players/${riley.player.playerId}/reset-password`, asAdmin());
    expect(reset.body.password).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
    expect((await call('GET', '/api/players/me', asPlayer(riley.playerToken))).status).toBe(401);
    const back = await call('POST', '/api/players/login', { body: { phone: '2025550101', password: reset.body.password } });
    expect(back.body.player.mustChange).toBe(true);
    const own = await call('POST', '/api/players/me/password', { ...asPlayer(back.body.playerToken), body: { current: reset.body.password, password: 'my own new password' } });
    expect(own.body.player.mustChange).toBeUndefined();

    // Link Morgan's team-only seat to Jada's account (she is the same person, say).
    const teamId = (await (await import('./leagueStore.js')).loadLeagueState())!.league.teams[0]!.teamId;
    expect((await call('POST', `/api/admin/teams/${teamId}/link-seat`, { ...asAdmin(), body: { seat: 0, playerId: jada.player.playerId } })).status).toBe(409); // Riley's seat
    expect((await call('POST', `/api/admin/teams/${teamId}/link-seat`, { ...asAdmin(), body: { seat: 1, playerId: jada.player.playerId } })).status).toBe(200);
    let team = (await (await import('./leagueStore.js')).loadLeagueState())!.league.teams[0]!;
    expect(team.playerIds).toEqual([riley.player.playerId, jada.player.playerId]);
    expect(team.players).toEqual(['Riley', 'Jada']);

    // Remove an account: needs a reason; the seat goes back to team only.
    expect((await call('POST', `/api/admin/players/${jada.player.playerId}/remove`, { ...asAdmin(), body: {} })).status).toBe(400);
    expect((await call('POST', `/api/admin/players/${jada.player.playerId}/remove`, { ...asAdmin(), body: { reason: 'Duplicate account' } })).status).toBe(200);
    team = (await (await import('./leagueStore.js')).loadLeagueState())!.league.teams[0]!;
    expect(team.playerIds).toEqual([riley.player.playerId, null]);
    expect((await call('POST', '/api/players/login', { body: { phone: '2025550109', password: 'flippers on the left side' } })).status).toBe(401);
  });

  it('a player joins the waitlist with their account, and the team made from it carries the account', async () => {
    const jada = (await make('Jada', '2025550111')).body;
    const join = (who: { headers: Record<string, string> }, body: Record<string, unknown>) => call('POST', '/api/waitlist', { ...who, body: { traits: { why: 'both', energy: 'chill', experience: 'new', style: 'cheer' }, wants: 'anyone', ...body } });
    const a = await join(asPlayer(jada.playerToken), {});
    expect(a.status).toBe(201);
    expect((await join(asPlayer(jada.playerToken), {})).status).toBe(409); // once
    const b = await join({ headers: {} }, { name: 'Kai', phone: '2025550112', pin: '4821' }); // the old way: no account
    expect(b.status).toBe(201);
    let league = (await (await import('./leagueStore.js')).loadLeagueState())!.league;
    expect(league.waitlist.map((w) => [w.name, w.playerId ?? null])).toEqual([['Jada', jada.player.playerId], ['Kai', null]]);
    // The league puts the player's phone on the solo record (for texts), never in the league.
    expect(JSON.stringify(league)).not.toContain('2025550111');
    await applyAction({ kind: 'league' }, { type: 'pairWaitlist', payload: { ids: [league.waitlist[0]!.id, league.waitlist[1]!.id] } });
    league = (await (await import('./leagueStore.js')).loadLeagueState())!.league;
    const team = league.teams.at(-1)!;
    expect(team.playerIds).toEqual([jada.player.playerId, null]);
    expect(league.players?.some((p) => p.playerId === jada.player.playerId)).toBe(true);
  });
});

describe('last call (Nov 5)', () => {
  it("15 minutes before close, pushes once to checked-in teams that haven't posted a game", async () => {
    const { sendLastCall } = await import('./push.js');
    fake.table.items.clear();
    const league = newLeague({ firstNight: '2026-11-05', opensAt: '19:00', closesAt: '21:00', machines: [{ machineId: 'godzilla', name: 'Godzilla' }] }, '2026-11-01T12:00:00.000Z');
    const team = (teamId: string) => ({ teamId, teamName: teamId, status: 'approved', players: ['A', 'B'], photo: '', firstWeek: 1 }) as any;
    league.teams.push(team('idle'), team('played'), team('away'));
    league.weeks[0]!.state = 'open';
    league.checkIns = { idle: '2026-11-06T00:10:00.000Z', played: '2026-11-06T00:10:00.000Z' };
    league.scores.push({ scoreId: 's1', week: 1, teamId: 'played', machineId: 'godzilla', score: 1000, at: '2026-11-06T00:30:00.000Z', enteredBy: 'team', photoSource: 'camera', check: 'unchecked', status: 'active', history: [] });
    await createLeagueState(league, 'test');
    const sub = (id: string) => fake.table.put({ PK: 'PUSH#sfi-s1', SK: `team:${id}`, type: 'push', subs: [{ endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, p256dh: 'x', auth: 'y', at: '' }] });
    ['idle', 'played', 'away'].forEach(sub);
    pushes.sent.length = 0;
    expect((await sendLastCall(new Date('2026-11-06T01:30:00.000Z'))).skipped).toBe('not time yet'); // 30 minutes left
    expect((await sendLastCall(new Date('2026-11-06T01:47:00.000Z'))).teams).toBe(1); // 13 minutes left
    expect(pushes.sent).toEqual([{ endpoint: 'https://fcm.googleapis.com/fcm/send/idle', title: '13 minutes left tonight' }]);
    expect((await sendLastCall(new Date('2026-11-06T01:52:00.000Z'))).skipped).toBe('already sent tonight');
  });
});

describe('machine downtime (Nov 5)', () => {
  it('a machine down for half the night in one go is pulled by the league clock; shorter outages are not', async () => {
    const { runLeagueClock } = await import('./leagueClock.js');
    const { loadLeagueState } = await import('./leagueStore.js');
    vi.setSystemTime(new Date('2026-11-06T00:30:00.000Z')); // 7:30 PM: the night (7 to 9) is open
    await applyAction({ kind: 'league' }, { type: 'openNight' });
    await applyAction({ kind: 'league' }, { type: 'setMachineInPlay', payload: { week: 1, machineId: 'godzilla', inPlay: false, reason: 'stuck ball' } });
    let week = (await loadLeagueState())!.league.weeks[0]!;
    expect(week.down?.godzilla?.[0]?.to).toBeUndefined(); // down now
    expect(week.out.godzilla).toBeUndefined(); // but not pulled: its scores still count
    vi.setSystemTime(new Date('2026-11-06T01:20:00.000Z')); // 50 minutes down
    await runLeagueClock();
    expect((await loadLeagueState())!.league.weeks[0]!.out.godzilla).toBeUndefined();
    vi.setSystemTime(new Date('2026-11-06T01:31:00.000Z')); // 61 minutes: over half of 120
    await runLeagueClock();
    week = (await loadLeagueState())!.league.weeks[0]!;
    expect(week.out.godzilla?.reason).toMatch(/half the night/);
  });
});
