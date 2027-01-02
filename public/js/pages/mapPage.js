import { getCachedApi, escapeHtml, formatPrice, formatUnit, spinnerHtml, isPhoneView } from '../api.js';
import { state } from '../state.js';
import { createPinIcon, buildPinPopupHtml, buildGroupPopupHtml, buildOwnerHeadHtml, groupMapPins, addTileLayer, renderPinSvg } from '../components/mapHelper.js';

export async function renderMapPage(root, params) {
  const initialCategory = params.get('category') || '';
  const initialArea = params.get('area_id') || '';
  const focusId = params.get('focus') ? Number(params.get('focus')) : null;
  const areas = state.locations.areas || [];

  root.innerHTML = `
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

  const isMobileMap = () => isPhoneView();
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
  const markerByGroupKey = new Map();
  const groupByPinId = new Map();
  const groupByKey = new Map();

  let allPins = [];
  let filteredPins = [];
  let currentGroups = [];
  let currentBounds = [];
  let activePinId = null;
  let activeGroupKey = null;

  function setActiveMarkerVisual(pinId, groupKey = null) {
    const resolvedGroupKey = groupKey || (pinId ? groupByPinId.get(pinId)?.key : null);
    mapEl.classList.toggle('has-active-pin', Boolean(resolvedGroupKey));
    markerByGroupKey.forEach((m, key) => {
      const el = m.getElement();
      const pinBox = el?.querySelector('.drop-pin');
      const isSelected = key === resolvedGroupKey;
      const baseZ = (groupByKey.get(key)?.items?.length || 0) > 1 ? 100 : 0;
      if (pinBox) pinBox.classList.toggle('is-selected', isSelected);
      m.setZIndexOffset(isSelected ? 900 : baseZ);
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
    activeGroupKey = null;
    setActiveMarkerVisual(null, null);
    hideSheet();
    map.closePopup();
  }

  function panPinVisible(marker, zoom, { forSheet = false, forGroupSheet = false, forPopup = false } = {}) {
    const targetZoom = Math.max(map.getZoom(), zoom || 15);
    const latLng = marker.getLatLng();
    const projected = map.project(latLng, targetZoom);
    // Offset down in screen pixels -> pin sits higher on map so bottom sheet doesn't cover it
    // Offset up in screen pixels -> pin sits lower on map so desktop popup doesn't clip at top
    const yOffset = forGroupSheet ? 102 : forSheet ? 62 : forPopup ? -68 : 0;
    const adjusted = map.unproject([projected.x, projected.y + yOffset], targetZoom);
    map.setView(adjusted, targetZoom, { animate: true, duration: 0.3 });
  }

  function showMobileSheet(pin) {
    if (!sheetEl) return;
    const gKey = groupByPinId.get(pin.id)?.key;
    const gIdx = Math.max(0, currentGroups.findIndex((g) => g.key === gKey));
    const total = currentGroups.length;
    const isVeh = pin.category === 'vehicle';
    const sub = pin.sub_type || (isVeh ? 'Vehicle' : 'Property');
    const ownerName = pin.owner_shop_name || pin.owner_name || 'Rental';
    const headParts = [sub, pin.area_name].filter(Boolean).map(escapeHtml);
    if (total > 1) headParts.push(`${gIdx + 1} / ${total}`);

    sheetEl.innerHTML = `
      <button type="button" class="map-sheet-close" id="map-sheet-close" aria-label="Close preview">&times;</button>
      ${buildOwnerHeadHtml({
        name: ownerName,
        avatar: pin.owner_avatar || '',
        verified: Boolean(pin.owner_is_verified),
        sub: headParts.join(' &bull; '),
        userId: pin.user_id || null,
        isSheet: true,
      })}
      <div class="map-sheet-main">
        ${
          pin.thumbnail
            ? `<img class="map-sheet-thumb" src="${escapeHtml(pin.thumbnail)}" alt="${escapeHtml(pin.title)}" />`
            : `<div class="map-sheet-thumb card-empty">No photo</div>`
        }
        <div class="map-sheet-info">
          <div class="map-sheet-title">${escapeHtml(pin.title)}</div>
          <div class="map-sheet-price">Rs. ${formatPrice(pin.price)} <span>${formatUnit(pin.price_unit)}</span></div>
        </div>
      </div>
      <div class="map-sheet-actions">
        ${
          total > 1
            ? `
          <button type="button" class="btn btn-outline btn-sm map-sheet-nav" id="map-sheet-prev" aria-label="Previous location">&larr;</button>
          <button type="button" class="btn btn-outline btn-sm map-sheet-nav" id="map-sheet-next" aria-label="Next location">&rarr;</button>
        `
            : ''
        }
        <a href="/listings/${pin.id}" data-link class="btn btn-dark btn-sm map-sheet-cta">View Listing</a>
      </div>
    `;
    sheetEl.hidden = false;
    requestAnimationFrame(() => sheetEl.classList.add('is-open'));

    sheetEl.querySelector('#map-sheet-close')?.addEventListener('click', clearSelection);
    sheetEl.querySelector('#map-sheet-prev')?.addEventListener('click', () => {
      if (!currentGroups.length) return;
      const nextIdx = (gIdx - 1 + currentGroups.length) % currentGroups.length;
      selectGroup(currentGroups[nextIdx]);
    });
    sheetEl.querySelector('#map-sheet-next')?.addEventListener('click', () => {
      if (!currentGroups.length) return;
      const nextIdx = (gIdx + 1) % currentGroups.length;
      selectGroup(currentGroups[nextIdx]);
    });
  }

  function showMobileGroupSheet(group) {
    if (!sheetEl) return;
    const gIdx = Math.max(0, currentGroups.findIndex((g) => g.key === group.key));
    const total = currentGroups.length;
    const items = group.items || [];
    const first = items[0];
    const singleOwner = new Set(items.map((x) => x.user_id)).size === 1;
    const rentalName = singleOwner ? first.owner_shop_name || first.owner_name || 'Rental' : `${items.length} Vehicles Here`;
    const subParts = [`${items.length} vehicle${items.length === 1 ? '' : 's'}`];
    if (first.area_name) subParts.push(escapeHtml(first.area_name));
    if (total > 1) subParts.push(`${gIdx + 1} / ${total}`);

    sheetEl.innerHTML = `
      <button type="button" class="map-sheet-close" id="map-sheet-close" aria-label="Close preview">&times;</button>
      ${buildOwnerHeadHtml({
        name: rentalName,
        avatar: singleOwner ? first.owner_avatar || '' : '',
        verified: singleOwner && Boolean(first.owner_is_verified),
        sub: subParts.join(' &bull; '),
        userId: singleOwner ? first.user_id : null,
        countFallback: singleOwner ? null : items.length,
        isSheet: true,
      })}
      <div class="mpg-list mpg-sheet-list">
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
      ${
        total > 1 || (singleOwner && first.user_id)
          ? `<div class="map-sheet-actions">
              ${
                total > 1
                  ? `<button type="button" class="btn btn-outline btn-sm map-sheet-nav" id="map-sheet-prev" aria-label="Previous location">&larr;</button>
                     <button type="button" class="btn btn-outline btn-sm map-sheet-nav" id="map-sheet-next" aria-label="Next location">&rarr;</button>`
                  : ''
              }
              ${singleOwner && first.user_id ? `<a href="/users/${first.user_id}" data-link class="btn btn-dark btn-sm map-sheet-cta">View Rental Page</a>` : ''}
            </div>`
          : ''
      }
    `;
    sheetEl.hidden = false;
    requestAnimationFrame(() => sheetEl.classList.add('is-open'));
    sheetEl.querySelector('#map-sheet-close')?.addEventListener('click', clearSelection);
    sheetEl.querySelector('#map-sheet-prev')?.addEventListener('click', () => {
      if (!currentGroups.length) return;
      const nextIdx = (gIdx - 1 + currentGroups.length) % currentGroups.length;
      selectGroup(currentGroups[nextIdx]);
    });
    sheetEl.querySelector('#map-sheet-next')?.addEventListener('click', () => {
      if (!currentGroups.length) return;
      const nextIdx = (gIdx + 1) % currentGroups.length;
      selectGroup(currentGroups[nextIdx]);
    });
  }

  function selectGroup(group, { zoom = 15 } = {}) {
    const marker = markerByGroupKey.get(group.key);
    if (!marker) return;
    activePinId = group.items.length === 1 ? group.items[0].id : null;
    activeGroupKey = group.key;
    setActiveMarkerVisual(activePinId, group.key);
    if (isMobileMap()) {
      map.closePopup();
      if (group.items.length > 1) {
        showMobileGroupSheet(group);
        panPinVisible(marker, zoom, { forGroupSheet: true });
      } else {
        showMobileSheet(group.items[0]);
        panPinVisible(marker, zoom, { forSheet: true });
      }
    } else {
      hideSheet();
      panPinVisible(marker, zoom, { forPopup: true });
      setTimeout(() => {
        if (activeGroupKey === group.key && !isMobileMap()) marker.openPopup();
      }, 140);
    }
  }

  function selectPin(pinId, { fromList = false, fromSheet = false, zoom = 15 } = {}) {
    const pin = filteredPins.find((p) => p.id === pinId) || allPins.find((p) => p.id === pinId);
    const group = groupByPinId.get(pinId);
    const marker = markerById.get(pinId);
    if (!pin || !marker) return;

    activePinId = pinId;
    activeGroupKey = group?.key || null;
    setActiveMarkerVisual(pinId, activeGroupKey);

    if (fromList && isPhoneView()) {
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
          if (group && group.items.length > 1) {
            marker._restoreGroupPopup = true;
            marker.setPopupContent(buildPinPopupHtml(pin));
          }
          marker.openPopup();
        }
      }, fromSheet || fromList ? 320 : 120);
    }
  }

  map.on('click', () => {
    if (isMobileMap() && (activePinId !== null || activeGroupKey !== null)) {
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
      btn.innerHTML = `<svg width="34" height="34" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <g stroke="#ffffff" stroke-width="5.4" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="6.8"/>
          <line x1="12" y1="2.2" x2="12" y2="5.2"/>
          <line x1="12" y1="18.8" x2="12" y2="21.8"/>
          <line x1="2.2" y1="12" x2="5.2" y2="12"/>
          <line x1="18.8" y1="12" x2="21.8" y2="12"/>
          <circle cx="12" cy="12" r="2.7" fill="#ffffff"/>
        </g>
        <g stroke="#0a0a0a" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="6.8"/>
          <line x1="12" y1="2.2" x2="12" y2="5.2"/>
          <line x1="12" y1="18.8" x2="12" y2="21.8"/>
          <line x1="2.2" y1="12" x2="5.2" y2="12"/>
          <line x1="18.8" y1="12" x2="21.8" y2="12"/>
        </g>
        <circle cx="12" cy="12" r="2.7" fill="#0a0a0a"/>
      </svg>`;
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
    markerByGroupKey.clear();
    groupByPinId.clear();
    groupByKey.clear();
    filteredPins = pins;

    const listEl = document.getElementById('map-sidebar-list');
    const countEl = document.getElementById('map-pin-count');
    if (countEl) countEl.textContent = String(pins.length);
    const btnCountEl = document.getElementById('map-btn-count');
    if (btnCountEl) btnCountEl.textContent = String(pins.length);

    if (!pins.length) {
      currentGroups = [];
      currentBounds = [];
      clearSelection();
      listEl.innerHTML = `<div class="map-empty">No listings found.</div>`;
      return;
    }

    const groups = groupMapPins(pins);
    currentGroups = groups;
    const bounds = [];
    groups.forEach((g) => {
      const isMulti = g.items.length > 1;
      const marker = L.marker([g.lat, g.lng], {
        icon: createPinIcon(g.category, g.items.length),
        zIndexOffset: isMulti ? 100 : 0,
      });
      marker.bindPopup(isMulti ? buildGroupPopupHtml(g) : buildPinPopupHtml(g.items[0]), {
        maxWidth: 300,
        minWidth: 272,
        offset: [0, -2],
        autoPanPaddingTopLeft: [20, 76],
        autoPanPaddingBottomRight: [20, 24],
      });
      marker.on('popupclose', () => {
        if (isMulti && marker._restoreGroupPopup) {
          marker._restoreGroupPopup = false;
          marker.setPopupContent(buildGroupPopupHtml(g));
        }
        if (!isMobileMap() && activeGroupKey === g.key) {
          activePinId = null;
          activeGroupKey = null;
          setActiveMarkerVisual(null, null);
        }
      });
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        if (isMulti) selectGroup(g);
        else selectPin(g.items[0].id);
      });
      marker.addTo(markersLayer);
      markerByGroupKey.set(g.key, marker);
      groupByKey.set(g.key, g);
      g.items.forEach((p) => {
        markerById.set(p.id, marker);
        groupByPinId.set(p.id, g);
      });
      bounds.push([g.lat, g.lng]);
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
    } else if (activeGroupKey && !markerByGroupKey.has(activeGroupKey)) {
      clearSelection();
    } else if (activePinId) {
      setActiveMarkerVisual(activePinId);
    } else if (activeGroupKey) {
      setActiveMarkerVisual(null, activeGroupKey);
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
    const res = await getCachedApi('/api/listings/map', 25_000);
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
