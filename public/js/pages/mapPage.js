import { apiRequest, escapeHtml, formatPrice, formatUnit, spinnerHtml } from '../api.js';
import { state } from '../state.js';
import { createPinIcon, buildPinPopupHtml, addTileLayer, renderPinSvg } from '../components/mapHelper.js';
import { renderBannerSocial } from '../components/header.js';

export async function renderMapPage(root, params) {
  const initialCategory = params.get('category') || '';
  const initialArea = params.get('area_id') || '';
  const focusId = params.get('focus') ? Number(params.get('focus')) : null;
  const areas = state.locations.areas || [];

  root.innerHTML = `
    <div class="page-banner has-banner-social">
      <div class="container">
        <h1>Map</h1>
      </div>
      ${renderBannerSocial()}
    </div>

    <div class="map-page-bar">
      <div class="map-bar-inner">
        <select id="map-cat" class="select map-ctrl">
          <option value="">All</option>
          <option value="vehicle" ${initialCategory === 'vehicle' ? 'selected' : ''}>Vehicles</option>
          <option value="house" ${initialCategory === 'house' ? 'selected' : ''}>Properties</option>
        </select>
        <select id="map-area" class="select map-ctrl">
          <option value="">All Areas</option>
          ${areas
            .map(
              (a) =>
                `<option value="${a.id}" ${String(a.id) === initialArea ? 'selected' : ''}>${escapeHtml(a.name)}</option>`
            )
            .join('')}
        </select>
        <input id="map-search" class="input map-ctrl map-ctrl-search" placeholder="Search..." />
        <button type="button" id="map-clear" class="btn btn-outline btn-sm map-bar-btn">Clear</button>
        <button type="button" id="map-side-tab" class="btn btn-yellow btn-sm mobile-lists-btn map-bar-btn" aria-label="Open listings">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5.566 4.657A4.505 4.505 0 0 1 6.75 4.5h10.5c.41 0 .806.055 1.183.157A3 3 0 0 0 15.75 3h-7.5a3 3 0 0 0-2.684 1.657ZM2.25 12a3 3 0 0 1 3-3h13.5a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H5.25a3 3 0 0 1-3-3v-6ZM5.25 7.5c-.41 0-.806.055-1.184.157A3 3 0 0 1 6.75 6h10.5a3 3 0 0 1 2.683 1.657A4.505 4.505 0 0 0 18.75 7.5H5.25Z"/></svg>
          Lists (<span id="map-btn-count">0</span>)
        </button>
        <div class="map-legend">
          <span class="legend-item">${renderPinSvg('vehicle', 19, 25)}Vehicles</span>
          <span class="legend-item">${renderPinSvg('house', 19, 25)}Properties</span>
        </div>
      </div>
    </div>

    <div id="map-backdrop" class="filter-backdrop map-backdrop"></div>

    <div class="map-workspace">
      <aside class="map-sidebar" id="map-sidebar" aria-label="Map listings">
        <div class="map-sidebar-header">
          <span>Listings <span id="map-pin-count">0</span></span>
          <button type="button" id="map-close-btn" class="filter-close-btn map-close-btn" aria-label="Close listings">&times;</button>
        </div>
        <div id="map-sidebar-list">
          ${spinnerHtml('Loading listings...')}
        </div>
      </aside>
      <div class="map-canvas" id="community-map"></div>
    </div>

    <div id="map-sheet" class="map-sheet" role="dialog" aria-label="Selected listing" hidden></div>
  `;

  const defaultLat = Number(state.settings.map_default_lat || 7.126);
  const defaultLng = Number(state.settings.map_default_lng || 80.082);
  const defaultZoom = Number(state.settings.map_default_zoom || 13);

  const mapEl = document.getElementById('community-map');
  if (!window.L || !mapEl) {
    mapEl.innerHTML = `<div class="empty-state" style="margin:30px"><h3>Map library could not load</h3><p>Check your connection or refresh the page.</p></div>`;
    return;
  }

  const isMobileMap = () => window.innerWidth <= 720;
  const mapSidebar = document.getElementById('map-sidebar');
  const mapBackdrop = document.getElementById('map-backdrop');
  const sheetEl = document.getElementById('map-sheet');

  const openMapList = () => {
    hideSheet();
    mapSidebar?.classList.add('open');
    mapBackdrop?.classList.add('open');
    document.body.style.overflow = 'hidden';
  };
  const closeMapList = () => {
    mapSidebar?.classList.remove('open');
    mapBackdrop?.classList.remove('open');
    document.body.style.overflow = '';
  };
  document.getElementById('map-side-tab')?.addEventListener('click', openMapList);
  document.getElementById('map-close-btn')?.addEventListener('click', closeMapList);
  mapBackdrop?.addEventListener('click', closeMapList);

  const map = L.map(mapEl, { scrollWheelZoom: true }).setView([defaultLat, defaultLng], defaultZoom);
  addTileLayer(map);
  const markersLayer = L.layerGroup().addTo(map);
  const markerById = new Map();

  let allPins = [];
  let filteredPins = [];
  let currentBounds = [];
  let activePinId = null;

  function setActiveMarkerVisual(pinId) {
    markerById.forEach((m, id) => {
      const el = m.getElement();
      const pinBox = el?.querySelector('.drop-pin');
      const isSelected = id === pinId;
      if (pinBox) pinBox.classList.toggle('is-selected', isSelected);
      m.setZIndexOffset(isSelected ? 900 : 0);
    });
    document.querySelectorAll('.map-list-item').forEach((el) => {
      el.classList.toggle('active', Number(el.dataset.pinId) === pinId);
    });
  }

  function hideSheet() {
    if (!sheetEl) return;
    sheetEl.classList.remove('is-open');
    sheetEl.hidden = true;
    sheetEl.innerHTML = '';
  }

  function clearSelection() {
    activePinId = null;
    setActiveMarkerVisual(null);
    hideSheet();
    map.closePopup();
  }

  function panPinVisible(marker, zoom, { forSheet = false, forPopup = false } = {}) {
    const targetZoom = Math.max(map.getZoom(), zoom || 15);
    const latLng = marker.getLatLng();
    const projected = map.project(latLng, targetZoom);
    // Offset down in screen pixels -> pin sits higher on map so bottom sheet doesn't cover it
    // Offset up in screen pixels -> pin sits lower on map so desktop popup doesn't clip at top
    const yOffset = forSheet ? 78 : forPopup ? -112 : 0;
    const adjusted = map.unproject([projected.x, projected.y + yOffset], targetZoom);
    map.setView(adjusted, targetZoom, { animate: true, duration: 0.3 });
  }

  function showMobileSheet(pin) {
    if (!sheetEl) return;
    const idx = filteredPins.findIndex((p) => p.id === pin.id);
    const total = filteredPins.length;
    const isVeh = pin.category === 'vehicle';
    const sub = pin.sub_type || (isVeh ? 'Vehicle' : 'Property');
    const loc = [pin.area_name, sub].filter(Boolean).join(' | ');

    sheetEl.innerHTML = `
      <button type="button" class="map-sheet-close" id="map-sheet-close" aria-label="Close preview">&times;</button>
      <div class="map-sheet-main">
        ${
          pin.thumbnail
            ? `<img class="map-sheet-thumb" src="${escapeHtml(pin.thumbnail)}" alt="${escapeHtml(pin.title)}" />`
            : `<div class="map-sheet-thumb card-empty">No photo</div>`
        }
        <div class="map-sheet-info">
          <div class="map-sheet-badges">
            <span class="mp-badge ${isVeh ? 'mp-veh' : 'mp-house'}">${isVeh ? 'Vehicle' : 'Property'}</span>
            ${total > 1 ? `<span class="map-sheet-pos">${idx + 1} / ${total}</span>` : ''}
          </div>
          <div class="map-sheet-price">Rs. ${formatPrice(pin.price)} <span>${formatUnit(pin.price_unit)}</span></div>
          <div class="map-sheet-title">${escapeHtml(pin.title)}</div>
          ${loc ? `<div class="map-sheet-meta">${escapeHtml(loc)}</div>` : ''}
        </div>
      </div>
      <div class="map-sheet-actions">
        ${
          total > 1
            ? `
          <button type="button" class="btn btn-outline btn-sm map-sheet-nav" id="map-sheet-prev" aria-label="Previous listing">&larr;</button>
          <button type="button" class="btn btn-outline btn-sm map-sheet-nav" id="map-sheet-next" aria-label="Next listing">&rarr;</button>
        `
            : ''
        }
        <a href="/listings/${pin.id}" data-link class="btn btn-yellow btn-sm map-sheet-cta">View Listing</a>
      </div>
    `;
    sheetEl.hidden = false;
    requestAnimationFrame(() => sheetEl.classList.add('is-open'));

    sheetEl.querySelector('#map-sheet-close')?.addEventListener('click', clearSelection);
    sheetEl.querySelector('#map-sheet-prev')?.addEventListener('click', () => {
      if (!filteredPins.length) return;
      const nextIdx = (idx - 1 + filteredPins.length) % filteredPins.length;
      selectPin(filteredPins[nextIdx].id, { fromSheet: true });
    });
    sheetEl.querySelector('#map-sheet-next')?.addEventListener('click', () => {
      if (!filteredPins.length) return;
      const nextIdx = (idx + 1) % filteredPins.length;
      selectPin(filteredPins[nextIdx].id, { fromSheet: true });
    });
  }

  function selectPin(pinId, { fromList = false, fromSheet = false, zoom = 15 } = {}) {
    const pin = filteredPins.find((p) => p.id === pinId) || allPins.find((p) => p.id === pinId);
    const marker = markerById.get(pinId);
    if (!pin || !marker) return;

    activePinId = pinId;
    setActiveMarkerVisual(pinId);

    if (fromList && window.innerWidth <= 980) {
      closeMapList();
    }

    if (isMobileMap()) {
      map.closePopup();
      showMobileSheet(pin);
      panPinVisible(marker, zoom, { forSheet: true });
    } else {
      hideSheet();
      // Center pin lower in viewport so popup card never clips behind sticky header/filter bar
      panPinVisible(marker, zoom, { forPopup: true });
      setTimeout(() => {
        if (activePinId === pinId && !isMobileMap()) {
          marker.openPopup();
        }
      }, fromSheet || fromList ? 320 : 120);
    }
  }

  map.on('click', () => {
    if (isMobileMap() && activePinId !== null) {
      clearSelection();
    }
  });

  function fitPinsView(targetBounds, animate = true) {
    const pts = targetBounds && targetBounds.length ? targetBounds : allPins.map((p) => [p.lat, p.lng]);
    if (!pts.length) {
      map.setView([defaultLat, defaultLng], defaultZoom, { animate });
      return;
    }
    const pad = isMobileMap() ? [32, 32] : [40, 40];
    if (animate && typeof map.flyToBounds === 'function') {
      map.flyToBounds(pts, { padding: pad, maxZoom: 15, duration: 0.45 });
    } else {
      map.fitBounds(pts, { padding: pad, maxZoom: 15 });
    }
  }

  // Crisp top-right "Reset view / Fit all pins" button
  const ResetControl = L.Control.extend({
    options: { position: 'topright' },
    onAdd() {
      const btn = L.DomUtil.create('button', 'map-reset-btn');
      btn.type = 'button';
      btn.title = 'Fit all pinned places';
      btn.setAttribute('aria-label', 'Reset map view to all pinned places');
      btn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2" fill="currentColor"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/></svg>`;
      L.DomEvent.disableClickPropagation(btn);
      L.DomEvent.on(btn, 'click', () => {
        clearSelection();
        fitPinsView(currentBounds.length ? currentBounds : null, true);
      });
      return btn;
    },
  });
  new ResetControl().addTo(map);

  function drawPins(pins, fitArea = false) {
    markersLayer.clearLayers();
    markerById.clear();
    filteredPins = pins;

    const listEl = document.getElementById('map-sidebar-list');
    const countEl = document.getElementById('map-pin-count');
    if (countEl) countEl.textContent = String(pins.length);
    const btnCountEl = document.getElementById('map-btn-count');
    if (btnCountEl) btnCountEl.textContent = String(pins.length);

    if (!pins.length) {
      currentBounds = [];
      clearSelection();
      listEl.innerHTML = `<div class="map-empty">No listings found.</div>`;
      return;
    }

    const bounds = [];
    pins.forEach((p) => {
      const marker = L.marker([p.lat, p.lng], { icon: createPinIcon(p.category, p.price) });
      marker.bindPopup(buildPinPopupHtml(p), {
        maxWidth: 260,
        minWidth: 240,
        offset: [0, -2],
        autoPanPaddingTopLeft: [20, 76],
        autoPanPaddingBottomRight: [20, 24],
      });
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        selectPin(p.id);
      });
      marker.addTo(markersLayer);
      markerById.set(p.id, marker);
      bounds.push([p.lat, p.lng]);
    });

    listEl.innerHTML = pins
      .map(
        (p) => `
      <div class="map-list-item${p.id === activePinId ? ' active' : ''}" data-pin-id="${p.id}">
        ${
          p.thumbnail
            ? `<img class="map-list-thumb" src="${escapeHtml(p.thumbnail)}" alt="${escapeHtml(p.title)}" loading="lazy" />`
            : `<div class="map-list-thumb card-empty">No photo</div>`
        }
        <div class="map-item-body">
          <div class="map-item-price">Rs. ${formatPrice(p.price)} <span>${formatUnit(p.price_unit)}</span></div>
          <div class="map-item-title">${escapeHtml(p.title)}</div>
          <div class="map-item-meta">${escapeHtml([p.area_name, p.sub_type || (p.category === 'vehicle' ? 'Vehicle' : 'Property')].filter(Boolean).join(' | '))}</div>
        </div>
      </div>
    `
      )
      .join('');

    listEl.querySelectorAll('.map-list-item').forEach((item) => {
      item.addEventListener('click', (e) => {
        if (e.target.closest('a')) return;
        selectPin(Number(item.dataset.pinId), { fromList: true });
      });
    });

    currentBounds = bounds;
    if (activePinId && !markerById.has(activePinId)) {
      clearSelection();
    } else if (activePinId) {
      setActiveMarkerVisual(activePinId);
    }

    if (fitArea && bounds.length) {
      fitPinsView(bounds, false);
    }
  }

  function applyLocalFilter(fitBounds = false) {
    const cat = document.getElementById('map-cat').value;
    const areaId = document.getElementById('map-area').value;
    const q = document.getElementById('map-search').value.trim().toLowerCase();

    const filtered = allPins.filter((p) => {
      if (cat && p.category !== cat) return false;
      if (areaId && String(p.area_id) !== areaId) return false;
      if (
        q &&
        !`${p.title} ${p.area_name || ''} ${p.address_line || ''} ${p.owner_shop_name || ''}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });

    drawPins(filtered, fitBounds);
  }

  try {
    const res = await apiRequest('/api/listings/map');
    allPins = res.pins || [];
    applyLocalFilter(true);

    if (focusId && markerById.has(focusId)) {
      setTimeout(() => selectPin(focusId, { zoom: 16 }), 180);
    } else if (initialArea) {
      const a = areas.find((x) => String(x.id) === initialArea);
      if (a && a.lat && a.lng) {
        map.setView([a.lat, a.lng], a.zoom || 14);
      }
    }
  } catch (err) {
    document.getElementById('map-sidebar-list').innerHTML = `<div class="alert alert-error" style="margin:14px">${escapeHtml(err.message)}</div>`;
  }

  document.getElementById('map-cat').addEventListener('change', () => applyLocalFilter(true));
  document.getElementById('map-area').addEventListener('change', (e) => {
    applyLocalFilter(true);
    const a = areas.find((x) => String(x.id) === e.target.value);
    if (a && a.lat && a.lng) map.setView([a.lat, a.lng], a.zoom || 14);
  });
  document.getElementById('map-search').addEventListener('input', () => applyLocalFilter(false));

  document.getElementById('map-clear').addEventListener('click', () => {
    document.getElementById('map-cat').value = '';
    document.getElementById('map-area').value = '';
    document.getElementById('map-search').value = '';
    clearSelection();
    applyLocalFilter(true);
  });

  setTimeout(() => {
    map.invalidateSize();
    if (!focusId && !initialArea && currentBounds.length) {
      fitPinsView(currentBounds, false);
    }
  }, 150);
}
