require('dotenv').config();
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');

const { openDatabase, initSchema, getSettings, setSetting, getUserLimits } = require('./db');
const { uploadBuffer, deleteByUrl, isCloudinaryConfigured } = require('./cloudinary');
const {
  hashPassword,
  verifyPassword,
  verifyFirebaseIdToken,
  createSession,
  getSessionUser,
  deleteSession,
  pruneExpiredSessions,
  setSessionCookie,
  clearSessionCookie,
} = require('./auth');
const {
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
} = require('./security');
const {
  injectPageSeo,
  buildHomeJsonLd,
  buildListingJsonLd,
  buildUserJsonLd,
  buildBreadcrumbJsonLd,
  buildSitemapXml,
  buildRobotsTxt,
} = require('./seo');

const IS_PROD = process.env.NODE_ENV === 'production';
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT) || 3000;

const hotCache = createTtlCache();
const runUserListingMutex = createKeyedMutex();
const shouldCountView = createViewCooldown(10 * 60 * 1000);

function invalidatePublicCache(...keys) {
  if (!keys.length) {
    hotCache.del();
    return;
  }
  hotCache.del(...keys);
}

// Rate limiters (DDoS / brute-force / spam protection)
const apiGlobalLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 240,
  message: 'Too many requests from your network. Please wait a moment.',
});
const loginIpLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: 'Too many login attempts. Please try again in 15 minutes.',
});
const loginEmailLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyFn: (req) => `login:${String(req.body?.email || '').trim().toLowerCase() || getClientIp(req)}`,
  message: 'Too many login attempts for this account. Please try again in 15 minutes.',
});
const authRegisterLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: 'Too many account requests. Please try again later.',
});
const approvalStatusLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many status checks. Please try again later.',
});
const contactLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many messages sent. Please wait before submitting again.',
});
const uploadMutationLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many upload requests. Please slow down.',
});

const ROOT_DIR = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const LEAFLET_DIR = path.join(ROOT_DIR, 'node_modules', 'leaflet', 'dist');

const FIREBASE_PUBLIC_CONFIG = {
  apiKey: process.env.FIREBASE_API_KEY || '',
  authDomain: process.env.FIREBASE_AUTH_DOMAIN || '',
  projectId: process.env.FIREBASE_PROJECT_ID || '',
  storageBucket: process.env.FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || '',
  appId: process.env.FIREBASE_APP_ID || '',
  measurementId: process.env.FIREBASE_MEASUREMENT_ID || '',
};

const db = openDatabase();

const USER_MAX_PHOTO_MB = 2;
const USER_MAX_PHOTO_BYTES = USER_MAX_PHOTO_MB * 1024 * 1024;
const ADMIN_MAX_PHOTO_BYTES = 10 * 1024 * 1024;

// Multer memory storage -> stream directly to Cloudinary (no local disk uploads)
function makeMemoryUploader(maxBytes = ADMIN_MAX_PHOTO_BYTES) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes },
    fileFilter: (_req, file, cb) => {
      if (/^image\/(jpeg|jpg|png|webp|gif)$/.test(file.mimetype)) {
        cb(null, true);
      } else {
        cb(new Error('Only JPG, PNG, WebP, or GIF images are allowed.'));
      }
    },
  });
}

function enforceUserPhotoSize(files, user) {
  if (user && user.role === 'admin') return '';
  const list = Array.isArray(files) ? files : files ? [files] : [];
  for (const f of list) {
    if (f && f.size > USER_MAX_PHOTO_BYTES) {
      return `Each photo must be ${USER_MAX_PHOTO_MB} MB or smaller.`;
    }
  }
  return '';
}

const uploadAvatar = makeMemoryUploader(USER_MAX_PHOTO_BYTES);
const uploadListingImages = makeMemoryUploader(ADMIN_MAX_PHOTO_BYTES);
const uploadBannerImage = makeMemoryUploader(ADMIN_MAX_PHOTO_BYTES);

async function uploadToCloud(file, folder) {
  if (!file || !file.buffer) return '';
  if (!isCloudinaryConfigured()) {
    throw new Error('Cloudinary is not configured in .env.');
  }
  const uploaded = await uploadBuffer(file.buffer, `thihariya-rent/${folder}`, crypto.randomUUID());
  return uploaded.url;
}

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

app.use(securityHeaders);
app.use(gzipMiddleware);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Static assets with smart caching
app.use('/vendor/leaflet', express.static(LEAFLET_DIR, { maxAge: '30d', immutable: true }));
app.use(
  '/images',
  express.static(path.join(PUBLIC_DIR, 'images'), { maxAge: '7d' })
);
app.use(
  express.static(PUBLIC_DIR, {
    index: false,
    etag: true,
    setHeaders: (res, filePath) => {
      if (/\.(png|jpg|jpeg|webp|gif|ico|woff2?|webmanifest)$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'public, max-age=604800');
      } else {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  })
);

// Health check (before rate limiters / DB session middleware for load balancers)
app.get('/api/health', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ status: 'ok', uptime: Math.round(process.uptime()) });
});

// Rate limit + CSRF check + async session lookup for API routes
app.use('/api', apiGlobalLimiter);
app.use('/api', csrfGuard);
app.use(asyncHandler(async (req, _res, next) => {
  if (req.path.startsWith('/api') || /^\/listings\/\d+$/.test(req.path)) {
    req.user = await getSessionUser(db, req);
  }
  next();
}));

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Please sign in to continue.' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required.' });
  }
  next();
}

async function getLocationsTree() {
  const [provinces, districts, areas] = await Promise.all([
    db.all('SELECT id, name, sort_order FROM provinces ORDER BY sort_order ASC, name ASC'),
    db.all(
      `SELECT d.id, d.province_id, d.name, d.sort_order, p.name AS province_name
       FROM districts d
       JOIN provinces p ON p.id = d.province_id
       ORDER BY d.sort_order ASC, d.name ASC`
    ),
    db.all(
      `SELECT a.id, a.district_id, a.name, a.lat, a.lng, a.zoom, a.sort_order,
              d.name AS district_name, d.province_id, p.name AS province_name,
              (SELECT COUNT(*) FROM listings l WHERE l.area_id = a.id AND l.status = 'active') AS listing_count,
              (SELECT COUNT(*) FROM listings l WHERE l.area_id = a.id AND l.status = 'active' AND l.category = 'vehicle') AS vehicle_count,
              (SELECT COUNT(*) FROM listings l WHERE l.area_id = a.id AND l.status = 'active' AND l.category = 'house') AS house_count
       FROM areas a
       JOIN districts d ON d.id = a.district_id
       JOIN provinces p ON p.id = d.province_id
       ORDER BY a.sort_order ASC, a.name ASC`
    ),
  ]);
  return { provinces, districts, areas };
}

async function hydrateListings(rows) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => '?').join(',');
  const imgs = await db.all(
    `SELECT id, listing_id, image_url, sort_order
     FROM listing_images
     WHERE listing_id IN (${placeholders})
     ORDER BY sort_order ASC, id ASC`,
    ...ids
  );

  const imgMap = new Map();
  for (const img of imgs) {
    if (!imgMap.has(img.listing_id)) imgMap.set(img.listing_id, []);
    imgMap.get(img.listing_id).push(Object.assign({}, img));
  }

  return rows.map((r) => {
    const obj = Object.assign({}, r);
    try {
      obj.details = JSON.parse(r.details_json || '{}');
    } catch {
      obj.details = {};
    }
    delete obj.details_json;
    obj.images = imgMap.get(r.id) || [];
    obj.thumbnail = obj.images.length ? obj.images[0].image_url : '';
    obj.is_featured = Boolean(obj.is_featured);
    obj.owner_is_shop = Boolean(obj.owner_is_shop);
    obj.owner_is_featured_shop = Boolean(obj.owner_is_featured_shop);
    obj.owner_is_verified = Boolean(obj.owner_is_verified);
    return obj;
  });
}

async function getUserUsage(userId) {
  const [vRow, hRow] = await Promise.all([
    db.get("SELECT COUNT(*) AS cnt FROM listings WHERE user_id = ? AND category = 'vehicle'", userId),
    db.get("SELECT COUNT(*) AS cnt FROM listings WHERE user_id = ? AND category = 'house'", userId),
  ]);
  const vehicles = vRow ? Number(vRow.cnt) : 0;
  const houses = hRow ? Number(hRow.cnt) : 0;
  return { vehicles, houses, total: vehicles + houses };
}

async function getPublicStats() {
  const [v, h, s, a] = await Promise.all([
    db.get("SELECT COUNT(*) AS cnt FROM listings WHERE category = 'vehicle' AND status = 'active'"),
    db.get("SELECT COUNT(*) AS cnt FROM listings WHERE category = 'house' AND status = 'active'"),
    db.get(
      "SELECT COUNT(*) AS cnt FROM users WHERE (is_shop = 1 OR is_featured_shop = 1) AND status = 'active' AND approval_status = 'approved'"
    ),
    db.get('SELECT COUNT(*) AS cnt FROM areas'),
  ]);
  return {
    vehicles: v ? Number(v.cnt) : 0,
    houses: h ? Number(h.cnt) : 0,
    shops: s ? Number(s.cnt) : 0,
    areas: a ? Number(a.cnt) : 0,
  };
}

function parseDetailsInput(category, raw) {
  let obj = {};
  if (raw && typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      obj = {};
    }
  } else if (raw && typeof raw === 'object') {
    obj = raw;
  }
  const clean = (v) => String(v ?? '').trim().slice(0, 120);
  if (category === 'vehicle') {
    return {
      vehicleType: clean(obj.vehicleType) || 'Car',
      brand: clean(obj.brand),
      model: clean(obj.model),
      year: clean(obj.year),
      transmission: clean(obj.transmission) || 'Automatic',
      fuel: clean(obj.fuel) || 'Petrol',
      seats: clean(obj.seats),
      ac: clean(obj.ac) || 'Yes',
      driverOption: clean(obj.driverOption) || 'Self-Drive',
      mileageLimit: clean(obj.mileageLimit),
      plateArea: clean(obj.plateArea),
    };
  }
  return {
    propertyType: clean(obj.propertyType) || 'House',
    bedrooms: clean(obj.bedrooms),
    bathrooms: clean(obj.bathrooms),
    sqft: clean(obj.sqft),
    perches: clean(obj.perches),
    furnished: clean(obj.furnished) || 'Unfurnished',
    parking: clean(obj.parking),
    ac: clean(obj.ac) || 'No',
    utilities: clean(obj.utilities),
    minLease: clean(obj.minLease),
    roadAccess: clean(obj.roadAccess),
  };
}

async function hasPendingVerification(u) {
  if (!u || u.is_verified || !u.email) return false;
  const row = await db.get(
    "SELECT 1 AS found FROM contact_messages WHERE subject IN ('Shop Verification Request', 'Rental Verification Request') AND LOWER(email) = LOWER(?) AND is_read = 0 LIMIT 1",
    String(u.email).trim()
  );
  return Boolean(row);
}

async function safeUser(u) {
  if (!u) return null;
  const copy = Object.assign({}, u);
  delete copy.password_hash;
  copy.is_shop = Boolean(copy.is_shop);
  copy.is_featured_shop = Boolean(copy.is_featured_shop);
  copy.is_verified = Boolean(copy.is_verified);
  copy.verification_pending = await hasPendingVerification(u);
  copy.account_type = ['vehicle', 'house', 'both'].includes(copy.account_type) ? copy.account_type : 'both';
  copy.approval_status = ['pending', 'approved', 'denied'].includes(copy.approval_status)
    ? copy.approval_status
    : 'approved';
  return copy;
}

// =========================================================
// PUBLIC BOOTSTRAP, LOCATIONS, BANNERS
// =========================================================

function computeUserLimits(settings, user) {
  const toNonNegInt = (v, fallback) => {
    if (v === undefined || v === null || v === '') return fallback;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
  };
  const globalVehicles = toNonNegInt(settings?.max_vehicles_per_user, 3);
  const globalHouses = toNonNegInt(settings?.max_houses_per_user, 1);
  const maxImages = toNonNegInt(settings?.max_images_per_listing, 4);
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

app.get('/api/bootstrap', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const [settings, usage, user, locations, stats] = await Promise.all([
    hotCache.wrap('settings', 30_000, () => getSettings(db)),
    req.user ? getUserUsage(req.user.id) : Promise.resolve(null),
    safeUser(req.user),
    hotCache.wrap('locations', 60_000, () => getLocationsTree()),
    hotCache.wrap('stats', 30_000, () => getPublicStats()),
  ]);
  res.json({
    settings,
    user,
    limits: computeUserLimits(settings, req.user),
    usage,
    locations,
    stats,
    firebaseConfig: FIREBASE_PUBLIC_CONFIG,
  });
}));

app.get('/api/locations', asyncHandler(async (_req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(await hotCache.wrap('locations', 60_000, () => getLocationsTree()));
}));

app.get('/api/banners', asyncHandler(async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  const rows = await hotCache.wrap('banners', 30_000, async () =>
    (await db.all('SELECT * FROM ad_banners WHERE is_active = 1 ORDER BY slot ASC, sort_order ASC, id DESC')).map(
      (r) => ({ ...r, is_active: Boolean(r.is_active) })
    )
  );
  res.json({ banners: rows });
}));

// =========================================================
// AUTH HELPERS & ENDPOINTS (FIREBASE + LEGACY PASSWORD FALLBACK)
// =========================================================

function parseCoordsFromGoogleMapUrl(url) {
  const s = String(url || '');
  const patterns = [
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|ll|query)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        return { lat, lng };
      }
    }
  }
  return null;
}

function parseLatLngFields(latRaw, lngRaw, mapUrl) {
  let lat = latRaw !== undefined && String(latRaw).trim() !== '' ? Number(latRaw) : NaN;
  let lng = lngRaw !== undefined && String(lngRaw).trim() !== '' ? Number(lngRaw) : NaN;
  if ((!Number.isFinite(lat) || !Number.isFinite(lng)) && mapUrl) {
    const parsed = parseCoordsFromGoogleMapUrl(mapUrl);
    if (parsed) {
      lat = parsed.lat;
      lng = parsed.lng;
    }
  }
  return {
    lat: Number.isFinite(lat) && lat >= -90 && lat <= 90 ? lat : null,
    lng: Number.isFinite(lng) && lng >= -180 && lng <= 180 ? lng : null,
  };
}

async function validateRegistrationFields(body, emailOverride = '') {
  const name = String(body.name || '').trim();
  const email = String(emailOverride || body.email || '').trim().toLowerCase();
  const phone = String(body.phone || '').trim();
  const whatsapp = String(body.whatsapp || '').trim();
  const shopName = String(body.shop_name || '').trim();
  const bio = String(body.bio || '').trim().slice(0, 600);
  const areaId = body.area_id ? Number(body.area_id) : null;
  const rawAccountType = String(body.account_type || '').trim().toLowerCase();
  const googleMapUrl = sanitizeHttpUrl(body.google_map_url);
  const { lat: userLat, lng: userLng } = parseLatLngFields(body.lat, body.lng, googleMapUrl);
  const nicNumber = String(body.nic_number || '').replace(/\s+/g, '').toUpperCase();

  if (rawAccountType !== 'vehicle' && rawAccountType !== 'house') {
    return { error: 'Please choose whether this account is for Vehicles or Properties.' };
  }
  if (name.length < 2) return { error: 'Please enter your full name.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Please enter a valid email address.' };
  if (phone.length < 7) return { error: 'Please enter a valid phone number.' };
  if (!/^(\d{9}[VX]|\d{12})$/.test(nicNumber)) {
    return { error: 'Please enter a valid NIC number (e.g. 991234567V or 200012345678).' };
  }
  if (!areaId) return { error: 'Please select your area.' };
  if (shopName.length < 2) {
    return {
      error:
        rawAccountType === 'house'
          ? 'Please enter your property / owner name.'
          : 'Please enter your rental / business name.',
    };
  }
  if (!googleMapUrl) return { error: 'Please paste a valid Google Map link.' };
  if (userLat === null || userLng === null) {
    return { error: 'Please enter valid Latitude and Longitude coordinates.' };
  }

  const areaRow = await db.get('SELECT id FROM areas WHERE id = ?', areaId);
  if (!areaRow) return { error: 'Selected area was not found.' };

  return {
    name,
    email,
    phone,
    whatsapp: whatsapp || phone.replace(/[^0-9+]/g, ''),
    shopName,
    isShop: 0,
    bio,
    validAreaId: areaRow.id,
    rawAccountType,
    googleMapUrl,
    userLat,
    userLng,
    nicNumber,
  };
}

// Unified Firebase Auth endpoint (Google Sign-In & Firebase Email/Password)
app.post('/api/auth/firebase', authRegisterLimiter, (req, res) => {
  uploadAvatar.single('avatar')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({
        error: err.code === 'LIMIT_FILE_SIZE' ? `Profile photo must be ${USER_MAX_PHOTO_MB} MB or smaller.` : err.message,
      });
    }
    try {
      const idToken = String(req.body.idToken || '').trim();
      const mode = String(req.body.mode || 'login').trim().toLowerCase();
      if (!idToken) return res.status(400).json({ error: 'Missing Firebase token.' });

      let decoded;
      try {
        decoded = await verifyFirebaseIdToken(idToken);
      } catch (verErr) {
        console.warn('Firebase token verify failed:', verErr.message);
        return res.status(401).json({ error: 'Invalid or expired Firebase sign-in token.' });
      }

      if (!decoded.email) {
        return res.status(400).json({ error: 'Your Firebase account must have an email address.' });
      }

      // Check existing user by firebase_uid or email
      let existing = await db.get(
        `SELECT u.*, a.name AS area_name FROM users u LEFT JOIN areas a ON a.id = u.area_id
         WHERE u.firebase_uid = ? OR LOWER(u.email) = ? LIMIT 1`,
        decoded.uid,
        decoded.email
      );

      if (existing) {
        // Link firebase_uid if missing
        if (!existing.firebase_uid) {
          await db.run('UPDATE users SET firebase_uid = ? WHERE id = ?', decoded.uid, existing.id);
          existing.firebase_uid = decoded.uid;
        }
        if (mode === 'register') {
          return res.status(409).json({
            error: 'An account with this email already exists. Please sign in instead.',
          });
        }
        if (existing.approval_status === 'pending') {
          return res
            .status(403)
            .json({ error: 'Your account is pending admin approval. Please check back soon.' });
        }
        if (existing.approval_status === 'denied') {
          return res
            .status(403)
            .json({ error: 'Your account registration was denied by the administrator.' });
        }
        if (existing.status !== 'active') {
          return res.status(403).json({ error: 'This account has been suspended.' });
        }
        const { token } = await createSession(db, existing.id);
        setSessionCookie(res, token, req);
        const userObj = await safeUser(existing);
        return res.json({
          user: userObj,
          limits: await getUserLimits(db, userObj),
          usage: await getUserUsage(existing.id),
        });
      }

      // New user
      if (mode !== 'register') {
        return res.status(200).json({
          needsRegistration: true,
          email: decoded.email,
          name: decoded.name || '',
          picture: decoded.picture || '',
          message: 'Please complete your rental profile to finish creating your account.',
        });
      }

      const v = await validateRegistrationFields(req.body, decoded.email);
      if (v.error) return res.status(400).json({ error: v.error });

      let avatarUrl = decoded.picture || '';
      if (req.file) {
        avatarUrl = await uploadToCloud(req.file, 'avatars');
      }

      const dummyPass = hashPassword(crypto.randomBytes(24).toString('hex'));
      const insertRes = await db.run(
        `INSERT INTO users
          (name, email, password_hash, role, phone, whatsapp, shop_name, is_shop, is_featured_shop,
           account_type, approval_status, firebase_uid, avatar_url, bio, nic_number, area_id,
           google_map_url, lat, lng, status)
         VALUES (?, ?, ?, 'user', ?, ?, ?, ?, 0, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
        v.name,
        v.email,
        dummyPass,
        v.phone,
        v.whatsapp,
        v.shopName,
        v.isShop,
        v.rawAccountType,
        decoded.uid,
        avatarUrl,
        v.bio,
        v.nicNumber,
        v.validAreaId,
        v.googleMapUrl,
        v.userLat,
        v.userLng
      );

      const userId = insertRes.lastInsertRowid;
      const label = v.shopName || v.name;
      await db.run(
        'INSERT INTO contact_messages (name, email, phone, subject, message) VALUES (?, ?, ?, ?, ?)',
        label,
        v.email,
        v.phone,
        'New Account Approval',
        `New ${v.rawAccountType} account registration from ${label} (Account #${userId}, ${v.email}, NIC: ${v.nicNumber}) via Firebase. Verify NIC front/back photos on WhatsApp before approving in Users & Rentals.`
      );

      res.status(201).json({
        pendingApproval: true,
        message: 'Account created! Please wait for admin approval before signing in.',
      });
    } catch (e) {
      console.error('Firebase auth error:', e);
      res.status(500).json({ error: e.message || 'Authentication failed.' });
    }
  });
});

// Direct register fallback (kept for completeness / non-Firebase API clients)
app.post('/api/auth/register', authRegisterLimiter, (req, res) => {
  uploadAvatar.single('avatar')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({
        error: err.code === 'LIMIT_FILE_SIZE' ? `Profile photo must be ${USER_MAX_PHOTO_MB} MB or smaller.` : err.message,
      });
    }
    try {
      const password = String(req.body.password || '');
      if (password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters.' });
      }
      const v = await validateRegistrationFields(req.body);
      if (v.error) return res.status(400).json({ error: v.error });

      const exists = await db.get('SELECT id FROM users WHERE LOWER(email) = ?', v.email);
      if (exists) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }

      const avatarUrl = req.file ? await uploadToCloud(req.file, 'avatars') : '';
      const result = await db.run(
        `INSERT INTO users
          (name, email, password_hash, role, phone, whatsapp, shop_name, is_shop, is_featured_shop,
           account_type, approval_status, firebase_uid, avatar_url, bio, nic_number, area_id,
           google_map_url, lat, lng, status)
         VALUES (?, ?, ?, 'user', ?, ?, ?, ?, 0, ?, 'pending', '', ?, ?, ?, ?, ?, ?, ?, 'active')`,
        v.name,
        v.email,
        hashPassword(password),
        v.phone,
        v.whatsapp,
        v.shopName,
        v.isShop,
        v.rawAccountType,
        avatarUrl,
        v.bio,
        v.nicNumber,
        v.validAreaId,
        v.googleMapUrl,
        v.userLat,
        v.userLng
      );

      const userId = result.lastInsertRowid;
      const label = v.shopName || v.name;
      await db.run(
        'INSERT INTO contact_messages (name, email, phone, subject, message) VALUES (?, ?, ?, ?, ?)',
        label,
        v.email,
        v.phone,
        'New Account Approval',
        `New ${v.rawAccountType} account registration from ${label} (Account #${userId}, ${v.email}, NIC: ${v.nicNumber}). Verify NIC front/back photos on WhatsApp before approving in Users & Rentals.`
      );

      res.status(201).json({
        pendingApproval: true,
        message: 'Account created! Please wait for admin approval before signing in.',
      });
    } catch (e) {
      console.error('Register error:', e);
      res.status(500).json({ error: 'Could not create account.' });
    }
  });
});

// Password login fallback for existing seeded accounts (admin / demo rentals)
app.post('/api/auth/login', loginIpLimiter, loginEmailLimiter, asyncHandler(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  const row = await db.get(
    'SELECT u.*, a.name AS area_name FROM users u LEFT JOIN areas a ON a.id = u.area_id WHERE LOWER(u.email) = ?',
    email
  );

  if (!row || !verifyPassword(password, row.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  if (row.approval_status === 'pending') {
    return res
      .status(403)
      .json({ error: 'Your account is pending admin approval. Please check back soon.' });
  }
  if (row.approval_status === 'denied') {
    return res
      .status(403)
      .json({ error: 'Your account registration was denied by the administrator.' });
  }
  if (row.status !== 'active') {
    return res.status(403).json({ error: 'This account has been suspended.' });
  }

  const { token } = await createSession(db, row.id);
  setSessionCookie(res, token, req);
  const userObj = await safeUser(row);
  res.json({
    user: userObj,
    limits: await getUserLimits(db, userObj),
    usage: await getUserUsage(row.id),
  });
}));

app.get('/api/auth/approval-status', approvalStatusLimiter, asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const email = String(req.query.email || '').trim().toLowerCase();
  if (!email) return res.json({ status: 'none' });
  const row = await db.get('SELECT approval_status FROM users WHERE lower(email) = ?', email);
  if (!row) return res.json({ status: 'none' });
  const status = ['pending', 'approved', 'denied'].includes(row.approval_status)
    ? row.approval_status
    : 'approved';
  res.json({ status });
}));

app.post('/api/auth/logout', asyncHandler(async (req, res) => {
  await deleteSession(db, req);
  clearSessionCookie(res, req);
  res.json({ ok: true });
}));

app.get('/api/auth/me', asyncHandler(async (req, res) => {
  if (!req.user) {
    return res.json({ user: null, limits: await getUserLimits(db, null), usage: null });
  }
  res.json({
    user: await safeUser(req.user),
    limits: await getUserLimits(db, req.user),
    usage: await getUserUsage(req.user.id),
  });
}));

app.put('/api/profile', requireAuth, uploadMutationLimiter, (req, res) => {
  uploadBannerImage.single('avatar')(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message });
    const sizeErr = enforceUserPhotoSize(req.file, req.user);
    if (sizeErr) return res.status(400).json({ error: sizeErr });
    try {
      const name = String(req.body.name || req.user.name).trim();
      const phone = String(req.body.phone ?? req.user.phone ?? '').trim();
      const whatsapp = String(req.body.whatsapp ?? req.user.whatsapp ?? '').trim();
      const shopName = String(req.body.shop_name ?? req.user.shop_name ?? '').trim();
      const bio = String(req.body.bio ?? req.user.bio ?? '').trim().slice(0, 600);
      const areaId = req.body.area_id ? Number(req.body.area_id) : null;
      const googleMapUrl =
        req.body.google_map_url !== undefined
          ? sanitizeHttpUrl(req.body.google_map_url)
          : req.user.google_map_url || '';
      const parsedCoords = parseLatLngFields(
        req.body.lat !== undefined ? req.body.lat : req.user.lat,
        req.body.lng !== undefined ? req.body.lng : req.user.lng,
        googleMapUrl
      );

      if (name.length < 2) {
        return res.status(400).json({ error: 'Display name must be at least 2 characters.' });
      }

      let validAreaId = null;
      if (areaId) {
        const a = await db.get('SELECT id FROM areas WHERE id = ?', areaId);
        if (a) validAreaId = a.id;
      }

      let avatarUrl = req.user.avatar_url || '';
      if (req.file) {
        const newUrl = await uploadToCloud(req.file, 'avatars');
        if (avatarUrl && avatarUrl !== newUrl) await deleteByUrl(avatarUrl);
        avatarUrl = newUrl;
      }

      await db.run(
        `UPDATE users
         SET name = ?, phone = ?, whatsapp = ?, shop_name = ?, bio = ?, area_id = ?, avatar_url = ?,
             google_map_url = ?, lat = ?, lng = ?
         WHERE id = ?`,
        name,
        phone,
        whatsapp,
        shopName,
        bio,
        validAreaId,
        avatarUrl,
        googleMapUrl,
        parsedCoords.lat,
        parsedCoords.lng,
        req.user.id
      );

      // Keep owner's vehicle listings locked to their updated shop location
      if (parsedCoords.lat !== null && parsedCoords.lng !== null) {
        await db.run(
          `UPDATE listings
           SET google_map_url = ?, lat = ?, lng = ?, updated_at = datetime('now')
           WHERE user_id = ? AND category = 'vehicle'`,
          googleMapUrl,
          parsedCoords.lat,
          parsedCoords.lng,
          req.user.id
        );
      } else if (googleMapUrl !== (req.user.google_map_url || '')) {
        await db.run(
          `UPDATE listings
           SET google_map_url = ?, updated_at = datetime('now')
           WHERE user_id = ? AND category = 'vehicle'`,
          googleMapUrl,
          req.user.id
        );
      }

      invalidatePublicCache();
      const updated = await db.get(
        'SELECT u.*, a.name AS area_name FROM users u LEFT JOIN areas a ON a.id = u.area_id WHERE u.id = ?',
        req.user.id
      );
      const userObj = await safeUser(updated);
      res.json({
        user: userObj,
        limits: await getUserLimits(db, userObj),
        usage: await getUserUsage(req.user.id),
      });
    } catch (e) {
      console.error('Profile update error:', e);
      res.status(500).json({ error: 'Could not update profile.' });
    }
  });
});

// =========================================================
// VERIFICATION REQUEST
// =========================================================

app.post('/api/account/request-verification', requireAuth, contactLimiter, asyncHandler(async (req, res) => {
  if (req.user.is_verified) {
    return res.json({ ok: true, alreadyVerified: true, message: 'Your account is already verified.' });
  }
  const email = String(req.user.email || '').trim();
  const subject = 'Shop Verification Request';
  const existing = await db.get(
    'SELECT id FROM contact_messages WHERE subject = ? AND LOWER(email) = LOWER(?) AND is_read = 0 LIMIT 1',
    subject,
    email
  );
  if (existing) {
    return res.json({
      ok: true,
      pending: true,
      message: 'Your verification request is already pending admin review.',
    });
  }
  const shopLabel = req.user.shop_name || req.user.name;
  const note = String(req.body?.note || '').trim().slice(0, 400);
  const message =
    `Verification request from ${shopLabel} (Account #${req.user.id}, ${email}).` +
    (note ? ` Note: ${note}` : '');
  await db.run(
    'INSERT INTO contact_messages (name, email, phone, subject, message) VALUES (?, ?, ?, ?, ?)',
    shopLabel,
    email,
    req.user.phone || '',
    subject,
    message
  );
  res.status(201).json({
    ok: true,
    pending: true,
    message: 'Verification request sent to admin.',
  });
}));

app.put('/api/account/password', requireAuth, loginIpLimiter, asyncHandler(async (req, res) => {
  const currentPassword = String(req.body.current_password || '');
  const newPassword = String(req.body.new_password || '');
  if (!currentPassword) {
    return res.status(400).json({ error: 'Please enter your current password.' });
  }
  if (newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters.' });
  }
  if (newPassword.length > 128) {
    return res.status(400).json({ error: 'Password is too long.' });
  }

  const row = await db.get('SELECT id, password_hash, firebase_uid FROM users WHERE id = ?', req.user.id);
  if (!row) return res.status(404).json({ error: 'Account not found.' });
  if (row.firebase_uid) {
    return res.status(400).json({ error: 'Please update your password using Firebase sign-in settings.' });
  }
  if (!verifyPassword(currentPassword, row.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }

  const { parseCookies, SESSION_COOKIE } = require('./auth');
  const currentToken = parseCookies(req.headers.cookie)[SESSION_COOKIE] || '';
  await db.batch([
    { sql: 'UPDATE users SET password_hash = ? WHERE id = ?', args: [hashPassword(newPassword), req.user.id] },
    currentToken
      ? { sql: 'DELETE FROM sessions WHERE user_id = ? AND token != ?', args: [req.user.id, currentToken] }
      : { sql: 'DELETE FROM sessions WHERE user_id = ?', args: [req.user.id] },
  ]);

  res.json({ ok: true, message: 'Password updated successfully.' });
}));

app.delete('/api/account/request-verification', requireAuth, asyncHandler(async (req, res) => {
  const email = String(req.user.email || '').trim();
  const result = await db.run(
    "DELETE FROM contact_messages WHERE subject IN ('Shop Verification Request', 'Rental Verification Request') AND LOWER(email) = LOWER(?) AND is_read = 0",
    email
  );
  res.json({
    ok: true,
    cancelled: result.changes > 0,
    message:
      result.changes > 0
        ? 'Verification request cancelled.'
        : 'No pending verification request found.',
  });
}));

// =========================================================
// PUBLIC RENTALS & USER PAGES
// =========================================================

app.get('/api/shops', asyncHandler(async (req, res) => {
  const featuredOnly = req.query.featured === '1';
  const accountTypeFilter =
    req.query.account_type === 'vehicle' || req.query.account_type === 'house'
      ? req.query.account_type
      : '';
  const cacheKey = `shops:${featuredOnly ? '1' : '0'}:${accountTypeFilter}`;
  const payload = await hotCache.wrap(cacheKey, 20_000, async () => {
    const typeParams = [];
    let typeClause = '';
    if (accountTypeFilter) {
      typeClause = `AND (u.account_type = ? OR (u.account_type = 'both' AND EXISTS (SELECT 1 FROM listings l2 WHERE l2.user_id = u.id AND l2.status = 'active' AND l2.category = ?)))`;
      typeParams.push(accountTypeFilter, accountTypeFilter);
    }
    const sql = `
      SELECT u.id, u.name, u.shop_name, u.phone, u.whatsapp, u.avatar_url, u.bio,
             u.is_shop, u.is_featured_shop, u.is_verified, u.account_type, u.area_id, u.created_at,
             a.name AS area_name, d.name AS district_name,
             (SELECT COUNT(*) FROM listings l WHERE l.user_id = u.id AND l.status = 'active') AS listing_count,
             (SELECT COUNT(*) FROM listings l WHERE l.user_id = u.id AND l.status = 'active' AND l.category = 'vehicle') AS vehicle_count,
             (SELECT COUNT(*) FROM listings l WHERE l.user_id = u.id AND l.status = 'active' AND l.category = 'house') AS house_count
      FROM users u
      LEFT JOIN areas a ON a.id = u.area_id
      LEFT JOIN districts d ON d.id = a.district_id
      WHERE u.status = 'active' AND u.approval_status = 'approved' AND u.role != 'admin'
        ${typeClause}
        AND ${
          featuredOnly
            ? 'u.is_featured_shop = 1'
            : "(u.is_shop = 1 OR u.is_featured_shop = 1 OR EXISTS (SELECT 1 FROM listings l WHERE l.user_id = u.id AND l.status = 'active'))"
        }
      ORDER BY u.is_featured_shop DESC, listing_count DESC, u.id ASC
    `;
    const rows = (await db.all(sql, ...typeParams)).map((r) => {
      const o = Object.assign({}, r);
      o.is_shop = Boolean(o.is_shop);
      o.is_featured_shop = Boolean(o.is_featured_shop);
      o.is_verified = Boolean(o.is_verified);
      o.account_type = ['vehicle', 'house', 'both'].includes(o.account_type) ? o.account_type : 'both';
      return o;
    });
    return { shops: rows };
  });
  res.json(payload);
}));

app.get('/api/users/:id', asyncHandler(async (req, res) => {
  const userId = Number(req.params.id);
  if (!Number.isInteger(userId)) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }
  const payload = await hotCache.wrap(`user:${userId}`, 20_000, async () => {
    const row = await db.get(
      `SELECT u.id, u.name, u.shop_name, u.phone, u.whatsapp, u.avatar_url, u.cover_url, u.bio,
              u.google_map_url, u.lat, u.lng,
              u.is_shop, u.is_featured_shop, u.is_verified, u.account_type, u.area_id, u.created_at,
              a.name AS area_name, d.name AS district_name, p.name AS province_name
       FROM users u
       LEFT JOIN areas a ON a.id = u.area_id
       LEFT JOIN districts d ON d.id = a.district_id
       LEFT JOIN provinces p ON p.id = d.province_id
       WHERE u.id = ? AND u.status = 'active' AND u.approval_status = 'approved'`,
      userId
    );
    if (!row) return undefined;

    const listingsRows = await db.all(
      `SELECT l.*,
              a.name AS area_name, d.name AS district_name, p.name AS province_name,
              u.name AS owner_name, u.shop_name AS owner_shop_name, u.avatar_url AS owner_avatar,
              u.is_shop AS owner_is_shop, u.is_featured_shop AS owner_is_featured_shop, u.is_verified AS owner_is_verified
       FROM listings l
       JOIN users u ON u.id = l.user_id
       LEFT JOIN areas a ON a.id = l.area_id
       LEFT JOIN districts d ON d.id = l.district_id
       LEFT JOIN provinces p ON p.id = d.province_id
       WHERE l.user_id = ? AND l.status IN ('active', 'rented')
       ORDER BY l.created_at DESC, l.id DESC`,
      userId
    );

    const user = Object.assign({}, row);
    user.is_shop = Boolean(user.is_shop);
    user.is_featured_shop = Boolean(user.is_featured_shop);
    user.is_verified = Boolean(user.is_verified);
    user.account_type = ['vehicle', 'house', 'both'].includes(user.account_type) ? user.account_type : 'both';

    return { user, listings: await hydrateListings(listingsRows) };
  });
  if (!payload) return res.status(404).json({ error: 'User not found.' });
  res.json(payload);
}));

// =========================================================
// LISTINGS (PUBLIC + USER CRUD)
// =========================================================

function buildListingFilterSQL(query, { publicOnly = true } = {}) {
  const where = [];
  const params = [];

  if (publicOnly) {
    where.push("l.status IN ('active', 'rented')");
    where.push("u.status = 'active' AND u.approval_status = 'approved'");
  } else if (query.status) {
    where.push('l.status = ?');
    params.push(String(query.status));
  }

  if (query.category === 'vehicle' || query.category === 'house') {
    where.push('l.category = ?');
    params.push(query.category);
  }
  if (query.featured === '1') {
    where.push('l.is_featured = 1');
  }
  if (query.province_id) {
    const n = Number(query.province_id);
    if (Number.isInteger(n) && n > 0) {
      where.push('l.province_id = ?');
      params.push(n);
    }
  }
  if (query.district_id) {
    const n = Number(query.district_id);
    if (Number.isInteger(n) && n > 0) {
      where.push('l.district_id = ?');
      params.push(n);
    }
  }
  if (query.area_id) {
    const n = Number(query.area_id);
    if (Number.isInteger(n) && n > 0) {
      where.push('l.area_id = ?');
      params.push(n);
    }
  }
  if (query.user_id) {
    const n = Number(query.user_id);
    if (Number.isInteger(n) && n > 0) {
      where.push('l.user_id = ?');
      params.push(n);
    }
  }
  if (query.min_price !== undefined && query.min_price !== '') {
    const min = Number(query.min_price);
    if (Number.isFinite(min) && min >= 0) {
      where.push('l.price >= ?');
      params.push(min);
    }
  }
  if (query.max_price !== undefined && query.max_price !== '') {
    const max = Number(query.max_price);
    if (Number.isFinite(max) && max >= 0) {
      where.push('l.price <= ?');
      params.push(max);
    }
  }
  if (query.q && String(query.q).trim()) {
    const like = `%${String(query.q).trim().slice(0, 120)}%`;
    where.push(
      '(l.title LIKE ? OR l.description LIKE ? OR l.address_line LIKE ? OR l.details_json LIKE ? OR a.name LIKE ? OR u.shop_name LIKE ?)'
    );
    params.push(like, like, like, like, like, like);
  }
  if (query.type && String(query.type).trim()) {
    const t = String(query.type).trim();
    where.push(
      "(json_extract(l.details_json, '$.vehicleType') = ? OR json_extract(l.details_json, '$.propertyType') = ?)"
    );
    params.push(t, t);
  }
  if (query.transmission && String(query.transmission).trim()) {
    where.push("json_extract(l.details_json, '$.transmission') = ?");
    params.push(String(query.transmission).trim());
  }
  if (query.fuel && String(query.fuel).trim()) {
    where.push("json_extract(l.details_json, '$.fuel') = ?");
    params.push(String(query.fuel).trim());
  }
  if (query.bedrooms && String(query.bedrooms).trim()) {
    where.push("json_extract(l.details_json, '$.bedrooms') = ?");
    params.push(String(query.bedrooms).trim());
  }
  if (query.furnished && String(query.furnished).trim()) {
    where.push("json_extract(l.details_json, '$.furnished') = ?");
    params.push(String(query.furnished).trim());
  }

  return {
    clause: where.length ? `WHERE ${where.join(' AND ')}` : '',
    params,
  };
}

app.get('/api/listings', asyncHandler(async (req, res) => {
  const { clause, params } = buildListingFilterSQL(req.query, { publicOnly: true });
  let orderBy = '';
  switch (req.query.sort) {
    case 'price_asc':
      orderBy = 'ORDER BY l.price ASC, l.id DESC';
      break;
    case 'price_desc':
      orderBy = 'ORDER BY l.price DESC, l.id DESC';
      break;
    case 'views':
      orderBy = 'ORDER BY l.views DESC, l.id DESC';
      break;
    default:
      orderBy = "ORDER BY CASE WHEN l.status = 'active' THEN 0 ELSE 1 END, l.created_at DESC, l.id DESC";
  }

  const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : NaN;
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.floor(rawLimit), 1), 200) : 60;
  const cacheKey = `listings:${JSON.stringify([clause, params, orderBy, limit])}`;
  const payload = await hotCache.wrap(cacheKey, 20_000, async () => {
    const rows = await db.all(
      `SELECT l.*,
              a.name AS area_name, d.name AS district_name, p.name AS province_name,
              u.name AS owner_name, u.shop_name AS owner_shop_name, u.avatar_url AS owner_avatar,
              u.is_shop AS owner_is_shop, u.is_featured_shop AS owner_is_featured_shop, u.is_verified AS owner_is_verified
       FROM listings l
       JOIN users u ON u.id = l.user_id
       LEFT JOIN areas a ON a.id = l.area_id
       LEFT JOIN districts d ON d.id = l.district_id
       LEFT JOIN provinces p ON p.id = l.province_id
       ${clause}
       ${orderBy}
       LIMIT ?`,
      ...params,
      limit
    );
    return { listings: await hydrateListings(rows) };
  });

  res.json(payload);
}));

app.get('/api/listings/map', asyncHandler(async (req, res) => {
  const { clause, params } = buildListingFilterSQL(req.query, { publicOnly: true });
  const cacheKey = `map:${JSON.stringify([clause, params])}`;
  const payload = await hotCache.wrap(cacheKey, 20_000, async () => {
    const rows = await db.all(
      `SELECT l.id, l.user_id, l.category, l.title, l.price, l.price_unit, l.status, l.is_featured,
              l.lat, l.lng, l.address_line, l.details_json, l.area_id,
              a.name AS area_name, d.name AS district_name,
              u.name AS owner_name, u.shop_name AS owner_shop_name, u.avatar_url AS owner_avatar,
              u.is_verified AS owner_is_verified
       FROM listings l
       JOIN users u ON u.id = l.user_id
       LEFT JOIN areas a ON a.id = l.area_id
       LEFT JOIN districts d ON d.id = l.district_id
       ${clause}
       ORDER BY l.is_featured DESC, l.id DESC`,
      ...params
    );

    const hydrated = (await hydrateListings(rows)).map((l) => ({
      id: l.id,
      user_id: l.user_id,
      category: l.category,
      title: l.title,
      price: l.price,
      price_unit: l.price_unit,
      status: l.status,
      is_featured: l.is_featured,
      lat: l.lat,
      lng: l.lng,
      address_line: l.address_line,
      area_id: l.area_id,
      area_name: l.area_name,
      district_name: l.district_name,
      owner_name: l.owner_name,
      owner_shop_name: l.owner_shop_name,
      owner_avatar: l.owner_avatar || '',
      owner_is_verified: Boolean(l.owner_is_verified),
      thumbnail: l.thumbnail,
      sub_type: l.category === 'vehicle' ? l.details.vehicleType : l.details.propertyType,
    }));

    return { pins: hydrated };
  });

  res.json(payload);
}));

app.get('/api/listings/:id', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    return res.status(400).json({ error: 'Invalid listing ID.' });
  }
  const row = await db.get(
    `SELECT l.*,
            a.name AS area_name, d.name AS district_name, p.name AS province_name,
            u.name AS owner_name, u.shop_name AS owner_shop_name, u.avatar_url AS owner_avatar,
            u.phone AS owner_phone, u.whatsapp AS owner_whatsapp, u.bio AS owner_bio,
            u.google_map_url AS owner_google_map_url, u.lat AS owner_lat, u.lng AS owner_lng,
            u.is_shop AS owner_is_shop, u.is_featured_shop AS owner_is_featured_shop, u.is_verified AS owner_is_verified,
            u.status AS owner_status, u.approval_status AS owner_approval_status,
            u.created_at AS owner_created_at
     FROM listings l
     JOIN users u ON u.id = l.user_id
     LEFT JOIN areas a ON a.id = l.area_id
     LEFT JOIN districts d ON d.id = l.district_id
     LEFT JOIN provinces p ON p.id = l.province_id
     WHERE l.id = ?`,
    id
  );

  if (!row) return res.status(404).json({ error: 'Listing not found.' });

  const canViewHidden = req.user && (req.user.role === 'admin' || req.user.id === row.user_id);
  const ownerAllowed =
    row.owner_status === 'active' && (row.owner_approval_status || 'approved') === 'approved';
  if ((!['active', 'rented'].includes(row.status) || !ownerAllowed) && !canViewHidden) {
    return res.status(404).json({ error: 'Listing not found.' });
  }

  if (req.query.noview !== '1' && shouldCountView(`${getClientIp(req)}:${id}`)) {
    await db.run('UPDATE listings SET views = views + 1 WHERE id = ?', id);
    row.views = (row.views || 0) + 1;
  }

  const [listing] = await hydrateListings([row]);
  const orderedIds = (
    await db.all(
      `SELECT l.id
       FROM listings l
       JOIN users u ON u.id = l.user_id
       WHERE l.status IN ('active', 'rented') AND u.status = 'active' AND u.approval_status = 'approved'
       ORDER BY CASE WHEN l.status = 'active' THEN 0 ELSE 1 END, l.created_at DESC, l.id DESC`
    )
  ).map((r) => r.id);
  const pos = orderedIds.indexOf(id);
  const prevId = pos >= 0 && orderedIds.length > 1 ? orderedIds[(pos - 1 + orderedIds.length) % orderedIds.length] : null;
  const nextId = pos >= 0 && orderedIds.length > 1 ? orderedIds[(pos + 1) % orderedIds.length] : null;
  res.json({ listing, nav: { prevId, nextId, index: pos >= 0 ? pos + 1 : 0, total: orderedIds.length } });
}));

app.get('/api/my/listings', requireAuth, asyncHandler(async (req, res) => {
  const rows = await db.all(
    `SELECT l.*,
            a.name AS area_name, d.name AS district_name, p.name AS province_name,
            u.name AS owner_name, u.shop_name AS owner_shop_name, u.avatar_url AS owner_avatar,
            u.is_shop AS owner_is_shop, u.is_featured_shop AS owner_is_featured_shop, u.is_verified AS owner_is_verified
     FROM listings l
     JOIN users u ON u.id = l.user_id
     LEFT JOIN areas a ON a.id = l.area_id
     LEFT JOIN districts d ON d.id = l.district_id
     LEFT JOIN provinces p ON p.id = l.province_id
     WHERE l.user_id = ?
     ORDER BY l.created_at DESC, l.id DESC`,
    req.user.id
  );

  const [listings, limits, usage, verificationPending] = await Promise.all([
    hydrateListings(rows),
    getUserLimits(db, req.user),
    getUserUsage(req.user.id),
    hasPendingVerification(req.user),
  ]);

  res.json({
    listings,
    limits,
    usage,
    isVerified: Boolean(req.user.is_verified),
    verificationPending,
    accountType: ['vehicle', 'house', 'both'].includes(req.user.account_type)
      ? req.user.account_type
      : 'both',
  });
}));

app.post('/api/listings', requireAuth, uploadMutationLimiter, asyncHandler(async (req, res) => {
  const limits = await getUserLimits(db, req.user);
  uploadListingImages.array('images', 12)(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message });
    const files = req.files || [];
    const sizeErr = enforceUserPhotoSize(files, req.user);
    if (sizeErr) return res.status(400).json({ error: sizeErr });
    const uploadedUrls = [];
    try {
      await runUserListingMutex(req.user.id, async () => {
        const category = req.body.category === 'house' ? 'house' : 'vehicle';
        const userAccountType = ['vehicle', 'house', 'both'].includes(req.user.account_type)
          ? req.user.account_type
          : 'both';
        if (req.user.role !== 'admin' && userAccountType !== 'both' && userAccountType !== category) {
          res.status(403).json({
            error: `Your account is registered for ${userAccountType === 'house' ? 'properties' : 'vehicles'} only.`,
          });
          return;
        }
        const usage = await getUserUsage(req.user.id);

        if (category === 'vehicle' && usage.vehicles >= limits.maxVehicles) {
          res.status(400).json({
            error: `Upload limit reached: you can post up to ${limits.maxVehicles} vehicle(s). Contact admin or remove an existing vehicle.`,
          });
          return;
        }
        if (category === 'house' && usage.houses >= limits.maxHouses) {
          res.status(400).json({
            error: `Upload limit reached: you can post up to ${limits.maxHouses} property listing(s). Contact admin or remove an existing property.`,
          });
          return;
        }
        if (files.length > limits.maxImages) {
          res.status(400).json({
            error: `Image limit exceeded: maximum ${limits.maxImages} image(s) allowed per listing.`,
          });
          return;
        }

        const title = String(req.body.title || '').trim().slice(0, 140);
        const description = String(req.body.description || '').trim().slice(0, 3000);
        const price = Number(req.body.price);
        const priceUnit = ['day', 'week', 'month'].includes(req.body.price_unit)
          ? req.body.price_unit
          : category === 'vehicle'
          ? 'day'
          : 'month';
        const deposit = String(req.body.deposit || '').trim().slice(0, 100);
        const addressLine = String(req.body.address_line || '').trim().slice(0, 220);
        const contactPhone = String(req.body.contact_phone || req.user.phone || '').trim().slice(0, 40);
        const contactWhatsapp = String(req.body.contact_whatsapp || req.user.whatsapp || '').trim().slice(0, 40);
        const status = ['active', 'rented'].includes(req.body.status) ? req.body.status : 'active';

        const provinceId = req.body.province_id ? Number(req.body.province_id) : null;
        const districtId = req.body.district_id ? Number(req.body.district_id) : null;
        const areaId = req.body.area_id ? Number(req.body.area_id) : null;

        if (title.length < 3) {
          res.status(400).json({ error: 'Please enter a listing title (at least 3 characters).' });
          return;
        }
        if (!Number.isFinite(price) || price <= 0 || price > 100_000_000) {
          res.status(400).json({ error: 'Please enter a valid rental price.' });
          return;
        }

        const isLockedVehicle = req.user.role !== 'admin' && category === 'vehicle';
        const ownerHasCoords =
          req.user.lat !== null &&
          req.user.lng !== null &&
          Number.isFinite(Number(req.user.lat)) &&
          Number.isFinite(Number(req.user.lng));
        const googleMapUrl = isLockedVehicle
          ? req.user.google_map_url || ''
          : sanitizeHttpUrl(req.body.google_map_url) || req.user.google_map_url || '';
        const fromUrl = parseLatLngFields(req.body.lat, req.body.lng, googleMapUrl);
        let lat = isLockedVehicle && ownerHasCoords ? Number(req.user.lat) : fromUrl.lat;
        let lng = isLockedVehicle && ownerHasCoords ? Number(req.user.lng) : fromUrl.lng;
        const resolvedArea = areaId ? await db.get('SELECT * FROM areas WHERE id = ?', areaId) : null;

        if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
          if (ownerHasCoords) {
            lat = Number(req.user.lat);
            lng = Number(req.user.lng);
          } else {
            const settings = await getSettings(db);
            lat = resolvedArea && resolvedArea.lat ? Number(resolvedArea.lat) : Number(settings.map_default_lat || 7.1265);
            lng = resolvedArea && resolvedArea.lng ? Number(resolvedArea.lng) : Number(settings.map_default_lng || 80.0706);
          }
        }

        const resolvedDistrictId = resolvedArea ? resolvedArea.district_id : districtId || null;
        let resolvedProvinceId = provinceId || null;
        if (resolvedDistrictId && !resolvedProvinceId) {
          const dRow = await db.get('SELECT province_id FROM districts WHERE id = ?', resolvedDistrictId);
          if (dRow) resolvedProvinceId = dRow.province_id;
        }

        const details = parseDetailsInput(category, req.body.details);
        const isFeatured =
          req.user.role === 'admin' && (req.body.is_featured === '1' || req.body.is_featured === 'true')
            ? 1
            : 0;

        for (const f of files) {
          uploadedUrls.push(await uploadToCloud(f, 'listings'));
        }

        const insertRes = await db.run(
          `INSERT INTO listings
            (user_id, category, title, description, price, price_unit, deposit, status, is_featured,
             province_id, district_id, area_id, address_line, lat, lng, google_map_url, contact_phone, contact_whatsapp, details_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          req.user.id,
          category,
          title,
          description,
          price,
          priceUnit,
          deposit,
          status,
          isFeatured,
          resolvedProvinceId,
          resolvedDistrictId,
          resolvedArea ? resolvedArea.id : null,
          addressLine,
          lat,
          lng,
          googleMapUrl,
          contactPhone,
          contactWhatsapp,
          JSON.stringify(details)
        );

        const listingId = insertRes.lastInsertRowid;
        for (let idx = 0; idx < uploadedUrls.length; idx++) {
          await db.run(
            'INSERT INTO listing_images (listing_id, image_url, sort_order) VALUES (?, ?, ?)',
            listingId,
            uploadedUrls[idx],
            idx
          );
        }

        const created = await db.get(
          `SELECT l.*, a.name AS area_name, d.name AS district_name, p.name AS province_name,
                  u.name AS owner_name, u.shop_name AS owner_shop_name, u.avatar_url AS owner_avatar,
                  u.is_shop AS owner_is_shop, u.is_featured_shop AS owner_is_featured_shop, u.is_verified AS owner_is_verified
           FROM listings l
           JOIN users u ON u.id = l.user_id
           LEFT JOIN areas a ON a.id = l.area_id
           LEFT JOIN districts d ON d.id = l.district_id
           LEFT JOIN provinces p ON p.id = l.province_id
           WHERE l.id = ?`,
          listingId
        );

        invalidatePublicCache();
        res.status(201).json({
          listing: (await hydrateListings([created]))[0],
          usage: await getUserUsage(req.user.id),
        });
      });
    } catch (e) {
      for (const u of uploadedUrls) await deleteByUrl(u);
      console.error('Create listing error:', e);
      if (!res.headersSent) res.status(500).json({ error: 'Could not save listing.' });
    }
  });
}));

app.put('/api/listings/:id', requireAuth, uploadMutationLimiter, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await db.get('SELECT * FROM listings WHERE id = ?', id);
  if (!existing) return res.status(404).json({ error: 'Listing not found.' });
  if (req.user.role !== 'admin' && existing.user_id !== req.user.id) {
    return res.status(403).json({ error: 'You do not have permission to edit this listing.' });
  }

  const limits = await getUserLimits(db, req.user);
  uploadListingImages.array('images', 12)(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message });
    const files = req.files || [];
    const sizeErr = enforceUserPhotoSize(files, req.user);
    if (sizeErr) return res.status(400).json({ error: sizeErr });
    const uploadedUrls = [];
    try {
      let removeIds = [];
      if (req.body.remove_image_ids) {
        try {
          removeIds = JSON.parse(req.body.remove_image_ids);
          if (!Array.isArray(removeIds)) removeIds = [];
        } catch {
          removeIds = [];
        }
      }

      const currentImgs = await db.all(
        'SELECT id, image_url FROM listing_images WHERE listing_id = ?',
        id
      );
      const removeSet = new Set(removeIds.map(Number));
      const keptImgs = currentImgs.filter((img) => !removeSet.has(img.id));

      if (keptImgs.length + files.length > limits.maxImages) {
        return res.status(400).json({
          error: `Image limit exceeded: maximum ${limits.maxImages} image(s) allowed per listing.`,
        });
      }

      const title = String(req.body.title ?? existing.title).trim();
      const description = String(req.body.description ?? existing.description).trim();
      const price = req.body.price !== undefined ? Number(req.body.price) : existing.price;
      const priceUnit = ['day', 'week', 'month'].includes(req.body.price_unit)
        ? req.body.price_unit
        : existing.price_unit;
      const deposit = String(req.body.deposit ?? existing.deposit ?? '').trim();
      const addressLine = String(req.body.address_line ?? existing.address_line ?? '').trim();
      const contactPhone = String(req.body.contact_phone ?? existing.contact_phone ?? '').trim();
      const contactWhatsapp = String(req.body.contact_whatsapp ?? existing.contact_whatsapp ?? '').trim();

      const allowedStatuses =
        req.user.role === 'admin' ? ['active', 'rented', 'pending', 'hidden'] : ['active', 'rented', 'hidden'];
      const status = allowedStatuses.includes(req.body.status) ? req.body.status : existing.status;

      const areaId = req.body.area_id !== undefined ? Number(req.body.area_id) || null : existing.area_id;
      const districtId =
        req.body.district_id !== undefined ? Number(req.body.district_id) || null : existing.district_id;
      const provinceId =
        req.body.province_id !== undefined ? Number(req.body.province_id) || null : existing.province_id;

      const isLockedVehicleUpd = req.user.role !== 'admin' && existing.category === 'vehicle';
      const ownerHasCoordsUpd =
        req.user.lat !== null &&
        req.user.lng !== null &&
        Number.isFinite(Number(req.user.lat)) &&
        Number.isFinite(Number(req.user.lng));
      const googleMapUrl = isLockedVehicleUpd
        ? req.user.google_map_url || existing.google_map_url || ''
        : req.body.google_map_url !== undefined
        ? sanitizeHttpUrl(req.body.google_map_url)
        : existing.google_map_url || '';
      const fromUrlUpd = parseLatLngFields(req.body.lat, req.body.lng, googleMapUrl);
      const lat =
        isLockedVehicleUpd && ownerHasCoordsUpd
          ? Number(req.user.lat)
          : fromUrlUpd.lat !== null
          ? fromUrlUpd.lat
          : existing.lat;
      const lng =
        isLockedVehicleUpd && ownerHasCoordsUpd
          ? Number(req.user.lng)
          : fromUrlUpd.lng !== null
          ? fromUrlUpd.lng
          : existing.lng;

      const details =
        req.body.details !== undefined
          ? parseDetailsInput(existing.category, req.body.details)
          : JSON.parse(existing.details_json || '{}');

      const isFeatured =
        req.user.role === 'admin' && req.body.is_featured !== undefined
          ? req.body.is_featured === '1' || req.body.is_featured === 'true' || req.body.is_featured === true
            ? 1
            : 0
          : existing.is_featured;

      if (title.length < 3) return res.status(400).json({ error: 'Title must be at least 3 characters.' });
      if (!Number.isFinite(price) || price <= 0) return res.status(400).json({ error: 'Please enter a valid price.' });

      for (const f of files) {
        uploadedUrls.push(await uploadToCloud(f, 'listings'));
      }

      await db.run(
        `UPDATE listings
         SET title = ?, description = ?, price = ?, price_unit = ?, deposit = ?, status = ?, is_featured = ?,
             province_id = ?, district_id = ?, area_id = ?, address_line = ?,
             lat = ?, lng = ?, google_map_url = ?, contact_phone = ?, contact_whatsapp = ?,
             details_json = ?, updated_at = datetime('now')
         WHERE id = ?`,
        title,
        description,
        price,
        priceUnit,
        deposit,
        status,
        isFeatured,
        provinceId,
        districtId,
        areaId,
        addressLine,
        Number.isFinite(lat) ? lat : existing.lat,
        Number.isFinite(lng) ? lng : existing.lng,
        googleMapUrl,
        contactPhone,
        contactWhatsapp,
        JSON.stringify(details),
        id
      );

      for (const img of currentImgs) {
        if (removeSet.has(img.id)) {
          await db.run('DELETE FROM listing_images WHERE id = ?', img.id);
          await deleteByUrl(img.image_url);
        }
      }

      const maxSort = keptImgs.length;
      for (let idx = 0; idx < uploadedUrls.length; idx++) {
        await db.run(
          'INSERT INTO listing_images (listing_id, image_url, sort_order) VALUES (?, ?, ?)',
          id,
          uploadedUrls[idx],
          maxSort + idx
        );
      }

      const updated = await db.get(
        `SELECT l.*, a.name AS area_name, d.name AS district_name, p.name AS province_name,
                u.name AS owner_name, u.shop_name AS owner_shop_name, u.avatar_url AS owner_avatar,
                u.is_shop AS owner_is_shop, u.is_featured_shop AS owner_is_featured_shop, u.is_verified AS owner_is_verified
         FROM listings l
         JOIN users u ON u.id = l.user_id
         LEFT JOIN areas a ON a.id = l.area_id
         LEFT JOIN districts d ON d.id = l.district_id
         LEFT JOIN provinces p ON p.id = l.province_id
         WHERE l.id = ?`,
        id
      );

      invalidatePublicCache();
      res.json({ listing: (await hydrateListings([updated]))[0] });
    } catch (e) {
      for (const u of uploadedUrls) await deleteByUrl(u);
      console.error('Update listing error:', e);
      res.status(500).json({ error: 'Could not update listing.' });
    }
  });
}));

app.patch('/api/listings/:id/status', requireAuth, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid listing ID.' });
  }
  const existing = await db.get('SELECT id, user_id, status FROM listings WHERE id = ?', id);
  if (!existing) return res.status(404).json({ error: 'Listing not found.' });
  if (req.user.role !== 'admin' && existing.user_id !== req.user.id) {
    return res.status(403).json({ error: 'You do not have permission to update this listing.' });
  }
  const allowedStatuses =
    req.user.role === 'admin' ? ['active', 'rented', 'pending', 'hidden'] : ['active', 'rented', 'hidden'];
  const nextStatus = String(req.body?.status || '').trim().toLowerCase();
  if (!allowedStatuses.includes(nextStatus)) {
    return res.status(400).json({ error: 'Invalid listing status.' });
  }
  if (req.user.role !== 'admin' && existing.status === 'pending') {
    return res.status(403).json({ error: 'Pending listings must be approved by admin first.' });
  }
  await db.run(
    "UPDATE listings SET status = ?, updated_at = datetime('now') WHERE id = ?",
    nextStatus,
    id
  );
  invalidatePublicCache();
  res.json({ ok: true, id, status: nextStatus });
}));

app.delete('/api/listings/:id', requireAuth, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid listing ID.' });
  }
  const existing = await db.get('SELECT * FROM listings WHERE id = ?', id);
  if (!existing) return res.status(404).json({ error: 'Listing not found.' });
  if (req.user.role !== 'admin' && existing.user_id !== req.user.id) {
    return res.status(403).json({ error: 'You do not have permission to delete this listing.' });
  }
  const imgs = await db.all('SELECT image_url FROM listing_images WHERE listing_id = ?', id);
  await db.batch([
    { sql: 'DELETE FROM listing_images WHERE listing_id = ?', args: [id] },
    { sql: 'DELETE FROM listings WHERE id = ?', args: [id] },
  ]);
  for (const img of imgs) await deleteByUrl(img.image_url);
  invalidatePublicCache();
  res.json({ ok: true });
}));

// =========================================================
// CONTACT FORM
// =========================================================

app.post('/api/contact', contactLimiter, asyncHandler(async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 120);
  const email = String(req.body.email || '').trim().slice(0, 160);
  const phone = String(req.body.phone || '').trim().slice(0, 40);
  const subject = String(req.body.subject || '').trim().slice(0, 140);
  const message = String(req.body.message || '').trim().slice(0, 2500);

  if (name.length < 2) return res.status(400).json({ error: 'Please enter your name.' });
  if (message.length < 5) return res.status(400).json({ error: 'Please enter your message.' });

  await db.run(
    'INSERT INTO contact_messages (name, email, phone, subject, message) VALUES (?, ?, ?, ?, ?)',
    name,
    email,
    phone,
    subject,
    message
  );

  res.status(201).json({ ok: true, message: 'Thank you. Your message has been sent.' });
}));

// =========================================================
// ADMIN API
// =========================================================

let cloudinaryUsageCache = { data: null, ts: 0 };

async function getCloudinaryStorageSummary() {
  const now = Date.now();
  if (cloudinaryUsageCache.data && now - cloudinaryUsageCache.ts < 5 * 60 * 1000) {
    return cloudinaryUsageCache.data;
  }
  const fallback = { configured: isCloudinaryConfigured(), usedBytes: 0, limitBytes: 25 * 1024 * 1024 * 1024, objects: 0, plan: 'Free', error: null };
  if (!isCloudinaryConfigured()) return fallback;
  try {
    const { cloudinary } = require('./cloudinary');
    const u = await Promise.race([
      cloudinary.api.usage(),
      new Promise((_, rej) => setTimeout(() => rej(new Error('Usage check timed out')), 3000)),
    ]);
    const usedBytes = Number(u?.storage?.usage || 0);
    const limitCredits = Number(u?.credits?.limit || 25);
    const limitBytes = Math.max(1, limitCredits) * 1024 * 1024 * 1024;
    const data = {
      configured: true,
      usedBytes,
      limitBytes,
      objects: Number(u?.objects?.usage ?? u?.resources ?? 0),
      plan: String(u?.plan || 'Free'),
      error: null,
    };
    cloudinaryUsageCache = { data, ts: now };
    return data;
  } catch (err) {
    return cloudinaryUsageCache.data || { ...fallback, error: err?.message || 'Unavailable' };
  }
}

app.get('/api/admin/overview', requireAdmin, asyncHandler(async (_req, res) => {
  const [
    total,
    activeCount,
    v,
    h,
    f,
    u,
    fs,
    pa,
    um,
    ar,
    bn,
    settings,
    statusRows,
    viewsRows,
    areaRows,
    approvalRows,
    typeRows,
    verifiedRow,
    monthRows,
    pageCountRow,
    pageSizeRow,
    tableCountRow,
    recentListings,
    recentMessages,
    cloudinaryStorage,
  ] = await Promise.all([
    db.get('SELECT COUNT(*) AS cnt FROM listings'),
    db.get("SELECT COUNT(*) AS cnt FROM listings WHERE status = 'active'"),
    db.get("SELECT COUNT(*) AS cnt FROM listings WHERE category = 'vehicle'"),
    db.get("SELECT COUNT(*) AS cnt FROM listings WHERE category = 'house'"),
    db.get('SELECT COUNT(*) AS cnt FROM listings WHERE is_featured = 1'),
    db.get("SELECT COUNT(*) AS cnt FROM users WHERE role != 'admin'"),
    db.get("SELECT COUNT(*) AS cnt FROM users WHERE role != 'admin' AND is_featured_shop = 1"),
    db.get("SELECT COUNT(*) AS cnt FROM users WHERE role != 'admin' AND approval_status = 'pending'"),
    db.get('SELECT COUNT(*) AS cnt FROM contact_messages WHERE is_read = 0'),
    db.get('SELECT COUNT(*) AS cnt FROM areas'),
    db.get('SELECT COUNT(*) AS cnt FROM ad_banners WHERE is_active = 1'),
    getSettings(db),
    db.all('SELECT status, COUNT(*) AS cnt FROM listings GROUP BY status'),
    db.all('SELECT category, COALESCE(SUM(views), 0) AS views FROM listings GROUP BY category'),
    db.all(
      `SELECT COALESCE(a.name, 'Unassigned') AS name,
              SUM(CASE WHEN l.category = 'vehicle' THEN 1 ELSE 0 END) AS vehicles,
              SUM(CASE WHEN l.category = 'house' THEN 1 ELSE 0 END) AS houses,
              COUNT(*) AS total
       FROM listings l
       LEFT JOIN areas a ON a.id = l.area_id
       GROUP BY l.area_id
       ORDER BY total DESC, name ASC
       LIMIT 8`
    ),
    db.all("SELECT approval_status, COUNT(*) AS cnt FROM users WHERE role != 'admin' GROUP BY approval_status"),
    db.all("SELECT account_type, COUNT(*) AS cnt FROM users WHERE role != 'admin' GROUP BY account_type"),
    db.get("SELECT COUNT(*) AS cnt FROM users WHERE role != 'admin' AND is_verified = 1"),
    db.all(
      `SELECT strftime('%Y-%m', created_at) AS month,
              SUM(CASE WHEN category = 'vehicle' THEN 1 ELSE 0 END) AS vehicles,
              SUM(CASE WHEN category = 'house' THEN 1 ELSE 0 END) AS houses,
              COUNT(*) AS total
       FROM listings
       WHERE created_at IS NOT NULL
       GROUP BY month
       ORDER BY month ASC`
    ),
    db.get('PRAGMA page_count').catch(() => ({ page_count: 0 })),
    db.get('PRAGMA page_size').catch(() => ({ page_size: 4096 })),
    db.get("SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").catch(() => ({ cnt: 0 })),
    db.all(
      `SELECT l.id, l.title, l.category, l.price, l.price_unit, l.status, l.created_at,
              a.name AS area_name,
              (SELECT image_url FROM listing_images li WHERE li.listing_id = l.id ORDER BY li.sort_order ASC, li.id ASC LIMIT 1) AS thumbnail
       FROM listings l
       LEFT JOIN areas a ON a.id = l.area_id
       ORDER BY l.created_at DESC, l.id DESC
       LIMIT 5`
    ),
    db.all(
      `SELECT id, name, email, subject, message, is_read, created_at
       FROM contact_messages
       ORDER BY created_at DESC, id DESC
       LIMIT 5`
    ),
    getCloudinaryStorageSummary(),
  ]);

  const tursoUsedBytes = Number(pageCountRow?.page_count || 0) * Number(pageSizeRow?.page_size || 4096);
  const tursoLimitBytes = 5 * 1024 * 1024 * 1024;

  const listingsByStatus = { active: 0, rented: 0, pending: 0, hidden: 0 };
  for (const r of statusRows) {
    if (r.status in listingsByStatus) listingsByStatus[r.status] = Number(r.cnt || 0);
  }

  const viewsByCategory = { vehicle: 0, house: 0 };
  for (const r of viewsRows) {
    if (r.category in viewsByCategory) viewsByCategory[r.category] = Number(r.views || 0);
  }

  const usersByApproval = { approved: 0, pending: 0, denied: 0 };
  for (const r of approvalRows) {
    if (r.approval_status in usersByApproval) usersByApproval[r.approval_status] = Number(r.cnt || 0);
  }

  const usersByType = { vehicle: 0, house: 0, both: 0, verified: Number(verifiedRow?.cnt || 0) };
  for (const r of typeRows) {
    if (r.account_type === 'vehicle' || r.account_type === 'house' || r.account_type === 'both') {
      usersByType[r.account_type] = Number(r.cnt || 0);
    }
  }

  const monthMap = new Map();
  for (const r of monthRows) {
    if (r.month) {
      monthMap.set(r.month, {
        vehicles: Number(r.vehicles || 0),
        houses: Number(r.houses || 0),
        total: Number(r.total || 0),
      });
    }
  }
  const listingsByMonth = [];
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const entry = monthMap.get(key) || { vehicles: 0, houses: 0, total: 0 };
    listingsByMonth.push({
      month: key,
      label: `${monthNames[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`,
      vehicles: entry.vehicles,
      houses: entry.houses,
      total: entry.total,
    });
  }

  res.json({
    counts: {
      totalListings: total.cnt,
      activeListings: activeCount.cnt,
      vehicles: v.cnt,
      houses: h.cnt,
      featuredListings: f.cnt,
      users: u.cnt,
      featuredShops: fs.cnt,
      pendingApprovals: pa.cnt,
      unreadMessages: um.cnt,
      areas: ar.cnt,
      banners: bn.cnt,
    },
    storage: {
      turso: {
        usedBytes: tursoUsedBytes,
        limitBytes: tursoLimitBytes,
        tables: Number(tableCountRow?.cnt || 0),
      },
      cloudinary: cloudinaryStorage,
    },
    recentListings,
    recentMessages: recentMessages.map((m) => ({ ...m, is_read: Boolean(m.is_read) })),
    charts: {
      listingsByCategory: { vehicle: Number(v.cnt || 0), house: Number(h.cnt || 0) },
      listingsByStatus,
      viewsByCategory,
      listingsByArea: areaRows.map((r) => ({
        name: r.name,
        vehicles: Number(r.vehicles || 0),
        houses: Number(r.houses || 0),
        total: Number(r.total || 0),
      })),
      usersByApproval,
      usersByType,
      listingsByMonth,
    },
    settings,
  });
}));

app.get('/api/admin/settings', requireAdmin, asyncHandler(async (_req, res) => {
  res.json({ settings: await getSettings(db) });
}));

app.put('/api/admin/settings', requireAdmin, asyncHandler(async (req, res) => {
  const allowed = [
    'site_name',
    'site_tagline',
    'hero_title',
    'hero_subtitle',
    'hero_text_line1',
    'hero_text_line2',
    'hero_text_line3',
    'hero_show_overlay_text',
    'hero_mobile_text_theme',
    'hero_desktop_text_theme',
    'max_vehicles_per_user',
    'max_houses_per_user',
    'max_images_per_listing',
    'map_default_lat',
    'map_default_lng',
    'map_default_zoom',
    'contact_phone',
    'contact_email',
    'contact_address',
    'contact_hours',
    'about_intro',
    'about_body',
  ];

  for (const key of allowed) {
    if (req.body[key] === undefined) continue;
    let val = String(req.body[key]).trim();
    if (['hero_text_line1', 'hero_text_line2', 'hero_text_line3'].includes(key)) {
      val = val.slice(0, 60);
    }
    if (key === 'hero_show_overlay_text') {
      val = val === '0' || val === 'false' ? '0' : '1';
    }
    if (key === 'hero_mobile_text_theme' || key === 'hero_desktop_text_theme') {
      val = val === 'light' ? 'light' : 'dark';
    }
    if (['max_vehicles_per_user', 'max_houses_per_user', 'max_images_per_listing'].includes(key)) {
      const n = Math.floor(Number(val));
      if (!Number.isFinite(n) || n < 1 || n > 100) {
        return res.status(400).json({ error: `${key} must be a number between 1 and 100.` });
      }
      val = String(n);
    }
    if (key === 'map_default_lat' || key === 'map_default_lng') {
      const n = Number(val);
      if (!Number.isFinite(n)) {
        return res.status(400).json({ error: `${key} must be a valid coordinate.` });
      }
      val = String(n);
    }
    if (key === 'map_default_zoom') {
      const n = Math.floor(Number(val));
      if (!Number.isFinite(n) || n < 6 || n > 19) {
        return res.status(400).json({ error: 'Map zoom must be between 6 and 19.' });
      }
      val = String(n);
    }
    await setSetting(db, key, val);
  }
  invalidatePublicCache('settings', 'sitemap');
  res.json({ settings: await getSettings(db) });
}));

app.put('/api/admin/password', requireAdmin, loginIpLimiter, asyncHandler(async (req, res) => {
  const currentPassword = String(req.body.current_password || '');
  const newPassword = String(req.body.new_password || '');
  if (!currentPassword) {
    return res.status(400).json({ error: 'Please enter your current password.' });
  }
  if (newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters.' });
  }
  if (newPassword.length > 128) {
    return res.status(400).json({ error: 'Password is too long.' });
  }

  const row = await db.get('SELECT id, password_hash FROM users WHERE id = ?', req.user.id);
  if (!row || !verifyPassword(currentPassword, row.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }

  const { parseCookies, SESSION_COOKIE } = require('./auth');
  const currentToken = parseCookies(req.headers.cookie)[SESSION_COOKIE] || '';
  await db.batch([
    { sql: 'UPDATE users SET password_hash = ? WHERE id = ?', args: [hashPassword(newPassword), req.user.id] },
    currentToken
      ? { sql: 'DELETE FROM sessions WHERE user_id = ? AND token != ?', args: [req.user.id, currentToken] }
      : { sql: 'DELETE FROM sessions WHERE user_id = ?', args: [req.user.id] },
  ]);

  res.json({ ok: true, message: 'Password updated successfully.' });
}));

function normalizeHeroSlideEntry(item) {
  if (typeof item === 'string') {
    const url = sanitizeHttpUrl(item);
    return url ? { url, line1: '', line2: '', line3: '', show_text: null, theme: '' } : null;
  }
  if (!item || typeof item !== 'object') return null;
  const url = sanitizeHttpUrl(item.url);
  if (!url) return null;
  const showRaw = item.show_text;
  const showText =
    showRaw === true || showRaw === '1' || showRaw === 1
      ? true
      : showRaw === false || showRaw === '0' || showRaw === 0
      ? false
      : null;
  const theme = item.theme === 'dark' || item.theme === 'light' ? item.theme : '';
  return {
    url,
    line1: String(item.line1 || '').trim().slice(0, 60),
    line2: String(item.line2 || '').trim().slice(0, 60),
    line3: String(item.line3 || '').trim().slice(0, 60),
    show_text: showText,
    theme,
  };
}

function parseHeroSlidesList(rawJson, legacyUrl) {
  let list = [];
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed)) {
        list = parsed.map(normalizeHeroSlideEntry).filter(Boolean);
      }
    } catch {
      list = [];
    }
  }
  if (!list.length && legacyUrl) {
    const entry = normalizeHeroSlideEntry(legacyUrl);
    if (entry) list.push(entry);
  }
  return list.slice(0, 10);
}

async function readHeroSlides(variant) {
  const arrKey = `hero_${variant}_images`;
  const singleKey = `hero_${variant}_image`;
  const [arrRow, singleRow] = await Promise.all([
    db.get('SELECT value FROM settings WHERE key = ?', arrKey),
    db.get('SELECT value FROM settings WHERE key = ?', singleKey),
  ]);
  return parseHeroSlidesList(arrRow?.value || '', singleRow?.value || '');
}

async function saveHeroSlides(variant, list) {
  const clean = (Array.isArray(list) ? list : [])
    .map(normalizeHeroSlideEntry)
    .filter(Boolean)
    .slice(0, 10);
  await setSetting(db, `hero_${variant}_images`, JSON.stringify(clean));
  await setSetting(db, `hero_${variant}_image`, clean[0]?.url || '');
  invalidatePublicCache('settings');
  return clean;
}

for (const variant of ['mobile']) {
  app.post(`/api/admin/settings/hero-${variant}-images`, requireAdmin, (req, res) => {
    uploadBannerImage.array('images', 10)(req, res, async (err) => {
      if (err) return res.status(400).json({ error: err.message });
      const files = req.files || [];
      if (!files.length) return res.status(400).json({ error: 'Please select at least one image file to upload.' });
      const uploaded = [];
      try {
        const current = await readHeroSlides(variant);
        if (current.length + files.length > 10) {
          return res.status(400).json({ error: `Maximum 10 ${variant} hero slides allowed (currently ${current.length}).` });
        }
        for (const f of files) {
          uploaded.push(await uploadToCloud(f, 'branding'));
        }
        const addedEntries = uploaded.map((url) => normalizeHeroSlideEntry(url)).filter(Boolean);
        const next = await saveHeroSlides(variant, [...current, ...addedEntries]);
        res.status(201).json({ images: next, settings: await getSettings(db) });
      } catch (e) {
        for (const u of uploaded) await deleteByUrl(u);
        console.error(`Upload ${variant} hero slides error:`, e);
        res.status(500).json({ error: e.message || `Could not upload ${variant} hero images.` });
      }
    });
  });

  app.put(`/api/admin/settings/hero-${variant}-images/meta`, requireAdmin, asyncHandler(async (req, res) => {
    const targetUrl = sanitizeHttpUrl(req.body?.url || '');
    if (!targetUrl) return res.status(400).json({ error: 'Slide URL is required.' });
    const current = await readHeroSlides(variant);
    const idx = current.findIndex((s) => s.url === targetUrl);
    if (idx === -1) return res.status(404).json({ error: 'Slide not found.' });
    const updated = normalizeHeroSlideEntry({
      url: targetUrl,
      line1: req.body?.line1 ?? '',
      line2: req.body?.line2 ?? '',
      line3: req.body?.line3 ?? '',
      show_text: req.body?.show_text === '' || req.body?.show_text === undefined ? null : req.body.show_text,
      theme: req.body?.theme ?? '',
    });
    const next = current.slice();
    next[idx] = updated;
    const saved = await saveHeroSlides(variant, next);
    res.json({ images: saved, settings: await getSettings(db) });
  }));

  app.put(`/api/admin/settings/hero-${variant}-images/order`, requireAdmin, asyncHandler(async (req, res) => {
    const urls = Array.isArray(req.body?.urls) ? req.body.urls.map((u) => sanitizeHttpUrl(u)).filter(Boolean) : null;
    if (!urls) return res.status(400).json({ error: 'Invalid slide order payload.' });
    const current = await readHeroSlides(variant);
    const byUrl = new Map(current.map((s) => [s.url, s]));
    if (urls.length !== current.length || !urls.every((u) => byUrl.has(u))) {
      return res.status(400).json({ error: 'Slide order must match existing slides.' });
    }
    const next = await saveHeroSlides(variant, urls.map((u) => byUrl.get(u)));
    res.json({ images: next, settings: await getSettings(db) });
  }));

  app.delete(`/api/admin/settings/hero-${variant}-images`, requireAdmin, asyncHandler(async (req, res) => {
    const targetUrl = sanitizeHttpUrl(req.body?.url || req.query?.url || '');
    if (!targetUrl) return res.status(400).json({ error: 'Slide URL is required.' });
    const current = await readHeroSlides(variant);
    if (!current.some((s) => s.url === targetUrl)) {
      return res.status(404).json({ error: 'Slide not found.' });
    }
    const next = await saveHeroSlides(variant, current.filter((s) => s.url !== targetUrl));
    await deleteByUrl(targetUrl);
    res.json({ ok: true, images: next, settings: await getSettings(db) });
  }));
}

app.post('/api/admin/settings/hero-desktop-image', requireAdmin, (req, res) => {
  uploadBannerImage.single('image')(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'Please select an image file to upload.' });
    try {
      const existing = await db.get('SELECT value FROM settings WHERE key = ?', 'hero_desktop_image');
      const oldUrl = existing?.value || '';
      const newUrl = await uploadToCloud(req.file, 'branding');
      await setSetting(db, 'hero_desktop_image', newUrl);
      await setSetting(db, 'hero_desktop_images', '');
      if (oldUrl && oldUrl !== newUrl) await deleteByUrl(oldUrl);
      invalidatePublicCache('settings');
      res.json({ url: newUrl, settings: await getSettings(db) });
    } catch (e) {
      console.error('Upload desktop hero image error:', e);
      res.status(500).json({ error: e.message || 'Could not upload desktop hero image.' });
    }
  });
});

app.delete('/api/admin/settings/hero-desktop-image', requireAdmin, asyncHandler(async (_req, res) => {
  const existing = await db.get('SELECT value FROM settings WHERE key = ?', 'hero_desktop_image');
  const oldUrl = existing?.value || '';
  await setSetting(db, 'hero_desktop_image', '');
  await setSetting(db, 'hero_desktop_images', '');
  if (oldUrl) await deleteByUrl(oldUrl);
  invalidatePublicCache('settings');
  res.json({ ok: true, settings: await getSettings(db) });
}));

app.post('/api/admin/settings/hero-mobile-image', requireAdmin, (req, res) => {
  uploadBannerImage.single('image')(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'Please select an image file to upload.' });
    try {
      const existing = await db.get('SELECT value FROM settings WHERE key = ?', 'hero_mobile_image');
      const oldUrl = existing?.value || '';
      const newUrl = await uploadToCloud(req.file, 'branding');
      await setSetting(db, 'hero_mobile_image', newUrl);
      if (oldUrl && oldUrl !== newUrl) await deleteByUrl(oldUrl);
      invalidatePublicCache('settings');
      res.json({ url: newUrl, settings: await getSettings(db) });
    } catch (e) {
      console.error('Upload mobile hero image error:', e);
      res.status(500).json({ error: e.message || 'Could not upload mobile hero image.' });
    }
  });
});

app.delete('/api/admin/settings/hero-mobile-image', requireAdmin, asyncHandler(async (_req, res) => {
  const existing = await db.get('SELECT value FROM settings WHERE key = ?', 'hero_mobile_image');
  const oldUrl = existing?.value || '';
  await setSetting(db, 'hero_mobile_image', '');
  if (oldUrl) await deleteByUrl(oldUrl);
  invalidatePublicCache('settings');
  res.json({ ok: true, settings: await getSettings(db) });
}));

app.get('/api/admin/listings', requireAdmin, asyncHandler(async (req, res) => {
  const { clause, params } = buildListingFilterSQL(req.query, { publicOnly: false });
  const rows = await db.all(
    `SELECT l.*,
            a.name AS area_name, d.name AS district_name, p.name AS province_name,
            u.name AS owner_name, u.shop_name AS owner_shop_name, u.avatar_url AS owner_avatar,
            u.is_shop AS owner_is_shop, u.is_featured_shop AS owner_is_featured_shop, u.is_verified AS owner_is_verified
     FROM listings l
     JOIN users u ON u.id = l.user_id
     LEFT JOIN areas a ON a.id = l.area_id
     LEFT JOIN districts d ON d.id = l.district_id
     LEFT JOIN provinces p ON p.id = l.province_id
     ${clause}
     ORDER BY l.created_at DESC, l.id DESC`,
    ...params
  );
  res.json({ listings: await hydrateListings(rows) });
}));

app.patch('/api/admin/listings/:id', requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid listing ID.' });
  }
  const existing = await db.get('SELECT * FROM listings WHERE id = ?', id);
  if (!existing) return res.status(404).json({ error: 'Listing not found.' });

  const isFeatured =
    req.body.is_featured !== undefined ? (req.body.is_featured ? 1 : 0) : existing.is_featured;
  if (req.body.status !== undefined && !['active', 'rented', 'pending', 'hidden'].includes(req.body.status)) {
    return res.status(400).json({ error: 'Invalid listing status.' });
  }
  const status = req.body.status !== undefined ? req.body.status : existing.status;

  let lat = existing.lat;
  let lng = existing.lng;
  if (req.body.lat !== undefined) {
    const n = Number(req.body.lat);
    if (!Number.isFinite(n) || n < -90 || n > 90) {
      return res.status(400).json({ error: 'Latitude must be between -90 and 90.' });
    }
    lat = n;
  }
  if (req.body.lng !== undefined) {
    const n = Number(req.body.lng);
    if (!Number.isFinite(n) || n < -180 || n > 180) {
      return res.status(400).json({ error: 'Longitude must be between -180 and 180.' });
    }
    lng = n;
  }

  let provinceId =
    req.body.province_id !== undefined ? Number(req.body.province_id) || null : existing.province_id;
  let districtId =
    req.body.district_id !== undefined ? Number(req.body.district_id) || null : existing.district_id;
  const areaId = req.body.area_id !== undefined ? Number(req.body.area_id) || null : existing.area_id;
  if (areaId) {
    const areaRow = await db.get(
      `SELECT a.district_id, d.province_id
       FROM areas a
       JOIN districts d ON d.id = a.district_id
       WHERE a.id = ?`,
      areaId
    );
    if (areaRow) {
      districtId = areaRow.district_id;
      provinceId = areaRow.province_id;
    }
  }
  const addressLine =
    req.body.address_line !== undefined ? String(req.body.address_line).trim() : existing.address_line;

  await db.run(
    `UPDATE listings
     SET is_featured = ?, status = ?, lat = ?, lng = ?,
         province_id = ?, district_id = ?, area_id = ?, address_line = ?,
         updated_at = datetime('now')
     WHERE id = ?`,
    isFeatured,
    status,
    lat,
    lng,
    provinceId,
    districtId,
    areaId,
    addressLine,
    id
  );

  const updated = await db.get(
    `SELECT l.*, a.name AS area_name, d.name AS district_name, p.name AS province_name,
            u.name AS owner_name, u.shop_name AS owner_shop_name, u.avatar_url AS owner_avatar,
            u.is_shop AS owner_is_shop, u.is_featured_shop AS owner_is_featured_shop, u.is_verified AS owner_is_verified
     FROM listings l
     JOIN users u ON u.id = l.user_id
     LEFT JOIN areas a ON a.id = l.area_id
     LEFT JOIN districts d ON d.id = l.district_id
     LEFT JOIN provinces p ON p.id = l.province_id
     WHERE l.id = ?`,
    id
  );
  invalidatePublicCache();
  res.json({ listing: (await hydrateListings([updated]))[0] });
}));

app.get('/api/admin/users', requireAdmin, asyncHandler(async (_req, res) => {
  const rows = (
    await db.all(
      `SELECT u.id, u.name, u.email, u.role, u.phone, u.whatsapp, u.shop_name, u.nic_number,
              u.is_shop, u.is_featured_shop, u.is_verified, u.account_type, u.approval_status, u.avatar_url, u.bio, u.area_id,
              u.google_map_url, u.lat, u.lng,
              u.max_vehicles_override, u.max_houses_override, u.status, u.created_at,
              a.name AS area_name,
              (SELECT COUNT(*) FROM listings l WHERE l.user_id = u.id AND l.category = 'vehicle') AS vehicle_count,
              (SELECT COUNT(*) FROM listings l WHERE l.user_id = u.id AND l.category = 'house') AS house_count
       FROM users u
       LEFT JOIN areas a ON a.id = u.area_id
       WHERE u.role != 'admin'
       ORDER BY CASE WHEN u.approval_status = 'pending' THEN 0 ELSE 1 END, u.is_featured_shop DESC, u.id DESC`
    )
  ).map((r) => {
    const o = Object.assign({}, r);
    o.is_shop = Boolean(o.is_shop);
    o.is_featured_shop = Boolean(o.is_featured_shop);
    o.is_verified = Boolean(o.is_verified);
    return o;
  });
  res.json({ users: rows });
}));

app.patch('/api/admin/users/:id', requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }
  const existing = await db.get('SELECT * FROM users WHERE id = ?', id);
  if (!existing) return res.status(404).json({ error: 'User not found.' });

  if (req.body.account_type !== undefined && !['vehicle', 'house', 'both'].includes(req.body.account_type)) {
    return res.status(400).json({ error: 'Invalid account type.' });
  }
  if (req.body.approval_status !== undefined && !['pending', 'approved', 'denied'].includes(req.body.approval_status)) {
    return res.status(400).json({ error: 'Invalid approval status.' });
  }
  if (req.body.role !== undefined && req.body.role !== 'admin' && req.body.role !== 'user') {
    return res.status(400).json({ error: 'Invalid user role.' });
  }
  if (req.body.status !== undefined && req.body.status !== 'active' && req.body.status !== 'suspended') {
    return res.status(400).json({ error: 'Invalid account status.' });
  }

  const isShop = req.body.is_shop !== undefined ? (req.body.is_shop ? 1 : 0) : existing.is_shop;
  const isFeaturedShop =
    req.body.is_featured_shop !== undefined
      ? req.body.is_featured_shop
        ? 1
        : 0
      : existing.is_featured_shop;
  const isVerified =
    req.body.is_verified !== undefined ? (req.body.is_verified ? 1 : 0) : existing.is_verified;
  const accountType = req.body.account_type !== undefined ? req.body.account_type : existing.account_type || 'both';
  const approvalStatus =
    req.body.approval_status !== undefined ? req.body.approval_status : existing.approval_status || 'approved';
  const role = req.body.role !== undefined ? req.body.role : existing.role;
  const status = req.body.status !== undefined ? req.body.status : existing.status;

  const hasCoordUpdate =
    req.body.lat !== undefined || req.body.lng !== undefined || req.body.google_map_url !== undefined;
  let nextGmapUrl = existing.google_map_url || '';
  let nextLat = existing.lat;
  let nextLng = existing.lng;
  if (hasCoordUpdate) {
    nextGmapUrl =
      req.body.google_map_url !== undefined
        ? sanitizeHttpUrl(req.body.google_map_url)
        : existing.google_map_url || '';
    if (req.body.lat === '' || req.body.lat === null) {
      nextLat = null;
    } else if (req.body.lat !== undefined) {
      const la = Number(req.body.lat);
      if (!Number.isFinite(la) || la < -90 || la > 90) {
        return res.status(400).json({ error: 'Latitude must be between -90 and 90.' });
      }
      nextLat = la;
    }
    if (req.body.lng === '' || req.body.lng === null) {
      nextLng = null;
    } else if (req.body.lng !== undefined) {
      const ln = Number(req.body.lng);
      if (!Number.isFinite(ln) || ln < -180 || ln > 180) {
        return res.status(400).json({ error: 'Longitude must be between -180 and 180.' });
      }
      nextLng = ln;
    }
    if ((nextLat === null || nextLng === null) && nextGmapUrl) {
      const extracted = parseLatLngFields(nextLat, nextLng, nextGmapUrl);
      if (nextLat === null && extracted.lat !== null) nextLat = extracted.lat;
      if (nextLng === null && extracted.lng !== null) nextLng = extracted.lng;
    }
  }

  const parseOverride = (v, fallback) => {
    if (v === undefined) return fallback;
    if (v === null || v === '') return null;
    const n = Math.floor(Number(v));
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  const maxVehiclesOverride = parseOverride(
    req.body.max_vehicles_override,
    existing.max_vehicles_override
  );
  const maxHousesOverride = parseOverride(
    req.body.max_houses_override,
    existing.max_houses_override
  );

  if (id === req.user.id && (role !== 'admin' || status !== 'active' || approvalStatus !== 'approved')) {
    return res.status(400).json({ error: 'You cannot demote, deny, or suspend your own admin account.' });
  }

  await db.run(
    `UPDATE users
     SET is_shop = ?, is_featured_shop = ?, is_verified = ?, account_type = ?, approval_status = ?, role = ?, status = ?,
         max_vehicles_override = ?, max_houses_override = ?,
         google_map_url = ?, lat = ?, lng = ?
     WHERE id = ?`,
    isShop,
    isFeaturedShop,
    isVerified,
    accountType,
    approvalStatus,
    role,
    status,
    maxVehiclesOverride,
    maxHousesOverride,
    nextGmapUrl,
    nextLat,
    nextLng,
    id
  );

  // Sync owner's vehicle listings when admin updates their rental coordinates
  if (hasCoordUpdate) {
    if (nextLat !== null && nextLng !== null) {
      await db.run(
        `UPDATE listings
         SET google_map_url = ?, lat = ?, lng = ?, updated_at = datetime('now')
         WHERE user_id = ? AND category = 'vehicle'`,
        nextGmapUrl,
        nextLat,
        nextLng,
        id
      );
    } else if (nextGmapUrl !== (existing.google_map_url || '')) {
      await db.run(
        `UPDATE listings
         SET google_map_url = ?, updated_at = datetime('now')
         WHERE user_id = ? AND category = 'vehicle'`,
        nextGmapUrl,
        id
      );
    }
  }

  if (approvalStatus !== 'approved' || status !== 'active') {
    await db.run('DELETE FROM sessions WHERE user_id = ?', id);
  }
  if (req.body.approval_status === 'approved' || req.body.approval_status === 'denied') {
    await db.run(
      "UPDATE contact_messages SET is_read = 1 WHERE subject = 'New Account Approval' AND LOWER(email) = LOWER(?)",
      existing.email
    );
  }
  if (req.body.is_verified === true || req.body.is_verified === 1 || req.body.is_verified === '1') {
    await db.run(
      "UPDATE contact_messages SET is_read = 1 WHERE subject IN ('Shop Verification Request', 'Rental Verification Request') AND LOWER(email) = LOWER(?)",
      existing.email
    );
  }

  invalidatePublicCache();
  res.json({ ok: true });
}));

app.delete('/api/admin/users/:id', requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }
  if (id === req.user.id) {
    return res.status(400).json({ error: 'You cannot delete your own account.' });
  }
  const user = await db.get('SELECT avatar_url FROM users WHERE id = ?', id);
  if (!user) return res.status(404).json({ error: 'User not found.' });
  const imgs = await db.all(
    'SELECT li.image_url FROM listing_images li JOIN listings l ON l.id = li.listing_id WHERE l.user_id = ?',
    id
  );
  await db.batch([
    { sql: 'DELETE FROM sessions WHERE user_id = ?', args: [id] },
    { sql: 'DELETE FROM listing_images WHERE listing_id IN (SELECT id FROM listings WHERE user_id = ?)', args: [id] },
    { sql: 'DELETE FROM listings WHERE user_id = ?', args: [id] },
    { sql: 'DELETE FROM users WHERE id = ?', args: [id] },
  ]);
  await deleteByUrl(user.avatar_url);
  for (const img of imgs) await deleteByUrl(img.image_url);
  invalidatePublicCache();
  res.json({ ok: true });
}));

// Admin Locations CRUD
app.post('/api/admin/provinces', requireAdmin, asyncHandler(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const sortOrder = Number(req.body.sort_order) || 0;
  if (!name) return res.status(400).json({ error: 'Province name is required.' });
  try {
    const r = await db.run('INSERT INTO provinces (name, sort_order) VALUES (?, ?)', name, sortOrder);
    invalidatePublicCache();
    res.status(201).json({ id: r.lastInsertRowid, locations: await getLocationsTree() });
  } catch {
    res.status(409).json({ error: 'Province already exists.' });
  }
}));

app.put('/api/admin/provinces/:id', requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid province ID.' });
  const existing = await db.get('SELECT * FROM provinces WHERE id = ?', id);
  if (!existing) return res.status(404).json({ error: 'Province not found.' });
  const name = String(req.body.name || '').trim();
  const sortOrder = req.body.sort_order !== undefined ? Number(req.body.sort_order) || 0 : existing.sort_order;
  if (!name) return res.status(400).json({ error: 'Province name is required.' });
  try {
    await db.run('UPDATE provinces SET name = ?, sort_order = ? WHERE id = ?', name, sortOrder, id);
    invalidatePublicCache();
    res.json({ locations: await getLocationsTree() });
  } catch {
    res.status(409).json({ error: 'Province name already exists.' });
  }
}));

app.delete('/api/admin/provinces/:id', requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid province ID.' });
  await db.batch([
    { sql: 'UPDATE listings SET province_id = NULL, district_id = NULL, area_id = NULL WHERE province_id = ?', args: [id] },
    { sql: 'UPDATE users SET area_id = NULL WHERE area_id IN (SELECT a.id FROM areas a JOIN districts d ON d.id = a.district_id WHERE d.province_id = ?)', args: [id] },
    { sql: 'DELETE FROM areas WHERE district_id IN (SELECT id FROM districts WHERE province_id = ?)', args: [id] },
    { sql: 'DELETE FROM districts WHERE province_id = ?', args: [id] },
    { sql: 'DELETE FROM provinces WHERE id = ?', args: [id] },
  ]);
  invalidatePublicCache();
  res.json({ locations: await getLocationsTree() });
}));

app.post('/api/admin/districts', requireAdmin, asyncHandler(async (req, res) => {
  const provinceId = Number(req.body.province_id);
  const name = String(req.body.name || '').trim();
  const sortOrder = Number(req.body.sort_order) || 0;
  if (!provinceId || !name) {
    return res.status(400).json({ error: 'Province and district name are required.' });
  }
  try {
    const r = await db.run(
      'INSERT INTO districts (province_id, name, sort_order) VALUES (?, ?, ?)',
      provinceId,
      name,
      sortOrder
    );
    invalidatePublicCache();
    res.status(201).json({ id: r.lastInsertRowid, locations: await getLocationsTree() });
  } catch {
    res.status(409).json({ error: 'District already exists in that province.' });
  }
}));

app.put('/api/admin/districts/:id', requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid district ID.' });
  const existing = await db.get('SELECT * FROM districts WHERE id = ?', id);
  if (!existing) return res.status(404).json({ error: 'District not found.' });
  const provinceId = Number(req.body.province_id);
  const name = String(req.body.name || '').trim();
  const sortOrder = req.body.sort_order !== undefined ? Number(req.body.sort_order) || 0 : existing.sort_order;
  if (!provinceId || !name) {
    return res.status(400).json({ error: 'Province and district name are required.' });
  }
  try {
    await db.batch([
      { sql: 'UPDATE districts SET province_id = ?, name = ?, sort_order = ? WHERE id = ?', args: [provinceId, name, sortOrder, id] },
      { sql: 'UPDATE listings SET province_id = ? WHERE district_id = ?', args: [provinceId, id] },
    ]);
    invalidatePublicCache();
    res.json({ locations: await getLocationsTree() });
  } catch {
    res.status(409).json({ error: 'District already exists in that province.' });
  }
}));

app.delete('/api/admin/districts/:id', requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid district ID.' });
  await db.batch([
    { sql: 'UPDATE listings SET district_id = NULL, area_id = NULL WHERE district_id = ?', args: [id] },
    { sql: 'UPDATE users SET area_id = NULL WHERE area_id IN (SELECT id FROM areas WHERE district_id = ?)', args: [id] },
    { sql: 'DELETE FROM areas WHERE district_id = ?', args: [id] },
    { sql: 'DELETE FROM districts WHERE id = ?', args: [id] },
  ]);
  invalidatePublicCache();
  res.json({ locations: await getLocationsTree() });
}));

app.post('/api/admin/areas', requireAdmin, asyncHandler(async (req, res) => {
  const districtId = Number(req.body.district_id);
  const name = String(req.body.name || '').trim();
  const lat = req.body.lat !== undefined && req.body.lat !== '' ? Number(req.body.lat) : null;
  const lng = req.body.lng !== undefined && req.body.lng !== '' ? Number(req.body.lng) : null;
  const zoom = Number(req.body.zoom) || 14;
  const sortOrder = Number(req.body.sort_order) || 0;
  if (!districtId || !name) {
    return res.status(400).json({ error: 'District and area name are required.' });
  }
  try {
    const r = await db.run(
      'INSERT INTO areas (district_id, name, lat, lng, zoom, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
      districtId,
      name,
      Number.isFinite(lat) ? lat : null,
      Number.isFinite(lng) ? lng : null,
      zoom,
      sortOrder
    );
    invalidatePublicCache();
    res.status(201).json({ id: r.lastInsertRowid, locations: await getLocationsTree() });
  } catch {
    res.status(409).json({ error: 'Area already exists in that district.' });
  }
}));

app.put('/api/admin/areas/:id', requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid area ID.' });
  const existing = await db.get('SELECT * FROM areas WHERE id = ?', id);
  if (!existing) return res.status(404).json({ error: 'Area not found.' });
  const districtId = Number(req.body.district_id);
  const name = String(req.body.name || '').trim();
  const lat = req.body.lat !== undefined && req.body.lat !== '' ? Number(req.body.lat) : null;
  const lng = req.body.lng !== undefined && req.body.lng !== '' ? Number(req.body.lng) : null;
  const zoom = req.body.zoom !== undefined ? Number(req.body.zoom) || 14 : existing.zoom || 14;
  const sortOrder = req.body.sort_order !== undefined ? Number(req.body.sort_order) || 0 : existing.sort_order;
  if (!districtId || !name) {
    return res.status(400).json({ error: 'District and area name are required.' });
  }
  const distRow = await db.get('SELECT province_id FROM districts WHERE id = ?', districtId);
  if (!distRow) return res.status(400).json({ error: 'Selected district not found.' });
  try {
    await db.batch([
      {
        sql: 'UPDATE areas SET district_id = ?, name = ?, lat = ?, lng = ?, zoom = ?, sort_order = ? WHERE id = ?',
        args: [districtId, name, Number.isFinite(lat) ? lat : null, Number.isFinite(lng) ? lng : null, zoom, sortOrder, id],
      },
      {
        sql: 'UPDATE listings SET district_id = ?, province_id = ? WHERE area_id = ?',
        args: [districtId, distRow.province_id, id],
      },
    ]);
    invalidatePublicCache();
    res.json({ locations: await getLocationsTree() });
  } catch {
    res.status(409).json({ error: 'Area already exists in that district.' });
  }
}));

app.delete('/api/admin/areas/:id', requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid area ID.' });
  await db.batch([
    { sql: 'UPDATE listings SET area_id = NULL WHERE area_id = ?', args: [id] },
    { sql: 'UPDATE users SET area_id = NULL WHERE area_id = ?', args: [id] },
    { sql: 'DELETE FROM areas WHERE id = ?', args: [id] },
  ]);
  invalidatePublicCache();
  res.json({ locations: await getLocationsTree() });
}));

// Admin Banners CRUD
app.get('/api/admin/banners', requireAdmin, asyncHandler(async (_req, res) => {
  const rows = (
    await db.all('SELECT * FROM ad_banners ORDER BY slot ASC, sort_order ASC, id DESC')
  ).map((r) => {
    const b = Object.assign({}, r);
    b.is_active = Boolean(b.is_active);
    return b;
  });
  res.json({ banners: rows });
}));

app.post('/api/admin/banners', requireAdmin, (req, res) => {
  uploadBannerImage.fields([
    { name: 'image', maxCount: 1 },
    { name: 'mobile_image', maxCount: 1 },
  ])(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message });
    try {
      const slot = ['hero-side', 'after-hero', 'after-featured-shops', 'after-featured-listings'].includes(
        req.body.slot
      )
        ? req.body.slot
        : 'after-hero';
      const title = String(req.body.title || '').trim();
      const subtitle = String(req.body.subtitle || '').trim();
      const ctaText = String(req.body.cta_text || '').trim();
      const linkUrl = sanitizeLinkUrl(req.body.link_url, '/contact');
      const theme = ['dark', 'yellow', 'light'].includes(req.body.theme) ? req.body.theme : 'dark';
      const isActive =
        req.body.is_active === '0' || req.body.is_active === 'false' || req.body.is_active === false
          ? 0
          : 1;
      const sortOrder = Number(req.body.sort_order) || 0;
      if (!title) return res.status(400).json({ error: 'Banner title is required.' });

      const desktopFile = req.files?.image?.[0] || null;
      const mobileFile = req.files?.mobile_image?.[0] || null;
      const imageUrl = desktopFile ? await uploadToCloud(desktopFile, 'banners') : '';
      const mobileImageUrl = mobileFile ? await uploadToCloud(mobileFile, 'banners') : '';
      const r = await db.run(
        `INSERT INTO ad_banners (slot, title, subtitle, cta_text, link_url, image_url, mobile_image_url, theme, is_active, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        slot,
        title,
        subtitle,
        ctaText,
        linkUrl,
        imageUrl,
        mobileImageUrl,
        theme,
        isActive,
        sortOrder
      );
      invalidatePublicCache('banners');
      res.status(201).json({ id: r.lastInsertRowid });
    } catch (e) {
      console.error('Create banner error:', e);
      res.status(500).json({ error: 'Could not create banner.' });
    }
  });
});

app.put('/api/admin/banners/:id', requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid banner ID.' });
  const existing = await db.get('SELECT * FROM ad_banners WHERE id = ?', id);
  if (!existing) return res.status(404).json({ error: 'Banner not found.' });

  uploadBannerImage.fields([
    { name: 'image', maxCount: 1 },
    { name: 'mobile_image', maxCount: 1 },
  ])(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message });
    try {
      const slot = ['hero-side', 'after-hero', 'after-featured-shops', 'after-featured-listings'].includes(
        req.body.slot
      )
        ? req.body.slot
        : existing.slot;
      const title = String(req.body.title ?? existing.title).trim();
      if (!title) return res.status(400).json({ error: 'Banner title is required.' });
      const subtitle = String(req.body.subtitle ?? existing.subtitle).trim();
      const ctaText = String(req.body.cta_text ?? existing.cta_text).trim();
      const linkUrl = req.body.link_url !== undefined ? sanitizeLinkUrl(req.body.link_url, '') : existing.link_url;
      const theme = ['dark', 'yellow', 'light'].includes(req.body.theme)
        ? req.body.theme
        : existing.theme;
      const isActive =
        req.body.is_active !== undefined
          ? req.body.is_active === '1' || req.body.is_active === 'true' || req.body.is_active === true
            ? 1
            : 0
          : existing.is_active;
      const sortOrder =
        req.body.sort_order !== undefined ? Number(req.body.sort_order) || 0 : existing.sort_order;

      const desktopFile = req.files?.image?.[0] || null;
      const mobileFile = req.files?.mobile_image?.[0] || null;

      let imageUrl = existing.image_url || '';
      if (req.body.remove_image === '1') {
        await deleteByUrl(imageUrl);
        imageUrl = '';
      }
      if (desktopFile) {
        const newUrl = await uploadToCloud(desktopFile, 'banners');
        if (imageUrl && imageUrl !== newUrl) await deleteByUrl(imageUrl);
        imageUrl = newUrl;
      }

      let mobileImageUrl = existing.mobile_image_url || '';
      if (req.body.remove_mobile_image === '1') {
        await deleteByUrl(mobileImageUrl);
        mobileImageUrl = '';
      }
      if (mobileFile) {
        const newMobUrl = await uploadToCloud(mobileFile, 'banners');
        if (mobileImageUrl && mobileImageUrl !== newMobUrl) await deleteByUrl(mobileImageUrl);
        mobileImageUrl = newMobUrl;
      }

      await db.run(
        `UPDATE ad_banners
         SET slot = ?, title = ?, subtitle = ?, cta_text = ?, link_url = ?, image_url = ?, mobile_image_url = ?, theme = ?, is_active = ?, sort_order = ?
         WHERE id = ?`,
        slot,
        title,
        subtitle,
        ctaText,
        linkUrl,
        imageUrl,
        mobileImageUrl,
        theme,
        isActive,
        sortOrder,
        id
      );
      invalidatePublicCache('banners');
      res.json({ ok: true });
    } catch (e) {
      console.error('Update banner error:', e);
      res.status(500).json({ error: 'Could not update banner.' });
    }
  });
}));

app.delete('/api/admin/banners/:id', requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid banner ID.' });
  const existing = await db.get('SELECT image_url, mobile_image_url FROM ad_banners WHERE id = ?', id);
  if (!existing) return res.status(404).json({ error: 'Banner not found.' });
  await deleteByUrl(existing.image_url);
  await deleteByUrl(existing.mobile_image_url);
  await db.run('DELETE FROM ad_banners WHERE id = ?', id);
  invalidatePublicCache('banners');
  res.json({ ok: true });
}));

// Admin Messages
app.get('/api/admin/messages', requireAdmin, asyncHandler(async (_req, res) => {
  const rows = (await db.all('SELECT * FROM contact_messages ORDER BY created_at DESC, id DESC')).map(
    (r) => {
      const m = Object.assign({}, r);
      m.is_read = Boolean(m.is_read);
      return m;
    }
  );
  res.json({ messages: rows });
}));

app.patch('/api/admin/messages/:id', requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid message ID.' });
  const isRead = req.body.is_read ? 1 : 0;
  const r = await db.run('UPDATE contact_messages SET is_read = ? WHERE id = ?', isRead, id);
  if (!r.changes) return res.status(404).json({ error: 'Message not found.' });
  res.json({ ok: true });
}));

app.delete('/api/admin/messages/:id', requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid message ID.' });
  const r = await db.run('DELETE FROM contact_messages WHERE id = ?', id);
  if (!r.changes) return res.status(404).json({ error: 'Message not found.' });
  res.json({ ok: true });
}));

// API 404 fallback
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

function escapeHtmlAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const INDEX_HTML_TEMPLATE = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');

// Dynamic robots.txt & sitemap.xml for search engines
app.get('/robots.txt', (req, res) => {
  res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send(buildRobotsTxt(safeOrigin(req)));
});

app.get('/sitemap.xml', asyncHandler(async (req, res) => {
  const origin = safeOrigin(req);
  const xml = await hotCache.wrap(`sitemap:${origin}`, 5 * 60 * 1000, async () => {
    const [listings, users] = await Promise.all([
      db.all(
        `SELECT l.id, l.updated_at, l.created_at
         FROM listings l
         JOIN users u ON u.id = l.user_id
         WHERE l.status IN ('active', 'rented') AND u.status = 'active' AND u.approval_status = 'approved'
         ORDER BY l.updated_at DESC, l.id DESC`
      ),
      db.all(
        `SELECT id, created_at
         FROM users
         WHERE status = 'active' AND approval_status = 'approved'
           AND (is_shop = 1 OR is_featured_shop = 1 OR EXISTS (SELECT 1 FROM listings l WHERE l.user_id = users.id AND l.status IN ('active', 'rented')))
         ORDER BY id DESC`
      ),
    ]);
    return buildSitemapXml(origin, listings, users);
  });
  res.type('application/xml').set('Cache-Control', 'public, max-age=300').send(xml);
}));

// SSR SEO metadata & JSON-LD for core public pages
const STATIC_SEO = {
  '/': async (origin) => {
    const settings = await hotCache.wrap('settings', 30_000, () => getSettings(db));
    return {
      path: '/',
      title: `${settings.site_name || 'Thihariya Rent'} | Vehicles & Properties for Rent in Gampaha`,
      description:
        settings.hero_subtitle ||
        'Rent cars, vans, three-wheelers, bikes, houses, and annexes directly from owners in Thihariya, Kalagedihena, Nittambuwa, and Udugoda.',
      jsonLd: buildHomeJsonLd(origin, settings),
    };
  },
  '/listings': async (origin) => ({
    path: '/listings',
    title: 'All Vehicles & Properties for Rent | Thihariya Rent',
    description:
      'Browse verified cars, vans, bikes, tuk-tuks, houses, annexes, and commercial shops for rent across Thihariya and Gampaha District.',
    jsonLd: buildBreadcrumbJsonLd(origin, [
      { name: 'Home', path: '/' },
      { name: 'Listings', path: '/listings' },
    ]),
  }),
  '/map': async (origin) => ({
    path: '/map',
    title: 'Rental Map | Thihariya, Kalagedihena, Nittambuwa & Udugoda',
    description:
      'Explore vehicles and properties for rent on an interactive local map of Thihariya and surrounding Gampaha District towns.',
    jsonLd: buildBreadcrumbJsonLd(origin, [
      { name: 'Home', path: '/' },
      { name: 'Map', path: '/map' },
    ]),
  }),
  '/about': async (origin) => {
    const settings = await hotCache.wrap('settings', 30_000, () => getSettings(db));
    return {
      path: '/about',
      title: `About ${settings.site_name || 'Thihariya Rent'} | Local Rental Directory`,
      description:
        settings.about_intro ||
        'Thihariya Rent connects vehicle owners, landlords, and renters directly in Thihariya with zero broker commissions.',
      jsonLd: buildBreadcrumbJsonLd(origin, [
        { name: 'Home', path: '/' },
        { name: 'About', path: '/about' },
      ]),
    };
  },
  '/contact': async (origin) => ({
    path: '/contact',
    title: 'Contact Thihariya Rent | Advertising & Support',
    description:
      'Contact Thihariya Rent for rental verification, banner advertising, upload limit increases, or listing support.',
    jsonLd: buildBreadcrumbJsonLd(origin, [
      { name: 'Home', path: '/' },
      { name: 'Contact', path: '/contact' },
    ]),
  }),
};

const NOINDEX_SEO = new Set(['/admin', '/dashboard', '/login', '/register']);

// Server-side Open Graph / Twitter Card / JSON-LD meta injection for listing previews
app.get('/listings/:id', asyncHandler(async (req, res) => {
  const origin = safeOrigin(req);
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(404).type('html').send(
      injectPageSeo(INDEX_HTML_TEMPLATE, {
        origin,
        path: '/listings',
        title: 'Listing Not Found | Thihariya Rent',
        description: 'This rental listing could not be found.',
        robots: 'noindex, follow',
      })
    );
  }
  const row = await db.get(
    `SELECT l.id, l.category, l.title, l.description, l.price, l.price_unit, l.status, l.details_json,
            a.name AS area_name, d.name AS district_name,
            (SELECT image_url FROM listing_images li WHERE li.listing_id = l.id ORDER BY li.sort_order ASC, li.id ASC LIMIT 1) AS thumbnail
     FROM listings l
     JOIN users u ON u.id = l.user_id
     LEFT JOIN areas a ON a.id = l.area_id
     LEFT JOIN districts d ON d.id = a.district_id
     WHERE l.id = ? AND l.status IN ('active', 'rented') AND u.status = 'active' AND u.approval_status = 'approved'`,
    id
  );

  if (!row) {
    const canSeeHidden = req.user && req.user.role === 'admin';
    if (canSeeHidden) return res.type('html').send(INDEX_HTML_TEMPLATE);
    return res.status(404).type('html').send(
      injectPageSeo(INDEX_HTML_TEMPLATE, {
        origin,
        path: '/listings',
        title: 'Listing Not Found | Thihariya Rent',
        description: 'This rental listing is no longer available.',
        robots: 'noindex, follow',
      })
    );
  }

  let details = {};
  try {
    details = JSON.parse(row.details_json || '{}');
  } catch {
    details = {};
  }

  const unit = row.price_unit === 'day' ? '/ day' : row.price_unit === 'week' ? '/ week' : '/ month';
  const priceText = `Rs. ${Number(row.price || 0).toLocaleString('en-LK', { maximumFractionDigits: 0 })} ${unit}`;
  const isVeh = row.category === 'vehicle';
  const specBits = isVeh
    ? [details.vehicleType, row.area_name, details.transmission, details.fuel]
    : [
        details.propertyType,
        row.area_name,
        details.bedrooms ? `${details.bedrooms} bed` : '',
        details.furnished,
      ];
  const shortDesc = String(row.description || '').replace(/\s+/g, ' ').trim().slice(0, 140);
  const ogDesc =
    [specBits.filter(Boolean).join(' | '), shortDesc].filter(Boolean).join(' - ') ||
    'View photos and owner contact details on Thihariya Rent.';
  const ogTitle = `${row.title} | ${priceText} | Thihariya Rent`;

  res.type('html').send(
    injectPageSeo(INDEX_HTML_TEMPLATE, {
      origin,
      path: `/listings/${row.id}`,
      title: ogTitle,
      description: ogDesc,
      image: row.thumbnail || '/images/hero-banner.jpg',
      imageAlt: row.title,
      ogType: 'website',
      jsonLd: buildListingJsonLd(origin, row, details),
    })
  );
}));

// Server-side Open Graph / Twitter Card / JSON-LD meta injection for owner profile previews
app.get('/users/:id', asyncHandler(async (req, res) => {
  const origin = safeOrigin(req);
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(404).type('html').send(
      injectPageSeo(INDEX_HTML_TEMPLATE, {
        origin,
        path: '/listings',
        title: 'Rental Not Found | Thihariya Rent',
        description: 'This rental profile could not be found.',
        robots: 'noindex, follow',
      })
    );
  }
  const u = await db.get(
    `SELECT u.id, u.name, u.shop_name, u.phone, u.bio, u.avatar_url, a.name AS area_name, d.name AS district_name,
            (SELECT COUNT(*) FROM listings l WHERE l.user_id = u.id AND l.status IN ('active', 'rented')) AS listing_count
     FROM users u
     LEFT JOIN areas a ON a.id = u.area_id
     LEFT JOIN districts d ON d.id = a.district_id
     WHERE u.id = ? AND u.status = 'active' AND u.approval_status = 'approved'`,
    id
  );

  if (!u) {
    return res.status(404).type('html').send(
      injectPageSeo(INDEX_HTML_TEMPLATE, {
        origin,
        path: '/listings',
        title: 'Rental Not Found | Thihariya Rent',
        description: 'This rental profile is no longer available.',
        robots: 'noindex, follow',
      })
    );
  }

  const displayName = u.shop_name || u.name;
  const loc = [u.area_name, u.district_name].filter(Boolean).join(', ');
  const countTxt = `${u.listing_count || 0} listing${u.listing_count === 1 ? '' : 's'}`;
  const ogDesc = [loc, countTxt, String(u.bio || '').replace(/\s+/g, ' ').trim().slice(0, 130)]
    .filter(Boolean)
    .join(' | ');

  res.type('html').send(
    injectPageSeo(INDEX_HTML_TEMPLATE, {
      origin,
      path: `/users/${u.id}`,
      title: `${displayName} | Thihariya Rent`,
      description: ogDesc,
      image: u.avatar_url || '/images/hero-banner.jpg',
      imageAlt: displayName,
      ogType: 'profile',
      jsonLd: buildUserJsonLd(origin, u),
    })
  );
}));

// SPA fallback for client routes (Express 5 syntax) with route-aware SEO meta
app.get('/{*splat}', asyncHandler(async (req, res) => {
  const origin = safeOrigin(req);
  const p = req.path === '/' ? '/' : req.path.replace(/\/+$/, '');
  if (NOINDEX_SEO.has(p)) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return res.type('html').send(
      injectPageSeo(INDEX_HTML_TEMPLATE, {
        origin,
        path: p,
        title: 'Thihariya Rent',
        description: 'Manage your Thihariya Rent account.',
        robots: 'noindex, nofollow',
      })
    );
  }
  const loader = STATIC_SEO[p];
  if (loader) {
    const meta = await loader(origin);
    return res.type('html').send(injectPageSeo(INDEX_HTML_TEMPLATE, { origin, ...meta }));
  }
  res.type('html').send(INDEX_HTML_TEMPLATE);
}));

// Global error handler
app.use((err, _req, res, _next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload is too large.' });
  }
  console.error('Server error:', err);
  if (res.headersSent) return;
  const msg = String(err?.message || '').toLowerCase();
  const code = String(err?.cause?.code || err?.code || '');
  const isNet =
    msg.includes('fetch failed') ||
    ['UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN'].includes(code);
  if (isNet) {
    return res.status(503).json({
      error: 'Could not reach the database. Please check your internet connection and try again.',
      code: 'DB_OFFLINE',
    });
  }
  res.status(500).json({
    error: IS_PROD ? 'Internal server error.' : err.message || 'Internal server error.',
  });
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason);
});

async function start() {
  await initSchema(db);
  await pruneExpiredSessions(db);
  const pruneTimer = setInterval(() => pruneExpiredSessions(db), 60 * 60 * 1000);
  pruneTimer.unref();

  const server = app.listen(PORT, () => {
    console.log(`Thihariya Rent server running at http://localhost:${PORT} (${IS_PROD ? 'production' : 'development'})`);
  });
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 30_000;

  const shutdown = (sig) => {
    console.log(`Received ${sig}, shutting down gracefully...`);
    clearInterval(pruneTimer);
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
