// Run with node --experimental-sqlite --test tests/auth.test.mjs on Node 22.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { Secret, TOTP } from 'otpauth';
import { onRequest } from '../functions/api/auth/[action].js';

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const migration = readFileSync(new URL('../migrations/0002_auth.sql', import.meta.url), 'utf8');
  db.exec(migration);
  db.exec(migration);
  // Minimal D1 adapter, including SQLite's numbered parameters.
  const NYAN_WORK_DB = {
    prepare(sql) {
      const stmt = db.prepare(sql);
      return { bind(...args) {
        const params = sql.includes('?1') ? [Object.fromEntries(args.map((v, i) => [i + 1, v]))] : args;
        return {
          first: () => stmt.get(...params),
          run: () => ({ meta: stmt.run(...params) }),
          all: () => ({ results: stmt.all(...params) }),
        };
      } };
    },
    batch: statements => statements.map(s => s.all()),
  };
  const otp = new TOTP({ secret: 'A'.repeat(32) });
  const env = { NYAN_WORK_DB, TOTP_SECRET: otp.secret.base32 };
  const origin = 'https://nyan.work';
  let now = 1800000000000;
  t.mock.method(Date, 'now', () => now);
  function call(action, body, cookie = '', from = origin) {
    const request = new Request(origin + '/api/auth/' + action, {
      method: body ? 'POST' : 'GET', body: JSON.stringify(body),
      headers: { cookie, origin: from, 'Content-Type': 'application/json' },
    });
    return onRequest({ request, params: { action }, env });
  }
  const login = () => call('login', { code: otp.generate({ timestamp: now }) });
  const active = async cookie => (await (await call('session', undefined, cookie)).json()).authenticated;
  return { call, login, active, env, advance(seconds) { now += seconds * 1000; } };
}

function credential(response) {
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie');
  assert.match(cookie, /Max-Age=2592000; Path=\/; Secure; HttpOnly; SameSite=Strict/);
  return cookie.split(';')[0];
}

test('a time step issues only one session and rotation invalidates it', async t => {
  const { login, active, env, call } = fixture(t);
  const pair = await Promise.all([login(), login()]);
  assert.deepEqual(pair.map(r => r.status).sort(), [200, 401]);
  const cookie = credential(pair.find(r => r.ok));
  assert.equal(await active(cookie), true);
  assert.equal((await call('logout', { all: true }, cookie, 'https://example.org')).status, 403);
  env.TOTP_SECRET = new Secret({ size: 20 }).base32;
  assert.equal(await active(cookie), false);
  delete env.TOTP_SECRET;
  assert.equal((await login()).status, 503);
});

test('local logout, global logout, and revoked sessions', async t => {
  const { login, active, call, advance } = fixture(t);
  const a = credential(await login());
  advance(30);
  const b = credential(await login());
  await call('logout', {}, a);
  assert.equal((await call('logout', { all: true }, a)).status, 401);
  assert.equal(await active(a), false);
  assert.equal(await active(b), true);
  advance(30);
  const c = credential(await login());
  assert.equal((await call('logout', { all: true }, b)).status, 200);
  assert.equal(await active(c), false);
  assert.equal(await active(b), false);
});

test('read-only checks never renew idle sessions', async t => {
  const { login, active, call, advance } = fixture(t);
  const a = credential(await login());
  advance(2591999);
  assert.equal(await active(a), true);
  credential(await call('renew', {}, a));
  advance(2591999);
  assert.equal(await active(a), true);
  advance(1);
  assert.equal(await active(a), false);
  assert.equal((await (await call('renew', {}, a)).json()).authenticated, false);
});

test('progressive cooldown rejects even valid tokens without extending the timer', async t => {
  const { call, advance, login, active } = fixture(t);
  const cookie = credential(await login());
  const fail = () => call('login', { code: '000000' });
  for (let i = 0; i < 4; i++) assert.equal((await fail()).status, 401);
  for (const delay of [60, 300, 900, 1800, 1800]) {
    const response = await fail();
    assert.equal(response.status, 429);
    assert.equal(response.headers.get('Retry-After'), String(delay));
    advance(delay - 1);
    assert.equal((await login()).headers.get('Retry-After'), '1');
    assert.equal(await active(cookie), true);
    advance(1);
  }
  credential(await login());
});
