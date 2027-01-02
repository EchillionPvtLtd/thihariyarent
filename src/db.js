const { createClient } = require('@libsql/client');

function normalizeArgs(args) {
  return args.map((v) => {
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return v;
  });
}

function rowToPlain(row, columns) {
  const obj = {};
  for (let i = 0; i < columns.length; i++) {
    const val = row[columns[i]];
    obj[columns[i]] = typeof val === 'bigint' ? Number(val) : val;
  }
  return obj;
}

function isTransientNetError(err) {
  const msg = String(err?.message || '').toLowerCase();
  const code = String(err?.cause?.code || err?.code || '');
  return (
    msg.includes('fetch failed') ||
    ['UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN'].includes(code)
  );
}

async function execReadWithRetry(client, sql, args) {
  try {
    return await client.execute({ sql, args: normalizeArgs(args) });
  } catch (err) {
    if (!isTransientNetError(err)) throw err;
    await new Promise((r) => setTimeout(r, 350));
    return client.execute({ sql, args: normalizeArgs(args) });
  }
}

function openDatabase() {
  const url = process.env.TURSO_DATABASE_URL || 'file:thihariyarent.sqlite';
  const authToken = process.env.TURSO_AUTH_TOKEN;
  const client = createClient({ url, authToken });

  const db = {
    client,
    async all(sql, ...args) {
      const res = await execReadWithRetry(client, sql, args);
      return res.rows.map((r) => rowToPlain(r, res.columns));
    },
    async get(sql, ...args) {
      const res = await execReadWithRetry(client, sql, args);
      if (!res.rows.length) return null;
      return rowToPlain(res.rows[0], res.columns);
    },
    async run(sql, ...args) {
      const res = await client.execute({ sql, args: normalizeArgs(args) });
      return {
        lastInsertRowid: res.lastInsertRowid !== undefined && res.lastInsertRowid !== null ? Number(res.lastInsertRowid) : 0,
        changes: Number(res.rowsAffected || 0),
      };
    },
    async exec(sql) {
      await client.executeMultiple(sql);
    },
    async batch(stmts) {
      const normalized = stmts.map((s) =>
        typeof s === 'string'
          ? { sql: s, args: [] }
          : { sql: s.sql, args: normalizeArgs(s.args || []) }
      );
      return client.batch(normalized, 'write');
    },
    close() {
      try {
        client.close();
      } catch {
        // ignore
      }
    },
  };

  return db;
}

async function initSchema(db) {
  await db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS provinces (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      sort_order INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS districts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      province_id INTEGER NOT NULL REFERENCES provinces(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      sort_order INTEGER DEFAULT 0,
      UNIQUE(province_id, name)
    );

    CREATE TABLE IF NOT EXISTS areas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      district_id INTEGER NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      lat REAL,
      lng REAL,
      zoom INTEGER DEFAULT 14,
      sort_order INTEGER DEFAULT 0,
      UNIQUE(district_id, name)
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user', 'admin')),
      phone TEXT DEFAULT '',
      whatsapp TEXT DEFAULT '',
      shop_name TEXT DEFAULT '',
      is_shop INTEGER DEFAULT 0,
      is_featured_shop INTEGER DEFAULT 0,
      is_verified INTEGER NOT NULL DEFAULT 0,
      account_type TEXT NOT NULL DEFAULT 'both',
      approval_status TEXT NOT NULL DEFAULT 'approved',
      firebase_uid TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      bio TEXT DEFAULT '',
      nic_number TEXT DEFAULT '',
      area_id INTEGER REFERENCES areas(id) ON DELETE SET NULL,
      google_map_url TEXT DEFAULT '',
      lat REAL,
      lng REAL,
      max_vehicles_override INTEGER,
      max_houses_override INTEGER,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended')),
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS listings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL CHECK(category IN ('vehicle', 'house')),
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      price REAL NOT NULL,
      price_unit TEXT NOT NULL CHECK(price_unit IN ('day', 'week', 'month')),
      deposit TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'rented', 'pending', 'hidden')),
      is_featured INTEGER DEFAULT 0,
      province_id INTEGER REFERENCES provinces(id) ON DELETE SET NULL,
      district_id INTEGER REFERENCES districts(id) ON DELETE SET NULL,
      area_id INTEGER REFERENCES areas(id) ON DELETE SET NULL,
      address_line TEXT DEFAULT '',
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      google_map_url TEXT DEFAULT '',
      contact_phone TEXT DEFAULT '',
      contact_whatsapp TEXT DEFAULT '',
      views INTEGER DEFAULT 0,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS listing_images (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      image_url TEXT NOT NULL,
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ad_banners (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slot TEXT NOT NULL CHECK(slot IN ('hero-side', 'after-hero', 'after-featured-shops', 'after-featured-listings')),
      title TEXT NOT NULL,
      subtitle TEXT DEFAULT '',
      cta_text TEXT DEFAULT '',
      link_url TEXT DEFAULT '',
      image_url TEXT DEFAULT '',
      mobile_image_url TEXT DEFAULT '',
      theme TEXT DEFAULT 'dark' CHECK(theme IN ('dark', 'yellow', 'light')),
      is_active INTEGER DEFAULT 1,
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      subject TEXT DEFAULT '',
      message TEXT NOT NULL,
      is_read INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_listings_category_status ON listings(category, status);
    CREATE INDEX IF NOT EXISTS idx_listings_user ON listings(user_id);
    CREATE INDEX IF NOT EXISTS idx_listings_area ON listings(area_id);
    CREATE INDEX IF NOT EXISTS idx_listing_images_listing ON listing_images(listing_id, sort_order);
  `);

  const ensureCol = async (table, col, def) => {
    const info = await db.all(`PRAGMA table_info(${table})`);
    const cols = info.map((c) => c.name);
    if (!cols.includes(col)) {
      await db.run(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
    }
  };
  await ensureCol('users', 'google_map_url', "TEXT DEFAULT ''");
  await ensureCol('users', 'lat', 'REAL');
  await ensureCol('users', 'lng', 'REAL');
  await ensureCol('users', 'is_verified', 'INTEGER NOT NULL DEFAULT 0');
  await ensureCol('users', 'account_type', "TEXT NOT NULL DEFAULT 'both'");
  await ensureCol('users', 'approval_status', "TEXT NOT NULL DEFAULT 'approved'");
  await ensureCol('users', 'firebase_uid', "TEXT DEFAULT ''");
  await ensureCol('users', 'cover_url', "TEXT DEFAULT ''");
  await ensureCol('users', 'nic_number', "TEXT DEFAULT ''");
  await ensureCol('listings', 'google_map_url', "TEXT DEFAULT ''");
  await db.run(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_firebase_uid ON users(firebase_uid) WHERE firebase_uid != ''"
  );

  // Migrate ad_banners CHECK constraint if 'hero-side' is missing
  const adMeta = await db.get("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'ad_banners'");
  if (adMeta?.sql && !adMeta.sql.includes("'hero-side'")) {
    await db.exec(`
      CREATE TABLE ad_banners_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slot TEXT NOT NULL CHECK(slot IN ('hero-side', 'after-hero', 'after-featured-shops', 'after-featured-listings')),
        title TEXT NOT NULL,
        subtitle TEXT DEFAULT '',
        cta_text TEXT DEFAULT '',
        link_url TEXT DEFAULT '',
        image_url TEXT DEFAULT '',
        mobile_image_url TEXT DEFAULT '',
        theme TEXT DEFAULT 'dark' CHECK(theme IN ('dark', 'yellow', 'light')),
        is_active INTEGER DEFAULT 1,
        sort_order INTEGER DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now'))
      );
      INSERT INTO ad_banners_new (id, slot, title, subtitle, cta_text, link_url, image_url, theme, is_active, sort_order, created_at)
      SELECT id, slot, title, subtitle, cta_text, link_url, image_url, theme, is_active, sort_order, created_at FROM ad_banners;
      DROP TABLE ad_banners;
      ALTER TABLE ad_banners_new RENAME TO ad_banners;
    `);
  }
  await ensureCol('ad_banners', 'mobile_image_url', "TEXT DEFAULT ''");
}

async function getSettings(db) {
  const rows = await db.all('SELECT key, value FROM settings');
  const obj = {};
  for (const r of rows) obj[r.key] = r.value;
  return obj;
}

async function getNumericSetting(db, key, fallback) {
  const row = await db.get('SELECT value FROM settings WHERE key = ?', key);
  if (!row) return fallback;
  const n = Number(row.value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

async function setSetting(db, key, value) {
  await db.run(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    String(value)
  );
}

async function getUserLimits(db, user) {
  const globalVehicles = await getNumericSetting(db, 'max_vehicles_per_user', 3);
  const globalHouses = await getNumericSetting(db, 'max_houses_per_user', 1);
  const maxImages = await getNumericSetting(db, 'max_images_per_listing', 4);
  const isAdmin = user && user.role === 'admin';
  return {
    maxVehicles: isAdmin
      ? 999
      : user && user.max_vehicles_override !== null && user.max_vehicles_override !== undefined
      ? Number(user.max_vehicles_override)
      : globalVehicles,
    maxHouses: isAdmin
      ? 999
      : user && user.max_houses_override !== null && user.max_houses_override !== undefined
      ? Number(user.max_houses_override)
      : globalHouses,
    maxImages: isAdmin ? Math.max(maxImages, 10) : maxImages,
    globalMaxVehicles: globalVehicles,
    globalMaxHouses: globalHouses,
    globalMaxImages: maxImages,
  };
}

module.exports = {
  openDatabase,
  initSchema,
  getSettings,
  getNumericSetting,
  setSetting,
  getUserLimits,
};
