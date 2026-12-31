require('dotenv').config();
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { openDatabase, initSchema } = require('./db');
const { uploadLocalFile, isCloudinaryUrl } = require('./cloudinary');

const ROOT_DIR = path.join(__dirname, '..');
const LOCAL_DB_PATH = path.join(ROOT_DIR, 'data', 'thihariya-rent.sqlite');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');

function resolveLocalFile(url) {
  if (!url || typeof url !== 'string') return null;
  if (/^https?:\/\//i.test(url)) return null;
  if (url.startsWith('/uploads/')) {
    const fp = path.join(UPLOADS_DIR, url.replace(/^\/uploads\//, ''));
    return fs.existsSync(fp) ? fp : null;
  }
  if (url.startsWith('/images/')) {
    const fp = path.join(PUBLIC_DIR, url.replace(/^\//, ''));
    return fs.existsSync(fp) ? fp : null;
  }
  return null;
}

async function main() {
  if (!fs.existsSync(LOCAL_DB_PATH)) {
    throw new Error(`Local SQLite DB not found at ${LOCAL_DB_PATH}`);
  }
  const sqlite = new DatabaseSync(LOCAL_DB_PATH);
  const turso = openDatabase();
  await initSchema(turso);

  const mediaCache = new Map();
  async function toCloudinary(url, folder) {
    if (!url || isCloudinaryUrl(url)) return url || '';
    if (mediaCache.has(url)) return mediaCache.get(url);
    const localPath = resolveLocalFile(url);
    if (!localPath) {
      mediaCache.set(url, url);
      return url;
    }
    const baseName = path.basename(localPath, path.extname(localPath)).replace(/[^a-zA-Z0-9_-]/g, '_');
    const uploaded = await uploadLocalFile(localPath, folder, baseName);
    console.log(`  [Cloudinary] ${url} -> ${uploaded.url}`);
    mediaCache.set(url, uploaded.url);
    return uploaded.url;
  }

  console.log('1/8 Migrating settings...');
  const settings = sqlite.prepare('SELECT key, value FROM settings').all();
  for (const r of settings) {
    await turso.run(
      'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
      r.key,
      r.value
    );
  }

  console.log('2/8 Migrating provinces, districts, areas...');
  for (const p of sqlite.prepare('SELECT * FROM provinces ORDER BY id').all()) {
    await turso.run(
      'INSERT OR REPLACE INTO provinces (id, name, sort_order) VALUES (?, ?, ?)',
      p.id,
      p.name,
      p.sort_order ?? 0
    );
  }
  for (const d of sqlite.prepare('SELECT * FROM districts ORDER BY id').all()) {
    await turso.run(
      'INSERT OR REPLACE INTO districts (id, province_id, name, sort_order) VALUES (?, ?, ?, ?)',
      d.id,
      d.province_id,
      d.name,
      d.sort_order ?? 0
    );
  }
  for (const a of sqlite.prepare('SELECT * FROM areas ORDER BY id').all()) {
    await turso.run(
      'INSERT OR REPLACE INTO areas (id, district_id, name, lat, lng, zoom, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
      a.id,
      a.district_id,
      a.name,
      a.lat,
      a.lng,
      a.zoom ?? 14,
      a.sort_order ?? 0
    );
  }

  console.log('3/8 Migrating users & uploading avatars to Cloudinary...');
  const users = sqlite.prepare('SELECT * FROM users ORDER BY id').all();
  for (const u of users) {
    const avatarUrl = await toCloudinary(u.avatar_url || '', 'thihariya-rent/avatars');
    await turso.run(
      `INSERT OR REPLACE INTO users
        (id, name, email, password_hash, role, phone, whatsapp, shop_name, is_shop, is_featured_shop,
         is_verified, account_type, approval_status, firebase_uid, avatar_url, bio, area_id,
         google_map_url, lat, lng, max_vehicles_override, max_houses_override, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      u.id,
      u.name,
      u.email,
      u.password_hash,
      u.role,
      u.phone || '',
      u.whatsapp || '',
      u.shop_name || '',
      u.is_shop ?? 0,
      u.is_featured_shop ?? 0,
      u.is_verified ?? 0,
      u.account_type || 'both',
      u.approval_status || 'approved',
      u.firebase_uid || '',
      avatarUrl,
      u.bio || '',
      u.area_id ?? null,
      u.google_map_url || '',
      u.lat ?? null,
      u.lng ?? null,
      u.max_vehicles_override ?? null,
      u.max_houses_override ?? null,
      u.status || 'active',
      u.created_at
    );
  }

  console.log('4/8 Migrating listings...');
  const listings = sqlite.prepare('SELECT * FROM listings ORDER BY id').all();
  for (const l of listings) {
    await turso.run(
      `INSERT OR REPLACE INTO listings
        (id, user_id, category, title, description, price, price_unit, deposit, status, is_featured,
         province_id, district_id, area_id, address_line, lat, lng, google_map_url,
         contact_phone, contact_whatsapp, views, details_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      l.id,
      l.user_id,
      l.category,
      l.title,
      l.description || '',
      l.price,
      l.price_unit,
      l.deposit || '',
      l.status,
      l.is_featured ?? 0,
      l.province_id ?? null,
      l.district_id ?? null,
      l.area_id ?? null,
      l.address_line || '',
      l.lat,
      l.lng,
      l.google_map_url || '',
      l.contact_phone || '',
      l.contact_whatsapp || '',
      l.views ?? 0,
      l.details_json || '{}',
      l.created_at,
      l.updated_at || l.created_at
    );
  }

  console.log('5/8 Migrating listing_images & uploading photos to Cloudinary...');
  const imgs = sqlite.prepare('SELECT * FROM listing_images ORDER BY id').all();
  for (const img of imgs) {
    const cloudUrl = await toCloudinary(img.image_url || '', 'thihariya-rent/listings');
    await turso.run(
      'INSERT OR REPLACE INTO listing_images (id, listing_id, image_url, sort_order, created_at) VALUES (?, ?, ?, ?, ?)',
      img.id,
      img.listing_id,
      cloudUrl,
      img.sort_order ?? 0,
      img.created_at
    );
  }

  console.log('6/8 Migrating ad_banners...');
  const banners = sqlite.prepare('SELECT * FROM ad_banners ORDER BY id').all();
  for (const b of banners) {
    const cloudUrl = await toCloudinary(b.image_url || '', 'thihariya-rent/banners');
    await turso.run(
      `INSERT OR REPLACE INTO ad_banners
        (id, slot, title, subtitle, cta_text, link_url, image_url, theme, is_active, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      b.id,
      b.slot,
      b.title,
      b.subtitle || '',
      b.cta_text || '',
      b.link_url || '',
      cloudUrl,
      b.theme || 'dark',
      b.is_active ?? 1,
      b.sort_order ?? 0,
      b.created_at
    );
  }

  console.log('7/8 Migrating contact_messages...');
  const msgs = sqlite.prepare('SELECT * FROM contact_messages ORDER BY id').all();
  for (const m of msgs) {
    await turso.run(
      `INSERT OR REPLACE INTO contact_messages
        (id, name, email, phone, subject, message, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      m.id,
      m.name,
      m.email || '',
      m.phone || '',
      m.subject || '',
      m.message,
      m.is_read ?? 0,
      m.created_at
    );
  }

  console.log('8/8 Verifying Turso row counts...');
  for (const t of [
    'settings',
    'provinces',
    'districts',
    'areas',
    'users',
    'listings',
    'listing_images',
    'ad_banners',
    'contact_messages',
  ]) {
    const localCount = sqlite.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c;
    const tursoCount = (await turso.get(`SELECT COUNT(*) AS c FROM ${t}`)).c;
    console.log(`  ${t.padEnd(18)} local=${localCount}  turso=${tursoCount}`);
  }

  console.log(`Uploaded ${mediaCache.size} unique media assets to Cloudinary.`);
  sqlite.close();
  turso.close();
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
