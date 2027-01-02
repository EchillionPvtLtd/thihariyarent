import { escapeHtml, formatPrice, formatUnit, initials, icon, PHONE_MEDIA } from '../api.js';

export function renderListingCard(listing) {
  const d = listing.details || {};
  const isVeh = listing.category === 'vehicle';
  const imgUrl = listing.thumbnail || listing.images?.[0]?.image_url || '';

  const meta = isVeh
    ? [listing.area_name, d.transmission, d.year].filter(Boolean)
    : [
        listing.area_name,
        d.bedrooms && d.bedrooms !== '—' && d.bedrooms !== '-' ? `${d.bedrooms} bed` : d.propertyType,
        d.furnished,
      ].filter(Boolean);

  let badge = '';
  if (listing.status === 'rented') badge = `<span class="tag tag-red">Rented</span>`;
  else if (listing.status === 'hidden') badge = `<span class="tag tag-dark">Hidden</span>`;
  else if (listing.is_featured) badge = `<span class="tag tag-yellow">Featured</span>`;

  return `
    <article class="card">
      <a href="/listings/${listing.id}" data-link class="card-media">
        ${
          imgUrl
            ? `<img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(listing.title)}" loading="lazy" />`
            : `<div class="card-empty">No photo</div>`
        }
        ${badge}
        <span class="card-count" title="Views">${icon.eye} ${Number(listing.views || 0)}</span>
      </a>
      <div class="card-body">
        <div class="card-price">Rs. ${formatPrice(listing.price)} <span>${formatUnit(listing.price_unit)}</span></div>
        <h3 class="card-title"><a href="/listings/${listing.id}" data-link>${escapeHtml(listing.title)}</a></h3>
        <div class="card-meta">${meta.map(escapeHtml).join(' | ')}</div>
      </div>
    </article>
  `;
}

export function renderShopCard(shop) {
  const name = shop.shop_name || shop.name;
  const avatar = shop.avatar_url
    ? `<img class="shop-avatar" src="${escapeHtml(shop.avatar_url)}" alt="${escapeHtml(name)}" loading="lazy" />`
    : `<div class="shop-avatar">${escapeHtml(initials(name))}</div>`;

  const verifiedArc = shop.is_verified
    ? `<svg class="shop-verified-arc" viewBox="0 0 100 100" aria-hidden="true">
         <defs>
           <path id="v-arc-${shop.id}" d="M 8.95 73.70 A 47.4 47.4 0 0 0 91.05 73.70" />
         </defs>
         <circle cx="50" cy="50" r="44.5" fill="none" stroke="#e52424" stroke-width="3.2" />
         <path d="M 11.46 72.25 A 44.5 44.5 0 0 0 88.54 72.25" fill="none" stroke="#e52424" stroke-width="10.5" stroke-linecap="butt" />
         <text fill="#ffffff" font-size="8.4" font-weight="800" letter-spacing="1.25">
           <textPath href="#v-arc-${shop.id}" startOffset="50%" text-anchor="middle">VERIFIED</textPath>
         </text>
       </svg>`
    : '';

  const total = shop.listing_count || 0;
  return `
    <a href="/users/${shop.id}" data-link class="shop-card${shop.is_verified ? ' is-verified' : ''}">
      <svg class="shop-neck" viewBox="0 0 100 88" aria-hidden="true">
        <path d="M 71.09 9.33 C 80.86 16.96 85 17 94 17 L 100 17 L 100 71 L 94 71 C 85 71 80.86 71.04 71.09 78.67 A 44 44 0 1 1 71.09 9.33 Z" />
      </svg>
      <div class="shop-bar" aria-hidden="true"></div>
      <div class="shop-avatar-wrap">${avatar}${verifiedArc}</div>
      <div class="shop-info">
        <div class="shop-name"><span class="shop-name-text">${escapeHtml(name)}</span>${shop.is_verified ? icon.verifiedTick : ''}</div>
        <div class="shop-sub">${escapeHtml(shop.area_name || 'Thihariya')} | ${total} listing${total === 1 ? '' : 's'}</div>
      </div>
    </a>
  `;
}

export function renderAdBanner(banner) {
  if (!banner) return '';
  const rawHref = String(banner.link_url || '/contact').trim();
  const href = /^https?:\/\//i.test(rawHref) || (rawHref.startsWith('/') && !rawHref.startsWith('//')) || rawHref.startsWith('#')
    ? rawHref
    : '/contact';
  const attrs = /^https?:\/\//i.test(href)
    ? `href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"`
    : `href="${escapeHtml(href)}" data-link`;

  const desktopImg = banner.image_url || '';
  const mobileImg = banner.mobile_image_url || '';
  if (desktopImg || mobileImg) {
    return `
      <a ${attrs} class="ad-banner ad-banner-img-wrap is-img-loading" title="${escapeHtml(banner.title)}">
        <span class="ad-banner-img-loader" aria-hidden="true"><span class="spinner"></span></span>
        <picture>
          ${mobileImg ? `<source media="${PHONE_MEDIA}" srcset="${escapeHtml(mobileImg)}" />` : ''}
          <img src="${escapeHtml(desktopImg || mobileImg)}" alt="${escapeHtml(banner.title)}" loading="lazy" />
        </picture>
      </a>
    `;
  }

  const btnCls = banner.theme === 'yellow' ? 'btn btn-dark' : 'btn btn-yellow';
  const isFreePromo = banner.slot === 'after-featured-shops' && !banner.image_url;
  if (isFreePromo) {
    const formattedTitle = escapeHtml(banner.title).replace(/\b(for Free)\b/i, '<span class="ad-accent">$1</span>');
    return `
      <div class="ad-banner ad-${escapeHtml(banner.theme || 'dark')} ad-free-promo">
        <img src="/images/promo-ink-banner.jpg" alt="" class="ad-promo-art" aria-hidden="true" />
        <div class="ad-copy">
          <span class="ad-title">${formattedTitle}</span>
          ${banner.subtitle ? `<span class="ad-sub">${escapeHtml(banner.subtitle)}</span>` : ''}
        </div>
        ${banner.cta_text ? `<a ${attrs} class="${btnCls}">${escapeHtml(banner.cta_text)}</a>` : ''}
      </div>
    `;
  }

  const slotNum = String(banner.sort_order || 1).padStart(2, '0');
  const isHeroSide = banner.slot === 'hero-side';
  const kicker = isHeroSide
    ? `HERO AD ${slotNum}`
    : banner.slot === 'after-hero'
      ? `AD SLOT ${slotNum}`
      : `SPONSOR ${slotNum}`;
  return `
    <a ${attrs} class="ad-banner ad-sponsor${isHeroSide ? ' ad-banner-side' : ''} ad-${escapeHtml(banner.theme || 'dark')}">
      <span class="ad-num" aria-hidden="true">${slotNum}</span>
      <div class="ad-copy">
        <span class="ad-kicker">${kicker}</span>
        <span class="ad-title">${escapeHtml(banner.title)}</span>
        ${banner.subtitle ? `<span class="ad-sub">${escapeHtml(banner.subtitle)}</span>` : ''}
      </div>
      ${banner.cta_text ? `<span class="${btnCls} ad-cta">${escapeHtml(banner.cta_text)}</span>` : ''}
    </a>
  `;
}
