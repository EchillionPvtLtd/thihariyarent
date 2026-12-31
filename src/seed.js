const { openDatabase, setSetting } = require('./db');
const { hashPassword } = require('./auth');

function seedIfNeeded(db, { force = false } = {}) {
  const existingSettings = db.prepare('SELECT COUNT(*) AS cnt FROM settings').get().cnt;
  if (!force && existingSettings > 0) return false;

  // 1. Default settings
  const defaultSettings = {
    site_name: 'Thihariya Rent',
    site_tagline: 'Local Vehicle & House Rentals',
    hero_title: 'Rent Vehicles & Properties in Thihariya & Nearby',
    hero_subtitle:
      'Find cars, vans, three-wheelers, bikes, houses, and annexes directly from owners across Thihariya, Kalagedihena, Nittambuwa, and Udugoda.',
    max_vehicles_per_user: '3',
    max_houses_per_user: '1',
    max_images_per_listing: '4',
    map_default_lat: '7.1260',
    map_default_lng: '80.0820',
    map_default_zoom: '13',
    contact_phone: '+94 77 412 8900',
    contact_email: 'hello@thihariyarent.lk',
    contact_address: 'No. 42, Kandy Road, Thihariya, Gampaha District, Western Province',
    contact_hours: 'Mon – Sun, 8:00 AM – 8:00 PM',
    about_intro:
      'Thihariya Rent is a straightforward local directory connecting vehicle owners, landlords, and renters in Thihariya and neighboring towns in the Gampaha District.',
    about_body:
      'Instead of scrolling through cluttered social feeds, anyone in the community can create a free account, upload their profile photo, and list their vehicles or houses with accurate map pins and direct phone or WhatsApp contact details. There are no broker commissions or hidden charges.',
  };

  for (const [k, v] of Object.entries(defaultSettings)) {
    setSetting(db, k, v);
  }

  // 2. Locations hierarchy (Province -> District -> Area)
  const ensureProvince = (name, sort) => {
    const row = db.prepare('SELECT id FROM provinces WHERE name = ?').get(name);
    if (row) return row.id;
    return Number(
      db.prepare('INSERT INTO provinces (name, sort_order) VALUES (?, ?)').run(name, sort).lastInsertRowid
    );
  };
  const ensureDistrict = (provinceId, name, sort) => {
    const row = db
      .prepare('SELECT id FROM districts WHERE province_id = ? AND name = ?')
      .get(provinceId, name);
    if (row) return row.id;
    return Number(
      db
        .prepare('INSERT INTO districts (province_id, name, sort_order) VALUES (?, ?, ?)')
        .run(provinceId, name, sort).lastInsertRowid
    );
  };
  const ensureArea = (districtId, name, lat, lng, zoom, sort) => {
    const row = db
      .prepare('SELECT id FROM areas WHERE district_id = ? AND name = ?')
      .get(districtId, name);
    if (row) return row.id;
    return Number(
      db
        .prepare(
          'INSERT INTO areas (district_id, name, lat, lng, zoom, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(districtId, name, lat, lng, zoom, sort).lastInsertRowid
    );
  };

  const westernId = ensureProvince('Western Province', 1);
  const gampahaId = ensureDistrict(westernId, 'Gampaha', 1);

  const areaThihariya = ensureArea(gampahaId, 'Thihariya', 7.1265, 80.0706, 14, 1);
  const areaKalagedihena = ensureArea(gampahaId, 'Kalagedihena', 7.1185, 80.0563, 14, 2);
  const areaNittambuwa = ensureArea(gampahaId, 'Nittambuwa', 7.1424, 80.1038, 14, 3);
  const areaUdugoda = ensureArea(gampahaId, 'Udugoda', 7.1044, 80.1094, 14, 4);

  // Only seed users/listings/banners if empty
  const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (userCount > 0 && !force) return true;

  // 3. Users (Admin + 4 local shops/owners)
  const insertUser = db.prepare(`
    INSERT OR IGNORE INTO users
      (name, email, password_hash, role, phone, whatsapp, shop_name, is_shop, is_featured_shop, avatar_url, bio, area_id, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
  `);

  insertUser.run(
    'Site Admin',
    'admin@thihariyarent.lk',
    hashPassword('Admin@123'),
    'admin',
    '+94 77 412 8900',
    '+94774128900',
    'Thihariya Rent Admin',
    0,
    0,
    '/images/hero-banner.jpg',
    'Community administrator for Thihariya Rent.',
    areaThihariya
  );

  insertUser.run(
    'Kamal Perera',
    'kamal@thihariyarent.lk',
    hashPassword('Demo@123'),
    'user',
    '077 234 5510',
    '94772345510',
    'Thihariya Auto Care',
    1,
    1,
    '/images/car-prius.jpg',
    'Well-maintained cars and passenger vans for self-drive or with experienced local drivers. Convenient pickup right on Kandy Road, Thihariya.',
    areaThihariya
  );

  insertUser.run(
    'Roshan Silva',
    'roshan@thihariyarent.lk',
    hashPassword('Demo@123'),
    'user',
    '071 845 2290',
    '94718452290',
    'Nittambuwa Wheels',
    1,
    1,
    '/images/tuk-bajaj.jpg',
    'Affordable scooters, three-wheelers, and compact cars near Nittambuwa junction. Daily and monthly packages available.',
    areaNittambuwa
  );

  insertUser.run(
    'Fathima Nizam',
    'fathima@thihariyarent.lk',
    hashPassword('Demo@123'),
    'user',
    '076 912 3304',
    '94769123304',
    'Kalagedihena Homes',
    1,
    1,
    '/images/house-modern.jpg',
    'Family houses, clean upstairs annexes, and commercial spaces around Kalagedihena and Thihariya with clear lease terms.',
    areaKalagedihena
  );
  // Seeded shop demo override: Fathima holds 3 houses while global default is 1 house / user
  db.prepare('UPDATE users SET max_houses_override = 3 WHERE email = ?').run('fathima@thihariyarent.lk');

  insertUser.run(
    'Nuwan Jayawardena',
    'nuwan@thihariyarent.lk',
    hashPassword('Demo@123'),
    'user',
    '070 443 7812',
    '94704437812',
    'Udugoda Rentals & Lands',
    1,
    1,
    '/images/house-family.jpg',
    'Reliable utility vehicles, SUVs, and quiet residential houses in Udugoda and Attanagalla area.',
    areaUdugoda
  );

  const extraShops = [
    ['Saman Fernando', 'saman@thihariyarent.lk', '077 612 4401', '94776124401', 'Kalagedihena Auto Hub', '/images/car-wagonr.jpg', 'Clean compact hatchbacks and hybrid cars ready for daily and weekly self-drive rentals in Kalagedihena.', areaKalagedihena],
    ['Ruwan Bandara', 'ruwan@thihariyarent.lk', '071 334 8820', '94713348820', 'Kandy Road Vans', '/images/van-kdh.jpg', 'Comfortable passenger vans and airport transfer services operating daily along Kandy Road, Thihariya.', areaThihariya],
    ['Dilshan Perera', 'dilshan@thihariyarent.lk', '076 558 1923', '94765581923', 'Nittambuwa Scooters', '/images/bike-dio.jpg', 'Fuel-saving scooters and commuter bikes available on flexible daily and monthly plans near Nittambuwa.', areaNittambuwa],
    ['Malki Rathnayake', 'malki@thihariyarent.lk', '070 882 4150', '94708824150', 'Udugoda Villa Rentals', '/images/house-annex.jpg', 'Quiet family annexes, upstairs units, and furnished homes with separate utilities in Udugoda.', areaUdugoda],
    ['Ashen Wijesinghe', 'ashen@thihariyarent.lk', '077 945 7702', '94779457702', 'Thihariya Smart Cars', '/images/car-alto.jpg', 'Budget-friendly city cars and quick pickup rentals in Thihariya town with transparent daily rates.', areaThihariya],
  ];
  for (const es of extraShops) {
    insertUser.run(es[0], es[1], hashPassword('Demo@123'), 'user', es[2], es[3], es[4], 1, 1, es[5], es[6], es[7]);
  }

  // Mark selected Featured Rentals as verified & separate vehicle vs property accounts
  const markVerified = db.prepare('UPDATE users SET is_verified = 1 WHERE email = ?');
  for (const email of [
    'kamal@thihariyarent.lk',
    'fathima@thihariyarent.lk',
    'ruwan@thihariyarent.lk',
    'ashen@thihariyarent.lk',
  ]) {
    markVerified.run(email);
  }
  const setType = db.prepare('UPDATE users SET account_type = ? WHERE email = ?');
  for (const email of [
    'kamal@thihariyarent.lk',
    'roshan@thihariyarent.lk',
    'saman@thihariyarent.lk',
    'ruwan@thihariyarent.lk',
    'dilshan@thihariyarent.lk',
    'ashen@thihariyarent.lk',
  ]) {
    setType.run('vehicle', email);
  }
  for (const email of [
    'fathima@thihariyarent.lk',
    'nuwan@thihariyarent.lk',
    'malki@thihariyarent.lk',
  ]) {
    setType.run('house', email);
  }
  db.prepare('UPDATE users SET max_houses_override = 2 WHERE email = ?').run('malki@thihariyarent.lk');

  const getUserId = (email) => db.prepare('SELECT id FROM users WHERE email = ?').get(email).id;
  const kamalId = getUserId('kamal@thihariyarent.lk');
  const roshanId = getUserId('roshan@thihariyarent.lk');
  const fathimaId = getUserId('fathima@thihariyarent.lk');
  const nuwanId = getUserId('nuwan@thihariyarent.lk');

  // 4. Listings (Vehicles + Houses densely pinned around Thihariya, Kalagedihena, Nittambuwa, Udugoda)
  const insertListing = db.prepare(`
    INSERT INTO listings
      (user_id, category, title, description, price, price_unit, deposit, status, is_featured,
       province_id, district_id, area_id, address_line, lat, lng, contact_phone, contact_whatsapp,
       views, details_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertImage = db.prepare(
    'INSERT INTO listing_images (listing_id, image_url, sort_order) VALUES (?, ?, ?)'
  );

  const addListing = (data, images) => {
    const res = insertListing.run(
      data.user_id,
      data.category,
      data.title,
      data.description,
      data.price,
      data.price_unit,
      data.deposit || '',
      data.status || 'active',
      data.is_featured ? 1 : 0,
      westernId,
      gampahaId,
      data.area_id,
      data.address_line,
      data.lat,
      data.lng,
      data.contact_phone,
      data.contact_whatsapp,
      data.views || 0,
      JSON.stringify(data.details || {}),
      data.created_at
    );
    const listingId = Number(res.lastInsertRowid);
    images.forEach((url, idx) => {
      insertImage.run(listingId, url, idx);
    });
  };

  // --- VEHICLES (10 vehicles across 4 areas, max 3 per regular user!) ---
  // Note: Kamal has 3 vehicles (right at default quota!), Roshan has 3 vehicles, Nuwan has 2 vehicles, Fathima has 1 vehicle + 2 houses (3 total / within per-category limit of 3!)
  addListing(
    {
      user_id: kamalId,
      category: 'vehicle',
      title: 'Suzuki Wagon R FZ Hybrid 2018',
      description:
        'Clean silver Wagon R with dual-side good fuel economy, push start, reverse camera, and cold AC. Ideal for daily town runs or family trips from Thihariya to Colombo. Monthly discount available.',
      price: 6500,
      price_unit: 'day',
      deposit: 'Rs. 15,000 refundable',
      is_featured: 1,
      area_id: areaThihariya,
      address_line: 'Kandy Road, near Thihariya Mosque Junction',
      lat: 7.1274,
      lng: 80.0698,
      contact_phone: '077 234 5510',
      contact_whatsapp: '94772345510',
      views: 142,
      created_at: '2026-12-28 10:15:00',
      details: {
        vehicleType: 'Car',
        brand: 'Suzuki',
        model: 'Wagon R FZ',
        year: '2018',
        transmission: 'Automatic',
        fuel: 'Hybrid',
        seats: '4',
        ac: 'Yes',
        driverOption: 'Both',
        mileageLimit: '100 km / day',
        plateArea: 'WP CBD',
      },
    },
    ['/images/car-wagonr.jpg', '/images/hero-banner.jpg']
  );

  addListing(
    {
      user_id: kamalId,
      category: 'vehicle',
      title: 'Toyota Prius 4th Gen Hybrid 2016',
      description:
        'Spacious pearl white sedan with spotless interior, cruise control, and smooth hybrid drive. Available for weddings, airport transfers, or executive self-drive rentals.',
      price: 9500,
      price_unit: 'day',
      deposit: 'Rs. 25,000 refundable',
      is_featured: 1,
      area_id: areaThihariya,
      address_line: 'Station Road, Thihariya',
      lat: 7.1248,
      lng: 80.0729,
      contact_phone: '077 234 5510',
      contact_whatsapp: '94772345510',
      views: 198,
      created_at: '2026-12-27 14:30:00',
      details: {
        vehicleType: 'Car',
        brand: 'Toyota',
        model: 'Prius',
        year: '2016',
        transmission: 'Automatic',
        fuel: 'Hybrid',
        seats: '5',
        ac: 'Yes',
        driverOption: 'Both',
        mileageLimit: '120 km / day',
        plateArea: 'WP CAY',
      },
    },
    ['/images/car-prius.jpg', '/images/hero-banner.jpg']
  );

  addListing(
    {
      user_id: kamalId,
      category: 'vehicle',
      title: 'Toyota Hiace KDH 200 Passenger Van',
      description:
        'High-comfort 10-seat AC passenger van for upcountry trips, airport pickups, and family events. Maintained regularly with full insurance. Driver included for long distance trips.',
      price: 14500,
      price_unit: 'day',
      deposit: 'Rs. 30,000 refundable',
      is_featured: 1,
      area_id: areaThihariya,
      address_line: 'Near Thihariya Town Bus Stand',
      lat: 7.1289,
      lng: 80.0681,
      contact_phone: '077 234 5510',
      contact_whatsapp: '94772345510',
      views: 165,
      created_at: '2026-12-25 09:00:00',
      details: {
        vehicleType: 'Van',
        brand: 'Toyota',
        model: 'Hiace KDH 200',
        year: '2017',
        transmission: 'Automatic',
        fuel: 'Diesel',
        seats: '10',
        ac: 'Yes',
        driverOption: 'With Driver',
        mileageLimit: '150 km / day',
        plateArea: 'WP PE',
      },
    },
    ['/images/van-kdh.jpg']
  );

  addListing(
    {
      user_id: roshanId,
      category: 'vehicle',
      title: 'Bajaj RE 4-Stroke Three-Wheeler',
      description:
        'Fuel-efficient yellow & black Bajaj tuk-tuk ready for daily local errands or weekly rental around Nittambuwa and Thihariya. New tyres and clean hood.',
      price: 2200,
      price_unit: 'day',
      deposit: 'Rs. 5,000 refundable',
      is_featured: 1,
      area_id: areaNittambuwa,
      address_line: 'Giriulla Road, Nittambuwa',
      lat: 7.1436,
      lng: 80.1014,
      contact_phone: '071 845 2290',
      contact_whatsapp: '94718452290',
      views: 112,
      created_at: '2026-12-29 08:20:00',
      details: {
        vehicleType: 'Three-Wheeler',
        brand: 'Bajaj',
        model: 'RE 4S',
        year: '2020',
        transmission: 'Manual',
        fuel: 'Petrol',
        seats: '3',
        ac: 'No',
        driverOption: 'Self-Drive',
        mileageLimit: '80 km / day',
        plateArea: 'WP ABB',
      },
    },
    ['/images/tuk-bajaj.jpg']
  );

  addListing(
    {
      user_id: roshanId,
      category: 'vehicle',
      title: 'Honda Dio 110cc Scooter',
      description:
        'Smooth, reliable black Honda Dio scooter ideal for commuting between Nittambuwa, Thihariya, and Veyangoda. Two helmets provided at no extra cost.',
      price: 1800,
      price_unit: 'day',
      deposit: 'Rs. 5,000 refundable',
      is_featured: 0,
      area_id: areaNittambuwa,
      address_line: 'Nittambuwa Main Junction',
      lat: 7.1411,
      lng: 80.1062,
      contact_phone: '071 845 2290',
      contact_whatsapp: '94718452290',
      views: 94,
      created_at: '2026-12-28 16:45:00',
      details: {
        vehicleType: 'Motorbike',
        brand: 'Honda',
        model: 'Dio 110',
        year: '2021',
        transmission: 'Automatic',
        fuel: 'Petrol',
        seats: '2',
        ac: 'No',
        driverOption: 'Self-Drive',
        mileageLimit: 'Unlimited local',
        plateArea: 'WP BHM',
      },
    },
    ['/images/bike-dio.jpg']
  );

  addListing(
    {
      user_id: roshanId,
      category: 'vehicle',
      title: 'Suzuki Alto 800 Compact Car',
      description:
        'Easy-to-park budget hatchback with great petrol mileage. Clean blue exterior and working AC. Good option for learners with full license or economical monthly rent.',
      price: 4500,
      price_unit: 'day',
      deposit: 'Rs. 10,000 refundable',
      is_featured: 0,
      area_id: areaNittambuwa,
      address_line: 'Veyangoda Road, Nittambuwa',
      lat: 7.1452,
      lng: 80.0975,
      contact_phone: '071 845 2290',
      contact_whatsapp: '94718452290',
      views: 78,
      created_at: '2026-12-29 11:05:00',
      details: {
        vehicleType: 'Car',
        brand: 'Suzuki',
        model: 'Alto 800',
        year: '2016',
        transmission: 'Manual',
        fuel: 'Petrol',
        seats: '4',
        ac: 'Yes',
        driverOption: 'Self-Drive',
        mileageLimit: '100 km / day',
        plateArea: 'WP CAE',
      },
    },
    ['/images/car-alto.jpg']
  );

  addListing(
    {
      user_id: nuwanId,
      category: 'vehicle',
      title: 'Toyota Aqua / Hybrid Sedan Package, Udugoda',
      description:
        'Comfortable white hybrid sedan suited for hill-country tours, airport runs, and business travel. Clean interior, strong dual AC, and smooth highway drive.',
      price: 8500,
      price_unit: 'day',
      deposit: 'Rs. 20,000 refundable',
      is_featured: 1,
      area_id: areaUdugoda,
      address_line: 'Attanagalla Road, Udugoda',
      lat: 7.1058,
      lng: 80.1072,
      contact_phone: '070 443 7812',
      contact_whatsapp: '94704437812',
      views: 156,
      created_at: '2026-12-26 12:15:00',
      details: {
        vehicleType: 'Car',
        brand: 'Toyota',
        model: 'Prius / Hybrid',
        year: '2017',
        transmission: 'Automatic',
        fuel: 'Hybrid',
        seats: '5',
        ac: 'Yes',
        driverOption: 'Both',
        mileageLimit: '120 km / day',
        plateArea: 'WP CBA',
      },
    },
    ['/images/car-prius.jpg']
  );

  addListing(
    {
      user_id: nuwanId,
      category: 'vehicle',
      title: 'Toyota Hiace Dual-AC Group Van, Udugoda',
      description:
        'Reliable white passenger and cargo-friendly van available for family trips, house shifting, and group transport around Gampaha, Thihariya, Nittambuwa, and Colombo.',
      price: 12500,
      price_unit: 'day',
      deposit: 'Rs. 20,000 refundable',
      is_featured: 0,
      area_id: areaUdugoda,
      address_line: 'Udugoda Junction',
      lat: 7.1029,
      lng: 80.1116,
      contact_phone: '070 443 7812',
      contact_whatsapp: '94704437812',
      views: 61,
      created_at: '2026-12-29 09:40:00',
      details: {
        vehicleType: 'Van',
        brand: 'Toyota',
        model: 'Hiace KDH',
        year: '2018',
        transmission: 'Automatic',
        fuel: 'Diesel',
        seats: '9',
        ac: 'Yes',
        driverOption: 'With Driver',
        mileageLimit: '120 km / day',
        plateArea: 'WP PC',
      },
    },
    ['/images/van-kdh.jpg']
  );

  addListing(
    {
      user_id: fathimaId,
      category: 'vehicle',
      title: 'Toyota Wagon R Daily Commute Package',
      description:
        'Economical family compact car located right near Kalagedihena junction. Ideal for weekly or monthly rentals with low deposit for Gampaha residents.',
      price: 115000,
      price_unit: 'month',
      deposit: 'Rs. 30,000 refundable',
      is_featured: 0,
      area_id: areaKalagedihena,
      address_line: 'Colombo Road, Kalagedihena',
      lat: 7.1194,
      lng: 80.0551,
      contact_phone: '076 912 3304',
      contact_whatsapp: '94769123304',
      views: 83,
      created_at: '2026-12-28 19:10:00',
      details: {
        vehicleType: 'Car',
        brand: 'Suzuki',
        model: 'Wagon R Stingray',
        year: '2019',
        transmission: 'Automatic',
        fuel: 'Hybrid',
        seats: '4',
        ac: 'Yes',
        driverOption: 'Self-Drive',
        mileageLimit: '2500 km / month',
        plateArea: 'WP CBH',
      },
    },
    ['/images/car-wagonr.jpg']
  );

  // --- HOUSES (6 properties across all 4 areas) ---
  addListing(
    {
      user_id: fathimaId,
      category: 'house',
      title: 'Modern 3-Bedroom Two-Story House, Thihariya',
      description:
        'Spacious walled family residence 300m off Kandy Road. Features tiled living and dining areas, fitted pantry, hot water bathroom, car porch, and peaceful residential lane.',
      price: 65000,
      price_unit: 'month',
      deposit: '6 months key money',
      is_featured: 1,
      area_id: areaThihariya,
      address_line: 'School Lane, Thihariya',
      lat: 7.1251,
      lng: 80.0684,
      contact_phone: '076 912 3304',
      contact_whatsapp: '94769123304',
      views: 214,
      created_at: '2026-12-28 11:00:00',
      details: {
        propertyType: 'House',
        bedrooms: '3',
        bathrooms: '2',
        sqft: '1850',
        perches: '12',
        furnished: 'Semi-Furnished',
        parking: '2 Vehicles',
        ac: 'Master Bedroom',
        utilities: 'Separate Meters',
        minLease: '12 Months',
        roadAccess: '15 ft Tarred Road',
      },
    },
    ['/images/house-modern.jpg', '/images/house-interior.jpg']
  );

  addListing(
    {
      user_id: fathimaId,
      category: 'house',
      title: 'Clean 2-Bedroom Upstairs Annex, Kalagedihena',
      description:
        'Bright upstairs annex with private exterior staircase, balcony, living room, pantry kitchen, and separate electricity & water meters. Suitable for a small family or working couple.',
      price: 34000,
      price_unit: 'month',
      deposit: '4 months key money',
      is_featured: 1,
      area_id: areaKalagedihena,
      address_line: 'Temple Road, Kalagedihena',
      lat: 7.1172,
      lng: 80.0588,
      contact_phone: '076 912 3304',
      contact_whatsapp: '94769123304',
      views: 147,
      created_at: '2026-12-29 07:30:00',
      details: {
        propertyType: 'Annex',
        bedrooms: '2',
        bathrooms: '1',
        sqft: '920',
        perches: '-',
        furnished: 'Unfurnished',
        parking: '1 Car / Bike',
        ac: 'No',
        utilities: 'Separate Meters',
        minLease: '6 Months',
        roadAccess: '12 ft Paved Lane',
      },
    },
    ['/images/house-annex.jpg', '/images/house-interior.jpg']
  );

  addListing(
    {
      user_id: fathimaId,
      category: 'house',
      title: 'Ground-Floor Commercial Shop, Thihariya Junction',
      description:
        'Main-road facing commercial space with steel rolling shutter, tiled floor, attached washroom, and high foot traffic along Colombo–Kandy Road. Suitable for pharmacy, office, or retail shop.',
      price: 48000,
      price_unit: 'month',
      deposit: '6 months key money',
      is_featured: 1,
      area_id: areaThihariya,
      address_line: 'Kandy Road Main Strip, Thihariya',
      lat: 7.1271,
      lng: 80.0719,
      contact_phone: '076 912 3304',
      contact_whatsapp: '94769123304',
      views: 119,
      created_at: '2026-12-27 15:20:00',
      details: {
        propertyType: 'Commercial',
        bedrooms: '-',
        bathrooms: '1',
        sqft: '650',
        perches: '-',
        furnished: 'Unfurnished',
        parking: 'Street Front Parking',
        ac: 'Provision Available',
        utilities: 'Separate Meters',
        minLease: '12 Months',
        roadAccess: 'Main Kandy Road',
      },
    },
    ['/images/house-modern.jpg']
  );

  addListing(
    {
      user_id: nuwanId,
      category: 'house',
      title: 'Quiet 3-Bedroom Family House, Udugoda',
      description:
        'Single-story garden house with wide front veranda, coconut and fruit trees, fully tiled floors, and boundary wall. Calm neighborhood 10 minutes from Nittambuwa and Thihariya.',
      price: 45000,
      price_unit: 'month',
      deposit: '5 months key money',
      is_featured: 1,
      area_id: areaUdugoda,
      address_line: 'Pansala Road, Udugoda',
      lat: 7.1051,
      lng: 80.1102,
      contact_phone: '070 443 7812',
      contact_whatsapp: '94704437812',
      views: 131,
      created_at: '2026-12-28 09:00:00',
      details: {
        propertyType: 'House',
        bedrooms: '3',
        bathrooms: '2',
        sqft: '1450',
        perches: '20',
        furnished: 'Unfurnished',
        parking: '2 Vehicles',
        ac: 'No',
        utilities: 'Separate Meters',
        minLease: '12 Months',
        roadAccess: '14 ft Concrete Road',
      },
    },
    ['/images/house-family.jpg', '/images/house-interior.jpg']
  );

  addListing(
    {
      user_id: kamalId,
      category: 'house',
      title: '1-Bedroom Furnished Annex, Near Nittambuwa',
      description:
        'Neat private annex close to Nittambuwa bus stand and railway connections via Veyangoda. Includes bed, ceiling fan, wardrobe, pantry, and secure gate parking for a bike.',
      price: 24000,
      price_unit: 'month',
      deposit: '3 months key money',
      is_featured: 0,
      area_id: areaNittambuwa,
      address_line: 'Kandy Road Lane, Nittambuwa',
      lat: 7.1419,
      lng: 80.1029,
      contact_phone: '077 234 5510',
      contact_whatsapp: '94772345510',
      views: 88,
      created_at: '2026-12-29 10:00:00',
      details: {
        propertyType: 'Annex',
        bedrooms: '1',
        bathrooms: '1',
        sqft: '480',
        perches: '-',
        furnished: 'Furnished',
        parking: 'Bike Parking',
        ac: 'No',
        utilities: 'Separate Electricity',
        minLease: '6 Months',
        roadAccess: '10 ft Lane',
      },
    },
    ['/images/house-interior.jpg', '/images/house-annex.jpg']
  );

  addListing(
    {
      user_id: roshanId,
      category: 'house',
      title: '2-Bedroom Single-Story House, Kalagedihena East',
      description:
        'Well-kept tiled home just off Colombo–Kandy highway near Kalagedihena. Walking distance to supermarkets, pharmacy, and bus halt. Pet-friendly enclosed yard.',
      price: 38000,
      price_unit: 'month',
      deposit: '4 months key money',
      is_featured: 0,
      area_id: areaKalagedihena,
      address_line: 'Mahagama Lane, Kalagedihena',
      lat: 7.1202,
      lng: 80.0605,
      contact_phone: '071 845 2290',
      contact_whatsapp: '94718452290',
      views: 72,
      created_at: '2026-12-29 11:30:00',
      details: {
        propertyType: 'House',
        bedrooms: '2',
        bathrooms: '1',
        sqft: '1100',
        perches: '10',
        furnished: 'Semi-Furnished',
        parking: '1 Vehicle',
        ac: 'No',
        utilities: 'Separate Meters',
        minLease: '12 Months',
        roadAccess: '12 ft Tarred Road',
      },
    },
    ['/images/house-family.jpg']
  );

  // 5. Ad Banners across the 3 home slots
  const insertBanner = db.prepare(`
    INSERT INTO ad_banners (slot, title, subtitle, cta_text, link_url, image_url, theme, is_active, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);

  insertBanner.run(
    'after-hero',
    'Advertise Your Business Here',
    'Promote your shop or service to Thihariya renters.',
    'Contact Us',
    '/contact',
    '',
    'dark',
    1
  );

  insertBanner.run(
    'after-hero',
    'Advertise Your Business Here',
    'Featured banner slot right below the hero.',
    'Book Slot',
    '/contact',
    '',
    'yellow',
    2
  );

  insertBanner.run(
    'after-featured-shops',
    'List Your Vehicle or House for Free',
    'Upload photos, pin your map location & get direct calls from Thihariya renters.',
    'Create Account',
    '/register',
    '',
    'dark',
    1
  );

  insertBanner.run(
    'after-featured-listings',
    'Sponsor Slot Available',
    'Local moving, tyres, auto care & home services.',
    'Contact Us',
    '/contact',
    '',
    'yellow',
    1
  );

  insertBanner.run(
    'after-featured-listings',
    'Sponsor Slot Available',
    'Reach drivers & homeowners across Gampaha.',
    'Book Slot',
    '/contact',
    '',
    'dark',
    2
  );

  return true;
}

if (require.main === module) {
  const db = openDatabase();
  const force = process.argv.includes('--force');
  const didSeed = seedIfNeeded(db, { force });
  console.log(didSeed ? 'Database seeded successfully.' : 'Database already seeded.');
  db.close();
}

module.exports = { seedIfNeeded };
