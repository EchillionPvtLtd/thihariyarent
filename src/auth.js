const crypto = require('node:crypto');

const SESSION_COOKIE = 'tr_session';
const SESSION_TTL_DAYS = 14;
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'thihariyarent-662d6';
const FIREBASE_JWKS_URL = new URL(
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
);

let jwksPromise = null;
let josePromise = null;

async function getJose() {
  if (!josePromise) josePromise = import('jose');
  return josePromise;
}

async function verifyFirebaseIdToken(idToken) {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Missing Firebase ID token.');
  }
  const { createRemoteJWKSet, jwtVerify } = await getJose();
  if (!jwksPromise) {
    jwksPromise = createRemoteJWKSet(FIREBASE_JWKS_URL);
  }
  const { payload } = await jwtVerify(idToken, jwksPromise, {
    issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
    audience: FIREBASE_PROJECT_ID,
  });
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Invalid Firebase token subject.');
  }
  return {
    uid: payload.sub,
    email: String(payload.email || '').trim().toLowerCase(),
    emailVerified: Boolean(payload.email_verified),
    name: String(payload.name || '').trim(),
    picture: String(payload.picture || '').trim(),
  };
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

function setSessionCookie(res, token) {
  const maxAge = SESSION_TTL_DAYS * 24 * 60 * 60;
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`
  );
}

function clearSessionCookie(res) {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
  );
}

async function createSession(db, userId) {
  const token = generateToken();
  const expires = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await db.run(
    'INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)',
    token,
    userId,
    expires
  );
  return { token, expires };
}

async function getSessionUser(db, req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;

  const row = await db.get(
    `SELECT u.id, u.name, u.email, u.role, u.phone, u.whatsapp, u.shop_name,
            u.is_shop, u.is_featured_shop, u.is_verified, u.account_type, u.approval_status,
            u.firebase_uid, u.avatar_url, u.bio, u.area_id,
            u.google_map_url, u.lat, u.lng,
            u.max_vehicles_override, u.max_houses_override, u.status, u.created_at,
            s.expires_at,
            a.name AS area_name
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN areas a ON a.id = u.area_id
     WHERE s.token = ?`,
    token
  );

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await db.run('DELETE FROM sessions WHERE token = ?', token);
    return null;
  }
  if (row.status !== 'active' || (row.approval_status && row.approval_status !== 'approved')) {
    return null;
  }

  const user = Object.assign({}, row);
  delete user.expires_at;
  return user;
}

async function deleteSession(db, req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  if (token) {
    await db.run('DELETE FROM sessions WHERE token = ?', token);
  }
}

module.exports = {
  SESSION_COOKIE,
  hashPassword,
  verifyPassword,
  verifyFirebaseIdToken,
  createSession,
  getSessionUser,
  deleteSession,
  setSessionCookie,
  clearSessionCookie,
};
