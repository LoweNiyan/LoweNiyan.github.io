import { TOTP } from 'otpauth';

const lifetime = 30 * 86400;
const cookieName = '__Host-nyan';

function reply(status, data = {}, headers = {}) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store', ...headers } });
}

function session(token = '') {
  const age = token ? lifetime : 0;
  return reply(200, { authenticated: !!token }, {
    'Set-Cookie': `${cookieName}=${token}; Max-Age=${age}; Path=/; Secure; HttpOnly; SameSite=Strict`,
  });
}

async function hash(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
}

function wait(seconds) {
  return reply(429, { retryAfter: seconds }, { 'Retry-After': String(seconds) });
}

// Reserve attempts before validation so parallel requests cannot bypass the limit.
// A quiet hour resets the penalty. Blocked requests never extend a deadline.
async function reserve(db, source, now) {
  const buckets = ['root', source];
  const current = await db.prepare(
    'SELECT MAX(blocked_until) AS deadline FROM auth_login_attempts WHERE bucket IN (?, ?)'
  ).bind(...buckets).first();
  if (current.deadline > now) return { blocked: wait(current.deadline - now) };

  const results = await db.batch(buckets.map(bucket => db.prepare(`
    INSERT INTO auth_login_attempts VALUES (?1, 1, 0, ?2)
    ON CONFLICT(bucket) DO UPDATE SET
      attempts = CASE WHEN updated <= ?2 - 3600 THEN 1 ELSE attempts + 1 END,
      blocked_until = CASE WHEN updated <= ?2 - 3600 OR attempts < 4 THEN 0
        ELSE ?2 + CASE attempts WHEN 4 THEN 60 WHEN 5 THEN 300 WHEN 6 THEN 900 ELSE 1800 END END,
      updated = ?2
    WHERE blocked_until <= ?2 RETURNING blocked_until
  `).bind(bucket, now)));
  if (results.some(r => !r.results.length)) return { blocked: wait(1) };
  const until = Math.max(...results.map(r => r.results[0].blocked_until));
  return { failure: until > now ? wait(until - now) : reply(401) };
}

async function login(db, request, secret, now, code) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return reply(400);
  const source = await hash(secret + ':ip:' + (request.headers.get('CF-Connecting-IP') || 'local'));
  const { blocked, failure } = await reserve(db, source, now);
  // A blocked attempt must not be checked, even if its code is valid.
  if (blocked) return blocked;
  const otp = new TOTP({ secret, period: 30, digits: 6 });
  const delta = otp.validate({ token: code, timestamp: now * 1000, window: 1 });
  if (delta === null) return failure;

  const step = Math.floor(now / 30) + delta;
  const token = crypto.randomUUID() + crypto.randomUUID();
  const digest = await hash(secret + ':session:' + token);
  // D1 executes the batch transactionally. Only the winning claim creates a session.
  const [, issued] = await db.batch([
    db.prepare('INSERT OR IGNORE INTO auth_totp_usage VALUES (?, ?)').bind(step, digest),
    db.prepare(`INSERT INTO auth_sessions SELECT claim, ?1, ?1, ?2 FROM auth_totp_usage
      WHERE step = ?3 AND claim = ?4 RETURNING created`).bind(now, now + lifetime, step, digest),
    db.prepare(`DELETE FROM auth_login_attempts WHERE bucket IN ('root', ?)
      AND EXISTS (SELECT 1 FROM auth_sessions WHERE digest = ?)`).bind(source, digest),
    db.prepare('DELETE FROM auth_totp_usage WHERE step < ?').bind(step - 3),
    db.prepare('DELETE FROM auth_sessions WHERE expires <= ?').bind(now),
    db.prepare('DELETE FROM auth_login_attempts WHERE updated <= ?').bind(now - 3600),
  ]);
  return issued.results.length ? session(token) : failure;
}

export async function onRequest({ request, env, params: { action } }) {
  const url = new URL(request.url);
  if (!['nyan.work', '127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return reply(404);
  if (!['login', 'logout', 'renew', 'session'].includes(action)) return reply(404);
  const read = action === 'session';
  if (request.method !== (read ? 'GET' : 'POST')) return reply(405);
  if (!read && (request.headers.get('Origin') !== url.origin ||
      request.headers.get('Content-Type') !== 'application/json')) return reply(403);
  const db = env.NYAN_WORK_DB;
  const secret = env.TOTP_SECRET;
  if (!db || !/^[A-Z2-7]{32}$/.test(secret || '')) return reply(503);
  const now = Math.floor(Date.now() / 1000);
  try {
    const body = read ? null : await request.json().catch(() => null);
    if (!read && !body) return reply(400);
    if (action === 'login') return await login(db, request, secret, now, body.code);
    const token = request.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-nyan=([a-f0-9-]{72})(?:;|$)/)?.[1];
    if (!token) return reply(action === 'logout' && body.all ? 401 : 200, { authenticated: false });
    const digest = await hash(secret + ':session:' + token);
    if (read) {
      const row = await db.prepare('SELECT 1 FROM auth_sessions WHERE digest = ? AND expires > ?')
        .bind(digest, now).first();
      return reply(200, { authenticated: !!row });
    }
    if (action === 'renew') {
      const updated = await db.prepare(`UPDATE auth_sessions SET active = ?, expires = ?
        WHERE digest = ? AND expires > ? RETURNING active`).bind(now, now + lifetime, digest, now).first();
      return session(updated ? token : '');
    }
    if (body.all === true) {
      const removed = await db.prepare(`DELETE FROM auth_sessions WHERE EXISTS
        (SELECT 1 FROM auth_sessions WHERE digest = ? AND expires > ?)`).bind(digest, now).run();
      if (!removed.meta.changes) return reply(401, { authenticated: false });
    } else {
      await db.prepare('DELETE FROM auth_sessions WHERE digest = ?').bind(digest).run();
    }
    return session();
  } catch {
    return reply(503);
  }
}
