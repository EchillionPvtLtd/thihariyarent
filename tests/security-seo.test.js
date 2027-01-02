const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { hashPassword, verifyPassword, parseCookies } = require('../src/auth');
const {
  sanitizeHttpUrl,
  sanitizeLinkUrl,
  safeOrigin,
  csrfGuard,
  createRateLimiter,
  createTtlCache,
  createKeyedMutex,
  createViewCooldown,
} = require('../src/security');
const {
  injectPageSeo,
  buildHomeJsonLd,
  buildListingJsonLd,
  buildSitemapXml,
  buildRobotsTxt,
} = require('../src/seo');

describe('Auth utilities', () => {
  it('hashes and verifies passwords with per-hash salt', () => {
    const h1 = hashPassword('StrongPass!123');
    const h2 = hashPassword('StrongPass!123');
    assert.notEqual(h1, h2);
    assert.equal(verifyPassword('StrongPass!123', h1), true);
    assert.equal(verifyPassword('WrongPass!123', h1), false);
    assert.equal(verifyPassword('', h1), false);
    assert.equal(verifyPassword('StrongPass!123', 'malformed'), false);
    assert.equal(verifyPassword('StrongPass!123', 'abc:not-hex!'), false);
    assert.equal(verifyPassword('StrongPass!123', 'abc:1234'), false);
  });

  it('safely parses cookies including malformed percent-encoding', () => {
    const parsed = parseCookies('a=1; tr_session=hello%20world; bad=%E0%A4%A; empty=');
    assert.equal(parsed.a, '1');
    assert.equal(parsed.tr_session, 'hello world');
    assert.equal(parsed.bad, '%E0%A4%A');
    assert.equal(parsed.empty, '');
    assert.deepEqual(parseCookies(''), {});
  });
});

describe('Security helpers', () => {
  it('sanitizes HTTP and link URLs strictly', () => {
    assert.equal(sanitizeHttpUrl('https://maps.google.com/?q=7.1,80.0'), 'https://maps.google.com/?q=7.1,80.0');
    assert.equal(sanitizeHttpUrl('javascript:alert(1)'), '');
    assert.equal(sanitizeHttpUrl('data:text/html,<script>alert(1)</script>'), '');
    assert.equal(sanitizeLinkUrl('/listings', '/contact'), '/listings');
    assert.equal(sanitizeLinkUrl('#contact', '/'), '#contact');
    assert.equal(sanitizeLinkUrl('//evil.com/phish', '/contact'), '/contact');
    assert.equal(sanitizeLinkUrl('javascript:alert(1)', '/contact'), '/contact');
    assert.equal(sanitizeLinkUrl('vbscript:msgbox(1)', '/contact'), '/contact');
    assert.equal(sanitizeLinkUrl('https://example.com', '/contact'), 'https://example.com/');
  });

  it('protects safeOrigin from host header injection', () => {
    const origSite = process.env.SITE_URL;
    delete process.env.SITE_URL;
    const good = safeOrigin({ headers: {}, protocol: 'https', get: () => 'thihariyarent.lk' });
    assert.equal(good, 'https://thihariyarent.lk');
    const bad = safeOrigin({ headers: { 'x-forwarded-host': 'evil.com\r\nInjected: 1' }, protocol: 'http', get: () => 'bad host!' });
    assert.equal(bad, 'http://localhost:3000');
    if (origSite) process.env.SITE_URL = origSite;
  });

  it('blocks cross-site CSRF requests while allowing same-origin and GET', () => {
    const call = (method, origin, host = 'localhost:3000') => {
      let nextCalled = false;
      let statusCode = 200;
      const res = {
        status(c) { statusCode = c; return this; },
        json() { return this; },
      };
      csrfGuard({ method, headers: origin ? { origin } : {}, get: () => host }, res, () => { nextCalled = true; });
      return { nextCalled, statusCode };
    };
    assert.equal(call('GET', 'https://evil.example').nextCalled, true);
    assert.equal(call('POST', 'http://localhost:3000').nextCalled, true);
    assert.equal(call('POST', '').nextCalled, true);
    const blocked = call('POST', 'https://evil.example');
    assert.equal(blocked.nextCalled, false);
    assert.equal(blocked.statusCode, 403);
  });

  it('enforces rate limiting and caps memory keys', () => {
    const limiter = createRateLimiter({ windowMs: 10_000, max: 2, maxKeys: 3 });
    const run = (ip) => {
      let statusCode = 200;
      let passed = false;
      const headers = {};
      const res = {
        setHeader(k, v) { headers[k] = v; },
        status(c) { statusCode = c; return this; },
        json() { return this; },
      };
      limiter({ ip, headers: {}, socket: { remoteAddress: ip } }, res, () => { passed = true; });
      return { statusCode, passed, headers };
    };
    assert.equal(run('1.1.1.1').passed, true);
    assert.equal(run('1.1.1.1').passed, true);
    const third = run('1.1.1.1');
    assert.equal(third.passed, false);
    assert.equal(third.statusCode, 429);
    assert.ok(Number(third.headers['Retry-After']) >= 1);
    // Flood unique IPs to verify bounded eviction never throws
    for (let i = 0; i < 10; i++) run(`10.0.0.${i}`);
    limiter.reset();
  });

  it('caches values with TTL and supports invalidation', async () => {
    const cache = createTtlCache();
    let calls = 0;
    const v1 = await cache.wrap('k', 50, async () => ++calls);
    const v2 = await cache.wrap('k', 50, async () => ++calls);
    assert.equal(v1, 1);
    assert.equal(v2, 1);
    cache.del('k');
    const v3 = await cache.wrap('k', 50, async () => ++calls);
    assert.equal(v3, 2);
  });

  it('serializes concurrent quota-critical work per key via mutex', async () => {
    const runExclusive = createKeyedMutex();
    let count = 0;
    const limit = 2;
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        runExclusive('user:1', async () => {
          if (count >= limit) return false;
          await new Promise((r) => setTimeout(r, 10));
          count += 1;
          return true;
        })
      )
    );
    assert.equal(count, 2);
    assert.equal(results.filter(Boolean).length, 2);
    assert.equal(results.filter((x) => !x).length, 4);
  });

  it('deduplicates view counts within cooldown window', () => {
    const shouldCount = createViewCooldown(5000, 10);
    assert.equal(shouldCount('1.2.3.4:1'), true);
    assert.equal(shouldCount('1.2.3.4:1'), false);
    assert.equal(shouldCount('1.2.3.4:2'), true);
  });
});

describe('SEO helpers', () => {
  const tpl = '<html><head><title>Old</title><meta name="description" content="old" /></head><body></body></html>';

  it('injects canonical, OG, Twitter, and script-safe JSON-LD', () => {
    const out = injectPageSeo(tpl, {
      origin: 'https://thihariyarent.lk',
      path: '/listings/5',
      title: 'Car <script>alert(1)</script>',
      description: 'Clean "hybrid" car',
      jsonLd: buildListingJsonLd(
        'https://thihariyarent.lk',
        { id: 5, category: 'vehicle', title: 'Car </script><x>', price: 8000, price_unit: 'day', status: 'active', thumbnail: '' },
        { brand: 'Toyota', transmission: 'Automatic' }
      ),
    });
    assert.ok(out.includes('rel="canonical" href="https://thihariyarent.lk/listings/5"'));
    assert.ok(out.includes('property="og:image"'));
    assert.ok(out.includes('application/ld+json'));
    assert.ok(!out.includes('</script><x>'));
  });

  it('generates valid sitemap.xml and robots.txt', () => {
    const xml = buildSitemapXml(
      'https://thihariyarent.lk',
      [{ id: 1, updated_at: '2027-01-02 10:00:00' }],
      [{ id: 2, created_at: '2027-01-02 10:00:00' }]
    );
    assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
    assert.ok(xml.includes('<loc>https://thihariyarent.lk/listings/1</loc>'));
    assert.ok(xml.includes('<loc>https://thihariyarent.lk/users/2</loc>'));
    const robots = buildRobotsTxt('https://thihariyarent.lk');
    assert.ok(robots.includes('Disallow: /admin'));
    assert.ok(robots.includes('Sitemap: https://thihariyarent.lk/sitemap.xml'));
    assert.equal(buildHomeJsonLd('https://thihariyarent.lk', {}).length, 2);
  });
});
