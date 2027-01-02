import { escapeHtml, formatPrice, formatUnit, initials, icon } from '../api.js';

export function shortPriceLabel(price) {
  const n = Number(price);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 100000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) {
    const val = n / 1000;
    return Number.isInteger(val) ? `${val}k` : `${val.toFixed(1).replace(/\.0$/, '')}k`;
  }
  return String(Math.round(n));
}

export function renderPinSvg(category, width = 38, height = 48) {
  const isVehicle = category === 'vehicle';
  const fill = isVehicle ? '#e52424' : '#111111';
  const sheen = isVehicle ? '#ff8a8a' : '#525252';
  const ring = isVehicle ? '#fecaca' : '#e5e5e5';
  const textFill = isVehicle ? '#e52424' : '#111111';
  const letter = isVehicle ? 'V' : 'H';
  return `<svg class="pin-svg" viewBox="0 0 38 48" width="${width}" height="${height}" aria-hidden="true">
    <path d="M19 2C10.16 2 3 9.16 3 18c0 10.95 14.08 26.2 15.46 27.68a.74.74 0 0 0 1.08 0C20.92 44.2 35 28.95 35 18 35 9.16 27.84 2 19 2Z" fill="${fill}" stroke="#ffffff" stroke-width="2.5" stroke-linejoin="round" />
    <path d="M7.6 14.6C9.2 9.4 13.7 5.7 19 5.7c3.6 0 6.8 1.5 9.1 4.1" fill="none" stroke="${sheen}" stroke-width="1.6" stroke-linecap="round" opacity="0.55" />
    <circle cx="19" cy="17.8" r="10.8" fill="#fffdf8" />
    <circle cx="19" cy="17.8" r="9.6" fill="none" stroke="${ring}" stroke-width="1.1" />
    <text x="19" y="18.2" text-anchor="middle" dominant-baseline="central" fill="${textFill}" font-family="Plus Jakarta Sans, Inter, sans-serif" font-size="14" font-weight="900">${letter}</text>
  </svg>`;
}

export function createPinIcon(category, count = 1) {
  const isVehicle = category === 'vehicle';
  const cls = isVehicle ? 'pin-vehicle' : 'pin-house';
  const showCount = isVehicle && Number(count) > 1;
  return L.divIcon({
    className: 'drop-pin-wrapper',
    html: `
      <div class="drop-pin ${cls}${showCount ? ' has-count' : ''}">
        ${showCount ? `<span class="drop-pin-count" aria-label="${Number(count)} vehicles">${Number(count)}</span>` : ''}
        <span class="drop-pin-waves" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="drop-pin-anchor" aria-hidden="true"></span>
        <span class="drop-pin-shadow" aria-hidden="true"></span>
        ${renderPinSvg(category, 38, 48)}
      </div>
    `,
    iconSize: [38, 48],
    iconAnchor: [19, 47],
    popupAnchor: [0, showCount ? -52 : -44],
  });
}

/**
 * Group vehicle pins sharing the same coordinates into one pin with count.
 * Property pins stay individual.
 */
export function groupMapPins(pins) {
  const groups = [];
  const vehBuckets = new Map();
  for (const p of pins || []) {
    if (p.category === 'vehicle') {
      const lat = Number(p.lat);
      const lng = Number(p.lng);
      const key = `v:${lat.toFixed(4)},${lng.toFixed(4)}`;
      if (vehBuckets.has(key)) {
        vehBuckets.get(key).items.push(p);
      } else {
        const g = { key, category: 'vehicle', lat, lng, items: [p] };
        vehBuckets.set(key, g);
        groups.push(g);
      }
    } else {
      groups.push({ key: `h:${p.id}`, category: p.category, lat: Number(p.lat), lng: Number(p.lng), items: [p] });
    }
  }
  return groups;
}

export function buildOwnerHeadHtml({ name, avatar = '', verified = false, sub = '', userId = null, countFallback = null, isSheet = false }) {
  const safeName = name || 'Rental';
  const avatarHtml =
    countFallback != null
      ? `<span class="mpg-avatar mpg-count-dot">${Number(countFallback)}</span>`
      : avatar
      ? `<img class="mpg-avatar" src="${escapeHtml(avatar)}" alt="${escapeHtml(safeName)}" />`
      : `<span class="mpg-avatar">${escapeHtml(initials(safeName))}</span>`;
  const inner = `
    ${avatarHtml}
    <div class="mpg-head-info">
      <div class="mpg-name"><span>${escapeHtml(safeName)}</span>${verified ? icon.verifiedTick : ''}</div>
      ${sub ? `<div class="mpg-sub">${sub}</div>` : ''}
    </div>
  `;
  const cls = `mpg-head${isSheet ? ' mpg-sheet-head' : ''}`;
  if (userId && countFallback == null) {
    return `<a href="/users/${userId}" data-link class="${cls} mpg-head-link">${inner}</a>`;
  }
  return `<div class="${cls}">${inner}</div>`;
}

export function buildGroupPopupHtml(group) {
  const items = group.items || [];
  if (items.length === 1) return buildPinPopupHtml(items[0]);
  const first = items[0];
  const uniqueOwners = new Set(items.map((x) => x.user_id));
  const singleOwner = uniqueOwners.size === 1;
  const rentalName = singleOwner ? first.owner_shop_name || first.owner_name || 'Rental' : `${items.length} Vehicles Here`;
  const subParts = [`${items.length} vehicle${items.length === 1 ? '' : 's'}`];
  if (first.area_name) subParts.push(escapeHtml(first.area_name));

  return `
    <div class="mp-card mpg-card">
      ${buildOwnerHeadHtml({
        name: rentalName,
        avatar: singleOwner ? first.owner_avatar || '' : '',
        verified: singleOwner && Boolean(first.owner_is_verified),
        sub: subParts.join(' &bull; '),
        userId: singleOwner ? first.user_id : null,
        countFallback: singleOwner ? null : items.length,
      })}
      <div class="mpg-list">
        ${items
          .map(
            (v) => `
          <a href="/listings/${v.id}" data-link class="mpg-item">
            ${
              v.thumbnail
                ? `<img class="mpg-thumb" src="${escapeHtml(v.thumbnail)}" alt="${escapeHtml(v.title)}" />`
                : `<span class="mpg-thumb mpg-thumb-empty">No</span>`
            }
            <span class="mpg-item-body">
              <span class="mpg-item-title">${escapeHtml(v.title)}</span>
              <span class="mpg-item-price">Rs. ${formatPrice(v.price)} <small>${formatUnit(v.price_unit)}</small></span>
            </span>
          </a>
        `
          )
          .join('')}
      </div>
      ${singleOwner && first.user_id ? `<a href="/users/${first.user_id}" data-link class="mp-btn">View Rental Page</a>` : ''}
    </div>
  `;
}

export function buildPinPopupHtml(pin) {
  const isVeh = pin.category === 'vehicle';
  const sub = pin.sub_type || (isVeh ? 'Vehicle' : 'Property');
  const ownerName = pin.owner_shop_name || pin.owner_name || 'Rental';
  const headSub = [sub, pin.area_name].filter(Boolean).map(escapeHtml).join(' &bull; ');

  return `
    <div class="mp-card">
      ${buildOwnerHeadHtml({
        name: ownerName,
        avatar: pin.owner_avatar || '',
        verified: Boolean(pin.owner_is_verified),
        sub: headSub,
        userId: pin.user_id || null,
      })}
      <div class="mp-row">
        ${
          pin.thumbnail
            ? `<div class="mp-media">
                 <img src="${escapeHtml(pin.thumbnail)}" alt="${escapeHtml(pin.title)}" />
               </div>`
            : `<div class="mp-media mp-media-empty">
                 <span>No photo</span>
               </div>`
        }
        <div class="mp-body">
          <div class="mp-title">${escapeHtml(pin.title)}</div>
          <div class="mp-price">Rs. ${formatPrice(pin.price)} <span>${formatUnit(pin.price_unit)}</span></div>
        </div>
      </div>
      <a href="/listings/${pin.id}" data-link class="mp-btn">View Listing</a>
    </div>
  `;
}

export function addTileLayer(map) {
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors',
  }).addTo(map);
}

/**
 * Interactive draggable pin map picker used in Dashboard & Admin coordinate editor.
 */
export function initPickerMap(container, { lat, lng, zoom = 14, category = 'vehicle', locked = false, onChange }) {
  if (!window.L || !container) return null;
  const safeLat = Number.isFinite(Number(lat)) ? Number(lat) : 7.1265;
  const safeLng = Number.isFinite(Number(lng)) ? Number(lng) : 80.0706;

  let isLocked = Boolean(locked);
  const map = L.map(container, { scrollWheelZoom: !isLocked }).setView([safeLat, safeLng], zoom);
  addTileLayer(map);

  const marker = L.marker([safeLat, safeLng], {
    draggable: !isLocked,
    icon: createPinIcon(category),
  }).addTo(map);

  const notify = (latLng) => {
    if (!isLocked && onChange) onChange(Number(latLng.lat.toFixed(6)), Number(latLng.lng.toFixed(6)));
  };

  marker.on('dragend', () => notify(marker.getLatLng()));
  map.on('click', (e) => {
    if (isLocked) return;
    marker.setLatLng(e.latlng);
    notify(e.latlng);
  });

  setTimeout(() => map.invalidateSize(), 150);

  return {
    map,
    marker,
    setPosition(newLat, newLng, newZoom) {
      const la = Number(newLat);
      const ln = Number(newLng);
      if (!Number.isFinite(la) || !Number.isFinite(ln)) return;
      marker.setLatLng([la, ln]);
      map.setView([la, ln], newZoom || map.getZoom());
    },
    setCategory(newCategory) {
      marker.setIcon(createPinIcon(newCategory));
    },
    setLocked(nextLocked) {
      isLocked = Boolean(nextLocked);
      if (isLocked) {
        marker.dragging?.disable();
        map.scrollWheelZoom?.disable();
      } else {
        marker.dragging?.enable();
        map.scrollWheelZoom?.enable();
      }
    },
  };
}
