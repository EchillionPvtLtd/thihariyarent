require('dotenv').config();
const { openDatabase, initSchema, setSetting } = require('./db');
const { hashPassword } = require('./auth');

const DEFAULT_SETTINGS = {
  site_name: 'Thihariya Rent',
  site_tagline: 'Local Vehicle & House Rentals',
  hero_title: 'Rent Vehicles & Properties in Thihariya & Nearby',
  hero_subtitle:
    'Find cars, vans, three-wheelers, bikes, houses, and annexes directly from owners across Thihariya, Kalagedihena, Nittambuwa, and Udugoda.',
  hero_desktop_image: '',
  hero_mobile_image: '',
  max_vehicles_per_user: '3',
  max_houses_per_user: '1',
  max_images_per_listing: '4',
  map_default_lat: '7.1260',
  map_default_lng: '80.0820',
  map_default_zoom: '13',
  contact_phone: '+94 77 412 8900',
  contact_email: 'hello@thihariyarent.lk',
  contact_address: 'Kandy Road, Thihariya, Gampaha District, Western Province',
  contact_hours: 'Mon – Sun, 8:00 AM – 8:00 PM',
  about_intro:
    'Thihariya Rent is a straightforward local directory connecting vehicle owners, landlords, and renters in Thihariya and neighboring towns in the Gampaha District.',
  about_body:
    'Instead of scrolling through cluttered social feeds, anyone in the community can create a free account, upload their profile photo, and list their vehicles or houses with accurate map pins and direct phone or WhatsApp contact details. There are no broker commissions or hidden charges.',
};

async function ensureBaseline(db) {
  await initSchema(db);

  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    const existing = await db.get('SELECT value FROM settings WHERE key = ?', k);
    if (!existing) await setSetting(db, k, v);
  }

  const ensureProvince = async (name, sort) => {
    const row = await db.get('SELECT id FROM provinces WHERE name = ?', name);
    if (row) return row.id;
    const r = await db.run('INSERT INTO provinces (name, sort_order) VALUES (?, ?)', name, sort);
    return r.lastInsertRowid;
  };
  const ensureDistrict = async (provinceId, name, sort) => {
    const row = await db.get(
      'SELECT id FROM districts WHERE province_id = ? AND name = ?',
      provinceId,
      name
    );
    if (row) return row.id;
    const r = await db.run(
      'INSERT INTO districts (province_id, name, sort_order) VALUES (?, ?, ?)',
      provinceId,
      name,
      sort
    );
    return r.lastInsertRowid;
  };
  const ensureArea = async (districtId, name, lat, lng, zoom, sort) => {
    const row = await db.get(
      'SELECT id FROM areas WHERE district_id = ? AND name = ?',
      districtId,
      name
    );
    if (row) return row.id;
    const r = await db.run(
      'INSERT INTO areas (district_id, name, lat, lng, zoom, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
      districtId,
      name,
      lat,
      lng,
      zoom,
      sort
    );
    return r.lastInsertRowid;
  };

  const westernId = await ensureProvince('Western Province', 1);
  const gampahaId = await ensureDistrict(westernId, 'Gampaha', 1);
  const areaThihariya = await ensureArea(gampahaId, 'Thihariya', 7.1265, 80.0706, 14, 1);
  await ensureArea(gampahaId, 'Kalagedihena', 7.1185, 80.0563, 14, 2);
  await ensureArea(gampahaId, 'Nittambuwa', 7.1424, 80.1038, 14, 3);
  await ensureArea(gampahaId, 'Udugoda', 7.1044, 80.1094, 14, 4);

  // Optional initial admin bootstrap from environment variables (never hardcoded in source)
  const adminEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPass = String(process.env.ADMIN_PASSWORD || '');
  if (adminEmail && adminPass.length >= 8) {
    const exists = await db.get('SELECT id FROM users WHERE LOWER(email) = ?', adminEmail);
    if (!exists) {
      await db.run(
        `INSERT INTO users
          (name, email, password_hash, role, shop_name, is_shop, is_featured_shop, is_verified,
           account_type, approval_status, bio, area_id, status)
         VALUES ('Site Admin', ?, ?, 'admin', 'Thihariya Rent Admin', 0, 0, 0, 'both', 'approved',
                 'Platform administrator for Thihariya Rent.', ?, 'active')`,
        adminEmail,
        hashPassword(adminPass),
        areaThihariya
      );
      console.log(`Bootstrapped admin account for ${adminEmail}`);
    }
  }
}

if (require.main === module) {
  const db = openDatabase();
  ensureBaseline(db)
    .then(() => {
      console.log('Baseline settings and locations ensured.');
      db.close();
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      db.close();
      process.exit(1);
    });
}

module.exports = { ensureBaseline, DEFAULT_SETTINGS };
