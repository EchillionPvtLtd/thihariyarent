import {
  apiRequest,
  escapeHtml,
  formatPrice,
  formatUnit,
  initials,
  cleanPhoneHref,
  whatsappHref,
  nativeShare,
  spinnerHtml,
  icon,
} from '../api.js';
import { state } from '../state.js';

export async function renderListingDetail(root, listingId) {
  root.innerHTML = `<div class="container section">${spinnerHtml('Loading listing...')}</div>`;

  let listing;
  let nav = { prevId: null, nextId: null, index: 0, total: 0 };
  try {
    const res = await apiRequest(`/api/listings/${listingId}`);
    listing = res.listing;
    nav = res.nav || nav;
  } catch (err) {
    root.innerHTML = `
      <div class="container section">
        <div class="empty-state">
          <h3>Listing not found</h3>
          <p>${escapeHtml(err.message)}</p>
          <a href="/listings" data-link class="btn btn-yellow" style="margin-top:12px;">Listings</a>
        </div>
      </div>
    `;
    return;
  }

  const isVeh = listing.category === 'vehicle';
  const d = listing.details || {};
  const imgs = listing.images || [];
  const mainImg = imgs[0]?.image_url || '';
  const phone = listing.contact_phone || listing.owner_phone || '';
  const waUrl = whatsappHref(listing.contact_whatsapp || listing.owner_whatsapp, phone, listing.title);
  const ownerName = listing.owner_shop_name || listing.owner_name;
  const subType = isVeh ? d.vehicleType || 'Vehicle' : d.propertyType || 'House';
  const addressFull = [listing.address_line, listing.area_name, listing.district_name].filter(Boolean).join(', ');
  const lat = Number(listing.lat || listing.owner_lat || 7.1265);
  const lng = Number(listing.lng || listing.owner_lng || 80.0706);
  const gmapDirectUrl =
    listing.google_map_url ||
    listing.owner_google_map_url ||
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
  const gmapEmbedUrl = `https://www.google.com/maps/embed?origin=mfe&pb=!1m3!2m1!1s${encodeURIComponent(`${lat},${lng}`)}!6i15`;

  const specRows = isVeh
    ? [
        ['Type', d.vehicleType],
        ['Brand', d.brand],
        ['Model', d.model],
        ['Year', d.year],
        ['Transmission', d.transmission],
        ['Fuel', d.fuel],
        ['Seats', d.seats],
        ['AC', d.ac],
        ['Driver', d.driverOption],
        ['Mileage', d.mileageLimit],
        ['Plate', d.plateArea],
      ]
    : [
        ['Type', d.propertyType],
        ['Bedrooms', d.bedrooms],
        ['Bathrooms', d.bathrooms],
        ['Floor Area', d.sqft ? `${d.sqft} sq ft` : ''],
        ['Land', d.perches && d.perches !== '—' && d.perches !== '-' ? `${d.perches} perches` : ''],
        ['Furnishing', d.furnished],
        ['Parking', d.parking],
        ['AC', d.ac],
        ['Utilities', d.utilities],
        ['Min Lease', d.minLease],
        ['Road', d.roadAccess],
      ];

  const cleanSpecs = specRows.filter(([, v]) => v && String(v).trim() && v !== '—' && v !== '-');
  const canEdit = Boolean(state.user && state.user.role !== 'admin' && state.user.id === listing.user_id);

  let statusTag = '';
  if (listing.status === 'rented') statusTag = `<span class="tag tag-red">Rented</span>`;
  else if (listing.is_featured) statusTag = `<span class="tag tag-yellow">Featured</span>`;

  const sideThumbs = imgs.slice(0, 4);

  root.innerHTML = `
    <section class="ld-page">
      <div class="container">
        <div class="ld-top-bar">
          <nav class="breadcrumb ld-crumb">
            <a href="/" data-link>Home</a>
            <span>/</span>
            <a href="/listings?category=${listing.category}" data-link>${isVeh ? 'Vehicles' : 'Properties'}</a>
            ${listing.area_name ? `<span>/</span><a href="/listings?category=${listing.category}&area_id=${listing.area_id}" data-link>${escapeHtml(listing.area_name)}</a>` : ''}
          </nav>
          ${
            nav.prevId || nav.nextId
              ? `<div class="ld-nav-arrows" aria-label="Switch listings">
                  <a href="/listings/${nav.prevId}" data-link class="ld-nav-btn" aria-label="Previous listing" title="Previous listing">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="square" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>
                  </a>
                  ${nav.total > 0 ? `<span class="ld-nav-pos">${nav.index} / ${nav.total}</span>` : ''}
                  <a href="/listings/${nav.nextId}" data-link class="ld-nav-btn" aria-label="Next listing" title="Next listing">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="square" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>
                  </a>
                </div>`
              : ''
          }
        </div>

        <div class="ld-top">
          <div class="ld-gallery-row ${sideThumbs.length > 1 ? 'has-thumbs' : ''}">
            ${
              sideThumbs.length > 1
                ? `
              <div class="ld-thumbs-col">
                ${sideThumbs
                  .map(
                    (img, i) => `
                  <button type="button" class="ld-thumb-v ${i === 0 ? 'active' : ''}" data-thumb-src="${escapeHtml(img.image_url)}">
                    <img src="${escapeHtml(img.image_url)}" alt="" />
                  </button>
                `
                  )
                  .join('')}
              </div>
            `
                : ''
            }
            <div class="ld-main-img">
              ${
                mainImg
                  ? `<img src="${escapeHtml(mainImg)}" alt="${escapeHtml(listing.title)}" id="gallery-main-img" />`
                  : `<div class="card-empty">No photo</div>`
              }
              ${statusTag}
            </div>
          </div>

          <aside class="ld-summary">
            <div class="ld-kicker-row">
              <div class="ld-kicker">${escapeHtml([subType, listing.area_name].filter(Boolean).join(' | '))}</div>
              <span class="ld-views" title="Views">${icon.eye} ${Number(listing.views || 0)}</span>
            </div>
            <h1 class="ld-title">${escapeHtml(listing.title)}</h1>

            <div class="ld-price">
              Rs. ${formatPrice(listing.price)} <span>${formatUnit(listing.price_unit)}</span>
            </div>
            ${listing.deposit ? `<div class="ld-deposit">Deposit: ${escapeHtml(listing.deposit)}</div>` : ''}

            <a href="/users/${listing.user_id}" data-link class="ld-owner">
              ${
                listing.owner_avatar
                  ? `<img class="ld-owner-img" src="${escapeHtml(listing.owner_avatar)}" alt="${escapeHtml(ownerName)}" />`
                  : `<span class="ld-owner-img">${escapeHtml(initials(ownerName))}</span>`
              }
              <div>
                <div class="ld-owner-name"><span>${escapeHtml(ownerName)}</span>${listing.owner_is_verified ? icon.verifiedTick : ''}</div>
                <div class="ld-owner-sub">${escapeHtml(listing.owner_name)}</div>
              </div>
            </a>

            <div class="ld-actions">
              ${phone ? `<a href="tel:${escapeHtml(cleanPhoneHref(phone))}" class="btn btn-yellow btn-block">${icon.phone} ${escapeHtml(phone)}</a>` : ''}
              ${waUrl ? `<a href="${escapeHtml(waUrl)}" target="_blank" rel="noopener" class="btn btn-dark btn-block">${icon.whatsapp} WhatsApp</a>` : ''}
              <button type="button" id="share-listing-btn" class="btn btn-outline btn-block">${icon.share} Share Listing</button>
              ${canEdit ? `<a href="/dashboard?edit=${listing.id}" data-link class="btn btn-outline btn-block">Edit Listing</a>` : ''}
            </div>

            <div class="ld-gmap-wrap">
              <div class="ld-gmap-stage is-loading" id="ld-gmap-stage">
                <span class="spinner" aria-hidden="true"></span>
                <iframe
                  class="ld-gmap"
                  id="ld-gmap-frame"
                  src="${escapeHtml(gmapEmbedUrl)}"
                  loading="eager"
                  referrerpolicy="no-referrer-when-downgrade"
                  title="Google Map Location"
                ></iframe>
              </div>
              <div class="ld-gmap-meta">
                ${addressFull ? `<span>${escapeHtml(addressFull)}</span>` : '<span>Location</span>'}
                <div class="ld-gmap-links">
                  <a href="${escapeHtml(gmapDirectUrl)}" target="_blank" rel="noopener">Google Maps</a>
                  <a href="/map?focus=${listing.id}" data-link>Site Map</a>
                </div>
              </div>
            </div>
          </aside>
        </div>

        <div class="ld-sections">
          ${
            listing.description
              ? `
            <div class="ld-block">
              <h2>About</h2>
              <p class="ld-desc">${escapeHtml(listing.description)}</p>
            </div>
          `
              : ''
          }

          ${
            cleanSpecs.length
              ? `
            <div class="ld-block">
              <h2>Details</h2>
              <div class="ld-specs">
                ${cleanSpecs
                  .map(
                    ([k, v]) => `
                  <div class="ld-spec">
                    <span>${escapeHtml(k)}</span>
                    <strong>${escapeHtml(v)}</strong>
                  </div>
                `
                  )
                  .join('')}
              </div>
            </div>
          `
              : ''
          }
        </div>
      </div>
    </section>
  `;

  const gmapFrame = document.getElementById('ld-gmap-frame');
  const gmapStage = document.getElementById('ld-gmap-stage');
  gmapFrame?.addEventListener('load', () => gmapStage?.classList.remove('is-loading'), { once: true });

  root.querySelectorAll('[data-thumb-src]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mainEl = document.getElementById('gallery-main-img');
      if (mainEl) mainEl.src = btn.dataset.thumbSrc;
      root.querySelectorAll('[data-thumb-src]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  document.getElementById('share-listing-btn')?.addEventListener('click', () => {
    const shareUrl = `${location.origin}/listings/${listing.id}`;
    const keySpecs = isVeh
      ? [subType, listing.area_name, d.transmission, d.fuel, d.year].filter(Boolean)
      : [subType, listing.area_name, d.bedrooms ? `${d.bedrooms} bed` : '', d.furnished].filter(Boolean);
    const lines = [
      listing.title,
      `Rs. ${formatPrice(listing.price)} ${formatUnit(listing.price_unit)}`,
      keySpecs.join(' | '),
      phone ? `Call: ${phone}` : '',
      '',
      'View photo & details:',
      shareUrl,
    ].filter((v, idx, arr) => v !== '' || (idx > 0 && arr[idx - 1] !== ''));
    nativeShare({
      title: listing.title,
      text: lines.join('\n'),
      url: shareUrl,
      imageUrl: mainImg,
      filename: `thihariyarent-${listing.id}`,
    });
  });
}
