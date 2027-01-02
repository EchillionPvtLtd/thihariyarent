const zlib = require('node:zlib');

const IS_PROD = process.env.NODE_ENV === 'production';

function safeOrigin(req) {
  const configured = String(process.env.SITE_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\/[a-z0-9.\-:]+$/i.test(configured)) {
    return configured;
  }
  const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim().toLowerCase();
  const proto = rawProto === 'https' ? 'https' : 'http';
  const rawHost = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000').split(',')[0].trim();
  const host = /^[a-z0-9.\-:]+$/i.test(rawHost) ? rawHost : 'localhost:3000';
  return `${proto}://${host}`;
}

function getClientIp(req) {
  const fwd = req.headers['cf-connecting-ip'] || req.headers['x-real-ip'] || '';
  if (fwd) return String(fwd).split(',')[0].trim().slice(0, 64);
  return String(req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

function sanitizeHttpUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      return u.toString().slice(0, 500);
    }
  } catch {
    return '';
  }
  return '';
}

function sanitizeLinkUrl(raw, fallback = '') {
  const s = String(raw || '').trim();
  if (!s) return fallback;
  if (s.startsWith('/') && !s.startsWith('//')) return s.slice(0, 500);
  if (s.startsWith('#')) return s.slice(0, 120);
  return sanitizeHttpUrl(s) || fallback;
}

function securityHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "script-src 'self' 'unsafe-inline' https://www.gstatic.com https://apis.google.com https://accounts.google.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data: blob: https://res.cloudinary.com https://*.tile.openstreetmap.org https://*.googleusercontent.com https://www.gstatic.com",
      "connect-src 'self' https://res.cloudinary.com https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://accounts.google.com",
      "frame-src 'self' https://accounts.google.com https://*.firebaseapp.com https://maps.google.com https://www.google.com",
      "form-action 'self'",
      "upgrade-insecure-requests",
    ]
      .filter((d) => IS_PROD || d !== 'upgrade-insecure-requests')
      .join('; ')
  );
  if (IS_PROD) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

function csrfGuard(req, res, next) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next();
  const originHeader = req.headers.origin;
  const refererHeader = req.headers.referer;
  const check = originHeader || refererHeader;
  if (!check) return next(); // Non-browser clients / curl / automated API tests without Origin
  try {
    const parsedHost = new URL(check).host.toLowerCase();
    const expectedHosts = new Set([
      String(req.get('host') || '').toLowerCase(),
      String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase(),
    ]);
    const configured = String(process.env.SITE_URL || '').trim();
    if (configured) {
      try {
        expectedHosts.add(new URL(configured).host.toLowerCase());
      } catch {
        // ignore invalid SITE_URL
      }
    }
    expectedHosts.delete('');
    if (!expectedHosts.has(parsedHost)) {
      return res.status(403).json({ error: 'Cross-site request blocked.' });
    }
  } catch {
    return res.status(403).json({ error: 'Invalid request origin.' });
  }
  next();
}

function createRateLimiter({ windowMs = 60_000, max = 60, maxKeys = 20_000, keyFn, message } = {}) {
  const buckets = new Map();
  let lastSweep = Date.now();

  const sweep = (now) => {
    if (now - lastSweep < windowMs && buckets.size < maxKeys) return;
    lastSweep = now;
    for (const [k, entry] of buckets) {
      if (now >= entry.resetAt) buckets.delete(k);
    }
    // Hard cap memory even under distributed IP spoof flood
    while (buckets.size >= maxKeys) {
      const oldest = buckets.keys().next().value;
      if (oldest === undefined) break;
      buckets.delete(oldest);
    }
  };

  const middleware = (req, res, next) => {
    const now = Date.now();
    sweep(now);
    const key = String((keyFn ? keyFn(req) : getClientIp(req)) || 'anon').slice(0, 128);
    let entry = buckets.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }
    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    if (entry.count > max) {
      const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({
        error: message || 'Too many requests. Please slow down and try again shortly.',
        retryAfter: retrySec,
      });
    }
    next();
  };

  middleware.reset = () => buckets.clear();
  return middleware;
}

function gzipMiddleware(req, res, next) {
  const accept = String(req.headers['accept-encoding'] || '');
  if (!accept.includes('gzip') || req.method === 'HEAD') return next();

  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);
  let chunks = [];
  let decided = false;
  let shouldCompress = false;

  const checkCompressible = () => {
    if (decided) return shouldCompress;
    decided = true;
    const encoding = res.getHeader('Content-Encoding');
    const ctype = String(res.getHeader('Content-Type') || '');
    shouldCompress =
      !encoding &&
      /^(text\/|application\/(json|javascript|xml|xhtml\+xml|manifest\+json)|image\/svg\+xml)/i.test(ctype);
    return shouldCompress;
  };

  res.write = (chunk, encoding, cb) => {
    if (!checkCompressible()) return origWrite(chunk, encoding, cb);
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
    if (typeof cb === 'function') cb();
    return true;
  };

  res.end = (chunk, encoding, cb) => {
    if (chunk && checkCompressible()) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
    }
    if (!checkCompressible() || !chunks.length) {
      chunks = [];
      return origEnd(chunk, encoding, cb);
    }
    const raw = Buffer.concat(chunks);
    chunks = [];
    if (raw.length < 1024 || res.headersSent) {
      return origEnd(raw, cb);
    }
    zlib.gzip(raw, { level: 6 }, (err, compressed) => {
      if (err || res.headersSent) {
        if (!res.headersSent) origEnd(raw, cb);
        return;
      }
      res.removeHeader('Content-Length');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', String(compressed.length));
      origEnd(compressed, cb);
    });
  };

  next();
}

function createTtlCache({ maxEntries = 300 } = {}) {
  const store = new Map();
  const inflight = new Map();

  const prune = () => {
    const now = Date.now();
    for (const [k, entry] of store) {
      if (now > entry.expiresAt) store.delete(k);
    }
    while (store.size > maxEntries) {
      const oldest = store.keys().next().value;
      if (oldest === undefined) break;
      store.delete(oldest);
    }
  };

  return {
    get(key) {
      const entry = store.get(key);
      if (!entry) return undefined;
      if (Date.now() > entry.expiresAt) {
        store.delete(key);
        return undefined;
      }
      return entry.value;
    },
    set(key, value, ttlMs = 30_000) {
      if (value === undefined) return undefined;
      if (store.size >= maxEntries) prune();
      store.set(key, { value, expiresAt: Date.now() + ttlMs });
      return value;
    },
    del(...keys) {
      if (!keys.length) {
        store.clear();
        return;
      }
      for (const k of keys) store.delete(k);
    },
    delPrefix(prefix) {
      for (const k of store.keys()) {
        if (k.startsWith(prefix)) store.delete(k);
      }
    },
    async wrap(key, ttlMs, loader) {
      const cached = this.get(key);
      if (cached !== undefined) return cached;
      if (inflight.has(key)) return inflight.get(key);
      const promise = Promise.resolve()
        .then(loader)
        .then((val) => {
          if (val !== undefined) this.set(key, val, ttlMs);
          return val;
        })
        .finally(() => {
          inflight.delete(key);
        });
      inflight.set(key, promise);
      return promise;
    },
  };
}

function createKeyedMutex() {
  const chains = new Map();
  return async function runExclusive(key, fn) {
    const k = String(key);
    const prev = chains.get(k) || Promise.resolve();
    let release;
    const next = new Promise((res) => {
      release = res;
    });
    const tail = prev.then(() => next);
    chains.set(k, tail);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (chains.get(k) === tail) chains.delete(k);
    }
  };
}

function createViewCooldown(ttlMs = 10 * 60 * 1000, maxKeys = 20_000) {
  const seen = new Map();
  return function shouldCount(key) {
    const now = Date.now();
    const exp = seen.get(key);
    if (exp && now < exp) return false;
    if (seen.size >= maxKeys) {
      for (const [k, v] of seen) {
        if (now >= v) seen.delete(k);
      }
      if (seen.size >= maxKeys) {
        const first = seen.keys().next().value;
        if (first !== undefined) seen.delete(first);
      }
    }
    seen.set(key, now + ttlMs);
    return true;
  };
}

module.exports = {
  safeOrigin,
  getClientIp,
  sanitizeHttpUrl,
  sanitizeLinkUrl,
  securityHeaders,
  csrfGuard,
  createRateLimiter,
  gzipMiddleware,
  createTtlCache,
  createKeyedMutex,
  createViewCooldown,
};
