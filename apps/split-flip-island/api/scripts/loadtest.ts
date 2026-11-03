// A rehearsal of a busy league night against the live site (Matt, Nov 3): test teams log in on
// two phones each, refresh like the app does, check in, join and leave lines, and post scores
// with photos, for 20 minutes. It reports how fast the server answered and any errors.
//
// Run it through ./scripts/loadtest.sh from the repo root, on a league night date (the night has
// to be able to open today), after:
//   ./scripts/league.sh demo        test teams, approved, sharing one PIN
// Options: --site https://split-flip-island.knckr.com  --teams 12  --minutes 20  --admin "Matt"
//
// It asks for the demo password, the admin password and the test teams' PIN at hidden prompts,
// and a code from your authenticator app. Nothing typed is saved or printed. The scores it posts
// go into the league like real ones: run "./scripts/league.sh clear" afterwards to wipe the demo.
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    site: { type: 'string', default: 'https://split-flip-island.knckr.com' },
    teams: { type: 'string', default: '12' },
    minutes: { type: 'string', default: '20' },
    admin: { type: 'string', default: 'Matt' }
  }
});
const SITE = values.site!.replace(/\/+$/, '');
const TEAMS = Math.min(Math.max(Number(values.teams) || 12, 1), 30);
const MINUTES = Math.min(Math.max(Number(values.minutes) || 20, 1), 120);

// A small but real JPEG (a 16 x 16 grey square), so uploads go through the same checks as a phone's.
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAAQABABAREA/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAA/AL+AD//Z',
  'base64'
);

// ---------- Prompts ----------

function askHidden(question: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) throw new Error('Run this in Terminal so passwords can be typed at a hidden prompt.');
  process.stdout.write(question);
  stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
  return new Promise((resolve) => {
    let value = '';
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\u0003') { stdin.setRawMode(false); process.stdout.write('\n'); process.exit(130); }
        if (ch === '\r' || ch === '\n') { stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData); process.stdout.write('\n'); return resolve(value); }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1); else if (ch >= ' ') value += ch;
      }
    };
    stdin.on('data', onData);
  });
}
async function ask(question: string) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(question);
  rl.close();
  return answer.trim();
}

// ---------- Talking to the site, and keeping score ----------

interface Stat { times: number[]; codes: Map<number, number> }
const stats = new Map<string, Stat>();
const errors: string[] = [];
let cookie = '';

function record(name: string, ms: number, status: number, error?: string) {
  const s: Stat = stats.get(name) ?? { times: [], codes: new Map() };
  s.times.push(ms);
  s.codes.set(status, (s.codes.get(status) ?? 0) + 1);
  stats.set(name, s);
  if (error && errors.length < 12) errors.push(`${name} ${status}: ${error}`);
}

async function api<T = any>(name: string, path: string, opts: { body?: unknown; token?: [string, string] } = {}): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = { cookie };
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.token) headers[opts.token[0]] = opts.token[1];
  const started = performance.now();
  try {
    const res = await fetch(`${SITE}${path}`, { method: opts.body === undefined ? 'GET' : 'POST', headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
    const data = await res.json().catch(() => ({})) as T & { error?: string };
    record(name, performance.now() - started, res.status, res.ok ? undefined : (data as { error?: string }).error);
    return { status: res.status, data };
  } catch (err) {
    record(name, performance.now() - started, 0, (err as Error).message);
    return { status: 0, data: {} as T };
  }
}

async function uploadTo(target: { url: string; fields: Record<string, string> }) {
  const form = new FormData();
  for (const [k, v] of Object.entries(target.fields)) form.append(k, v);
  form.append('file', new Blob([JPEG], { type: 'image/jpeg' }));
  const started = performance.now();
  const res = await fetch(target.url, { method: 'POST', body: form }).catch(() => null);
  record('photo upload (S3)', performance.now() - started, res?.status ?? 0, res && res.ok ? undefined : 'upload failed');
  return !!res?.ok;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const jitter = (base: number, spread: number) => base + Math.random() * spread;
const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0;

// ---------- The night ----------

async function main() {
  console.log(`Rehearsal against ${SITE}: ${TEAMS} test teams (2 phones each) for ${MINUTES} minutes.\n`);
  const password = await askHidden('Demo password (nothing shows as you type): ');
  const adminPassword = await askHidden(`Admin password for ${values.admin}: `);
  const pin = await askHidden("The test teams' PIN: ");

  // 1. Through the password page, like a browser.
  const gate = await fetch(`${SITE}/gate/enter`, { headers: { 'x-demo-pass': createHash('sha256').update(password).digest('hex') }, cache: 'no-store' });
  const set = gate.headers.getSetCookie?.() ?? [];
  if (!gate.ok || set.length === 0) throw new Error("The demo password didn't work.");
  cookie = set.map((c) => c.split(';')[0]).join('; ');

  // 2. The admin, both steps.
  let admin = await api<{ token?: string; needsCode?: boolean; error?: string }>('admin log-in', '/api/admin/login', { body: { name: values.admin, password: adminPassword } });
  if (admin.data.needsCode) {
    const code = await ask('Code from your authenticator app: ');
    admin = await api('admin log-in', '/api/admin/login', { body: { name: values.admin, password: adminPassword, code } });
  }
  if (!admin.data.token) throw new Error(`Admin log-in failed: ${admin.data.error ?? admin.status}`);
  const asAdmin: [string, string] = ['x-admin-token', admin.data.token];
  const act = (who: [string, string], type: string, payload: unknown, name = type) => api(name, '/api/league/action', { body: { type, payload }, token: who });

  // 3. The league: tonight's machines, the test teams, and the night open.
  let l = (await api<{ league: any }>('GET /api/league', '/api/league', { token: asAdmin })).data.league;
  if (!l) throw new Error('No league is set up. Run ./scripts/league.sh setup first.');
  let week = l.weeks.find((w: any) => w.state === 'open');
  if (!week) {
    await act(asAdmin, 'openNight', { by: 'admin' });
    l = (await api<{ league: any }>('GET /api/league', '/api/league', { token: asAdmin })).data.league;
    week = l.weeks.find((w: any) => w.state === 'open');
  }
  const readOnly = !week;
  if (readOnly) console.log("No league night can open today, so this runs the log-ins and refreshing only (no check-ins, lines or scores).\n");
  const machines: string[] = week ? week.machineIds.filter((id: string) => !week.out[id]) : [];
  const teams = l.teams.filter((t: any) => t.status === 'approved' && /^Test Team \d+$/.test(t.teamName)).slice(0, TEAMS);
  if (teams.length === 0) throw new Error('No test teams. Run ./scripts/league.sh demo first.');

  // 4. Each team logs in (one log-in, shared by both phones), says it's here, and the admin confirms.
  const tokens = new Map<string, [string, string]>();
  for (const t of teams) {
    const r = await api<{ token?: string }>('team log-in', '/api/login', { body: { teamName: t.teamName, pin } });
    if (r.data.token) tokens.set(t.teamId, ['x-team-token', r.data.token]);
  }
  console.log(`${tokens.size} of ${teams.length} test teams logged in.`);
  if (!readOnly) {
    for (const [teamId, token] of tokens) {
      if (l.checkIns?.[teamId]) continue;
      await act(token, 'requestCheckIn', {});
      await act(asAdmin, 'checkIn', teamId);
    }
    console.log('Checked them in. Playing the night...\n');
  }

  // 5. The night: phones refresh every ~10 seconds; teams play every minute or two.
  const end = Date.now() + MINUTES * 60_000;
  let scores = 0;
  const phone = async (token: [string, string]) => {
    while (Date.now() < end) { await api('GET /api/league', '/api/league', { token }); await sleep(jitter(9_000, 2_000)); }
  };
  const team = async (teamId: string, token: [string, string]) => {
    await sleep(jitter(0, 30_000));
    while (!readOnly && Date.now() < end) {
      const machineId = machines[Math.floor(Math.random() * machines.length)]!;
      if (Math.random() < 0.5) {
        await act(token, 'joinLine', { machineId, notify: false });
        await sleep(jitter(5_000, 10_000));
        const lines = (await api<{ league: any }>('GET /api/league', '/api/league', { token })).data.league?.lines ?? [];
        const line = lines.find((x: any) => x.machineId === machineId);
        if (line?.teamIds?.[0] === teamId) await act(token, 'startTurn', machineId);
        else await act(token, 'leaveLine', machineId);
      }
      await sleep(jitter(20_000, 40_000)); // playing a game
      const up = await api<{ photo: any; thumb: any }>('upload slot', '/api/uploads', { body: { purpose: 'score' }, token });
      if (up.data.photo && up.data.thumb && (await uploadTo(up.data.photo)) && (await uploadTo(up.data.thumb))) {
        const posted = await api('POST /api/scores', '/api/scores', { body: { machineId, score: Math.floor(jitter(1_000_000, 90_000_000)), photoKey: up.data.photo.key, thumbKey: up.data.thumb.key }, token });
        if (posted.status === 201) scores++;
      }
      await sleep(jitter(20_000, 40_000));
    }
  };
  const ticker = setInterval(() => {
    const total = [...stats.values()].reduce((n, s) => n + s.times.length, 0);
    console.log(`  ${Math.max(0, Math.round((end - Date.now()) / 60_000))} min left · ${total} requests · ${scores} scores posted`);
  }, 60_000);
  await Promise.all([...tokens].flatMap(([teamId, token]) => [phone(token), phone(token), team(teamId, token)]));
  clearInterval(ticker);

  // 6. The report.
  console.log('\nHow the server did:');
  console.log('  what'.padEnd(26) + 'count'.padStart(7) + 'median'.padStart(9) + '95%'.padStart(8) + 'slowest'.padStart(9) + '   answers');
  let bad = 0, total = 0;
  for (const [name, s] of [...stats].sort()) {
    const sorted = [...s.times].sort((a, b) => a - b);
    const answers = [...s.codes].map(([c, n]) => `${c || 'no answer'}×${n}`).join(' ');
    total += sorted.length;
    for (const [c, n] of s.codes) if (c === 0 || c === 429 || c >= 500) bad += n;
    console.log(`  ${name.padEnd(24)}${String(sorted.length).padStart(7)}${`${Math.round(pct(sorted, 50))}ms`.padStart(9)}${`${Math.round(pct(sorted, 95))}ms`.padStart(8)}${`${Math.round(sorted.at(-1) ?? 0)}ms`.padStart(9)}   ${answers}`);
  }
  console.log(`\n${total} requests, ${scores} scores posted. ${bad === 0 ? 'No server errors, no "too many requests", nothing unanswered.' : `${bad} were server errors, "too many requests" or unanswered: see below.`}`);
  if (errors.length) console.log(`\nFirst problems:\n  ${errors.join('\n  ')}`);
  console.log('\nThe night is still open and the scores are in the league. Clear the demo with ./scripts/league.sh clear when you are done.');
}

main().catch((err) => { console.error(`\n${(err as Error).message}`); process.exit(1); });
