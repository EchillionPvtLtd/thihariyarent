const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const BASE = process.env.TEST_BASE_URL || 'http://localhost:3000';

async function get(path, opts = {}) {
  return fetch(`${BASE}${path}`, opts);
}

describe('Live server integration checks', () => {
  it('returns healthy status and strong security headers without X-Powered-By', async () => {
    const r = await get('/api/health');
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.status, 'ok');
    assert.equal(r.headers.get('x-powered-by'), null);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.ok(r.headers.get('content-security-policy')?.includes("default-src 'self'"));
    assert.ok(r.headers.get('referrer-policy'));
    assert.ok(r.headers.get('permissions-policy'));
  });

  it('compresses JSON/HTML responses with gzip when requested', async () => {
    const r = await get('/api/listings?limit=20', { headers: { 'Accept-Encoding': 'gzip' } });
    assert.equal(r.status, 200);
    const enc = r.headers.get('content-encoding');
    assert.ok(enc === 'gzip' || r.headers.get('content-length') < 1024);
    const data = await r.json();
    assert.ok(Array.isArray(data.listings));
    assert.ok(data.listings.length > 0);
  });

  it('blocks unauthenticated access to all admin and protected endpoints', async () => {
    const routes = [
      ['GET', '/api/admin/overview'],
      ['GET', '/api/admin/settings'],
      ['PUT', '/api/admin/settings'],
      ['PUT', '/api/admin/password'],
      ['GET', '/api/admin/users'],
      ['GET', '/api/admin/listings'],
      ['GET', '/api/admin/banners'],
      ['GET', '/api/admin/messages'],
      ['GET', '/api/my/listings'],
      ['POST', '/api/listings'],
    ];
    for (const [method, path] of routes) {
      const r = await get(path, { method });
      assert.equal(r.status, 401, `${method} ${path} should return 401`);
    }
  });

  it('handles malformed cookies, malformed JSON, bad query params, and CSRF safely', async () => {
    const badCookie = await get('/api/bootstrap', { headers: { Cookie: 'tr_session=%E0%A4%A' } });
    assert.equal(badCookie.status, 200);

    const badJson = await get('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(badJson.status, 400);

    const csrf = await get('/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil-attacker.example' },
      body: JSON.stringify({ name: 'Test', message: 'Hello world' }),
    });
    assert.equal(csrf.status, 403);

    const badQuery = await get('/api/listings?limit=abc&area_id=xyz&min_price=bad&max_price=nope');
    assert.equal(badQuery.status, 200);

    const badId = await get('/api/listings/notanid');
    assert.equal(badId.status, 400);

    const missingId = await get('/api/listings/999999');
    assert.equal(missingId.status, 404);
  });

  it('serves robots.txt, sitemap.xml, manifest, and full SSR SEO tags', async () => {
    const robots = await get('/robots.txt');
    assert.equal(robots.status, 200);
    const rt = await robots.text();
    assert.ok(rt.includes('Disallow: /admin'));
    assert.ok(rt.includes('Sitemap:'));

    const listData = await (await get('/api/listings?limit=1')).json();
    const firstId = listData.listings[0]?.id;
    assert.ok(Number.isInteger(firstId) && firstId > 0, 'Expected at least one active listing');

    const sitemap = await get('/sitemap.xml');
    assert.equal(sitemap.status, 200);
    const xml = await sitemap.text();
    assert.ok(xml.includes('<?xml version="1.0"'));
    assert.ok(xml.includes(`/listings/${firstId}`));

    const manifest = await get('/site.webmanifest');
    assert.equal(manifest.status, 200);

    const homeHtml = await (await get('/')).text();
    assert.ok(homeHtml.includes('rel="canonical"'));
    assert.ok(homeHtml.includes('application/ld+json'));
    assert.ok(homeHtml.includes('SearchAction'));

    const listingHtml = await (await get(`/listings/${firstId}`)).text();
    assert.ok(listingHtml.includes('property="og:title"'));
    assert.ok(listingHtml.includes('"@type":"Vehicle"') || listingHtml.includes('"@type":"RealEstateListing"'));

    const adminRes = await get('/admin');
    assert.equal(adminRes.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.ok((await adminRes.text()).includes('noindex, nofollow'));
  });

  it('handles 50 concurrent public requests with zero errors', async () => {
    const targets = ['/api/bootstrap', '/api/listings', '/api/listings/map', '/api/banners', '/sitemap.xml'];
    const t0 = Date.now();
    const responses = await Promise.all(
      Array.from({ length: 50 }, (_, i) => get(targets[i % targets.length]))
    );
    const elapsed = Date.now() - t0;
    const statuses = responses.map((r) => r.status);
    assert.ok(statuses.every((s) => s === 200), `Expected all 200, got: ${JSON.stringify([...new Set(statuses)])}`);
    assert.ok(elapsed < 10_000, `Burst took too long: ${elapsed}ms`);
  });

  it('rejects invalid admin login credentials without leaking details', async () => {
    const r = await get('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nonexistent@example.com', password: 'wrongpassword' }),
    });
    assert.equal(r.status, 401);
    const d = await r.json();
    assert.equal(d.error, 'Invalid email or password.');
  });
});
