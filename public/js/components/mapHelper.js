import { escapeHtml, formatPrice, formatUnit } from '../api.js';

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

export function renderPinSvg(category, width = 34, height = 44) {
  const isVehicle = category === 'vehicle';
  const color = isVehicle ? '#e52424' : '#111111';
  const letter = isVehicle ? 'V' : 'H';
  return `<svg viewBox="0 0 36 46" width="${width}" height="${height}" aria-hidden="true">
    <path d="M18 1C8.61 1 1 8.61 1 18c0 12.2 17 26.5 17 26.5S35 30.2 35 18C35 8.61 27.39 1 18 1z" fill="${color}" />
    <circle cx="18" cy="17.5" r="10" fill="#fffdf8" />
    <text x="18" y="17.8" text-anchor="middle" dominant-baseline="central" fill="${color}" font-family="Plus Jakarta Sans, Inter, sans-serif" font-size="12" font-weight="800">${letter}</text>
  </svg>`;
}

export function createPinIcon(category) {
  const isVehicle = category === 'vehicle';
  const cls = isVehicle ? 'pin-vehicle' : 'pin-house';
  return L.divIcon({
    className: 'drop-pin-wrapper',
    html: `
      <div class="drop-pin ${cls}">
        <span class="drop-pin-shadow"></span>
        ${renderPinSvg(category, 34, 44)}
      </div>
    `,
    iconSize: [34, 44],
    iconAnchor: [17, 42],
    popupAnchor: [0, -38],
  });
}

export function buildPinPopupHtml(pin) {
  const isVeh = pin.category === 'vehicle';
  const sub = pin.sub_type || (isVeh ? 'Vehicle' : 'Property');
  const loc = [pin.area_name, sub].filter(Boolean).join(' | ');
  return `
    <div class="mp-card">
      ${
        pin.thumbnail
          ? `<div class="mp-media">
               <img src="${escapeHtml(pin.thumbnail)}" alt="${escapeHtml(pin.title)}" />
               <span class="mp-badge ${isVeh ? 'mp-veh' : 'mp-house'}">${isVeh ? 'Vehicle' : 'Property'}</span>
             </div>`
          : ''
      }
      <div class="mp-body">
        <div class="mp-price">Rs. ${formatPrice(pin.price)} <span>${formatUnit(pin.price_unit)}</span></div>
        <div class="mp-title">${escapeHtml(pin.title)}</div>
        ${loc ? `<div class="mp-meta">${escapeHtml(loc)}</div>` : ''}
        <a href="/listings/${pin.id}" data-link class="mp-btn">View Listing</a>
      </div>
    </div>
  `;
}

export function addTileLayer(map) {
  L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    {
      maxZoom: 19,
      attribution: 'Tiles &copy; Esri &mdash; Source: Esri, TomTom, Garmin, OpenStreetMap contributors',
    }
  ).addTo(map);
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
