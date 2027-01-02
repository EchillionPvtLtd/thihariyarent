function escapeHtmlAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function safeJsonLd(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

function absoluteUrl(origin, raw, fallbackPath = '/images/hero-banner.jpg') {
  const src = String(raw || fallbackPath).trim();
  if (/^https?:\/\//i.test(src)) return src;
  return `${origin}${src.startsWith('/') ? '' : '/'}${src}`;
}

function injectPageSeo(
  template,
  {
    origin,
    path = '/',
    title,
    description,
    image = '/images/hero-banner.jpg',
    imageAlt = 'Thihariya Rent',
    ogType = 'website',
    robots = 'index, follow',
    jsonLd = [],
  }
) {
  const canonical = `${origin}${path === '/' ? '/' : path}`;
  const ogImage = absoluteUrl(origin, image);
  const schemas = Array.isArray(jsonLd) ? jsonLd.filter(Boolean) : jsonLd ? [jsonLd] : [];

  const metaBlock = [
    `<meta name="description" content="${escapeHtmlAttr(description)}" />`,
    `<meta name="robots" content="${escapeHtmlAttr(robots)}" />`,
    `<link rel="canonical" href="${escapeHtmlAttr(canonical)}" />`,
    `<meta property="og:type" content="${escapeHtmlAttr(ogType)}" />`,
    `<meta property="og:locale" content="en_LK" />`,
    `<meta property="og:site_name" content="Thihariya Rent" />`,
    `<meta property="og:title" content="${escapeHtmlAttr(title)}" />`,
    `<meta property="og:description" content="${escapeHtmlAttr(description)}" />`,
    `<meta property="og:url" content="${escapeHtmlAttr(canonical)}" />`,
    `<meta property="og:image" content="${escapeHtmlAttr(ogImage)}" />`,
    `<meta property="og:image:alt" content="${escapeHtmlAttr(imageAlt)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtmlAttr(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtmlAttr(description)}" />`,
    `<meta name="twitter:image" content="${escapeHtmlAttr(ogImage)}" />`,
    ...schemas.map((s) => `<script type="application/ld+json">${safeJsonLd(s)}</script>`),
  ].join('\n  ');

  return template
    .replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeHtmlAttr(title)}</title>`)
    .replace(/<meta\s+name="description"[^>]*>/i, () => metaBlock);
}

function buildBreadcrumbJsonLd(origin, items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: `${origin}${item.path}`,
    })),
  };
}

function buildHomeJsonLd(origin, settings = {}) {
  const siteName = settings.site_name || 'Thihariya Rent';
  const desc =
    settings.hero_subtitle ||
    'Community rental directory for vehicles and properties in Thihariya, Kalagedihena, Nittambuwa, and Udugoda, Gampaha District, Sri Lanka.';
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: siteName,
      url: `${origin}/`,
      description: desc,
      inLanguage: 'en-LK',
      potentialAction: {
        '@type': 'SearchAction',
        target: `${origin}/listings?q={search_term_string}`,
        'query-input': 'required name=search_term_string',
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'LocalBusiness',
      name: siteName,
      url: `${origin}/`,
      image: absoluteUrl(origin, '/images/hero-banner.jpg'),
      logo: absoluteUrl(origin, '/images/thihariya-rent-logo.png'),
      telephone: settings.contact_phone || '+94 77 412 8900',
      email: settings.contact_email || 'hello@thihariyarent.lk',
      areaServed: ['Thihariya', 'Kalagedihena', 'Nittambuwa', 'Udugoda', 'Gampaha District'],
      address: {
        '@type': 'PostalAddress',
        streetAddress: settings.contact_address || 'Kandy Road, Thihariya',
        addressLocality: 'Thihariya',
        addressRegion: 'Western Province',
        addressCountry: 'LK',
      },
    },
  ];
}

function buildListingJsonLd(origin, listing, details = {}) {
  const isVeh = listing.category === 'vehicle';
  const unitCode = listing.price_unit === 'day' ? 'DAY' : listing.price_unit === 'week' ? 'WEE' : 'MON';
  const url = `${origin}/listings/${listing.id}`;
  const availability =
    listing.status === 'rented' ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock';

  const offer = {
    '@type': 'Offer',
    priceCurrency: 'LKR',
    price: Number(listing.price || 0),
    availability,
    url,
    priceSpecification: {
      '@type': 'UnitPriceSpecification',
      price: Number(listing.price || 0),
      priceCurrency: 'LKR',
      unitCode,
    },
  };

  const itemSchema = isVeh
    ? {
        '@context': 'https://schema.org',
        '@type': 'Vehicle',
        name: listing.title,
        description: String(listing.description || '').slice(0, 300),
        image: absoluteUrl(origin, listing.thumbnail),
        url,
        brand: details.brand ? { '@type': 'Brand', name: details.brand } : undefined,
        model: details.model || undefined,
        vehicleModelDate: details.year || undefined,
        fuelType: details.fuel || undefined,
        vehicleTransmission: details.transmission || undefined,
        offers: offer,
      }
    : {
        '@context': 'https://schema.org',
        '@type': 'RealEstateListing',
        name: listing.title,
        description: String(listing.description || '').slice(0, 300),
        image: absoluteUrl(origin, listing.thumbnail),
        url,
        offers: offer,
      };

  const breadcrumb = buildBreadcrumbJsonLd(origin, [
    { name: 'Home', path: '/' },
    { name: isVeh ? 'Vehicles' : 'Properties', path: `/listings?category=${listing.category}` },
    { name: listing.title, path: `/listings/${listing.id}` },
  ]);

  return [itemSchema, breadcrumb];
}

function buildUserJsonLd(origin, user) {
  const displayName = user.shop_name || user.name;
  const profileSchema = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: displayName,
    url: `${origin}/users/${user.id}`,
    image: absoluteUrl(origin, user.avatar_url),
    description: String(user.bio || '').slice(0, 260) || undefined,
    telephone: user.phone || undefined,
    address: user.area_name
      ? {
          '@type': 'PostalAddress',
          addressLocality: user.area_name,
          addressRegion: user.district_name || 'Gampaha',
          addressCountry: 'LK',
        }
      : undefined,
  };
  const breadcrumb = buildBreadcrumbJsonLd(origin, [
    { name: 'Home', path: '/' },
    { name: 'Listings', path: '/listings' },
    { name: displayName, path: `/users/${user.id}` },
  ]);
  return [profileSchema, breadcrumb];
}

function toIsoDate(raw) {
  if (!raw) return new Date().toISOString().slice(0, 10);
  const d = new Date(String(raw).replace(' ', 'T') + (String(raw).includes('Z') ? '' : 'Z'));
  return Number.isNaN(d.getTime()) ? new Date().toISOString().slice(0, 10) : d.toISOString().slice(0, 10);
}

function buildSitemapXml(origin, listings = [], users = []) {
  const today = new Date().toISOString().slice(0, 10);
  const urls = [
    { loc: '/', changefreq: 'daily', priority: '1.0', lastmod: today },
    { loc: '/listings', changefreq: 'daily', priority: '0.9', lastmod: today },
    { loc: '/listings?category=vehicle', changefreq: 'daily', priority: '0.9', lastmod: today },
    { loc: '/listings?category=house', changefreq: 'daily', priority: '0.9', lastmod: today },
    { loc: '/map', changefreq: 'daily', priority: '0.8', lastmod: today },
    { loc: '/about', changefreq: 'monthly', priority: '0.5', lastmod: today },
    { loc: '/contact', changefreq: 'monthly', priority: '0.5', lastmod: today },
  ];

  for (const l of listings) {
    urls.push({
      loc: `/listings/${l.id}`,
      changefreq: 'weekly',
      priority: '0.8',
      lastmod: toIsoDate(l.updated_at || l.created_at),
    });
  }
  for (const u of users) {
    urls.push({
      loc: `/users/${u.id}`,
      changefreq: 'weekly',
      priority: '0.6',
      lastmod: toIsoDate(u.created_at),
    });
  }

  const body = urls
    .map(
      (u) => `  <url>
    <loc>${escapeXml(`${origin}${u.loc}`)}</loc>
    <lastmod>${escapeXml(u.lastmod)}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

function buildRobotsTxt(origin) {
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /dashboard',
    'Disallow: /api/',
    'Disallow: /login',
    'Disallow: /register',
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n');
}

module.exports = {
  escapeHtmlAttr,
  injectPageSeo,
  buildHomeJsonLd,
  buildListingJsonLd,
  buildUserJsonLd,
  buildBreadcrumbJsonLd,
  buildSitemapXml,
  buildRobotsTxt,
};
