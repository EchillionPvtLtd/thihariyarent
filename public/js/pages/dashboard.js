import { apiRequest, escapeHtml, formatPrice, formatUnit, initials, extractCoordsFromMapUrl, confirmAction, setButtonBusy, showAlert, toast, spinnerHtml, icon, USER_MAX_PHOTO_MB, USER_MAX_PHOTO_BYTES } from '../api.js';
import { isFirebaseConfigured, getFirebaseSignInProviders, changeFirebasePassword, friendlyFirebaseError } from '../firebaseClient.js';
import { state, navigate, refreshBootstrap } from '../state.js';
import { renderHeader } from '../components/header.js';
import { firebaseSignOut } from '../firebaseClient.js';
import { initPickerMap } from '../components/mapHelper.js';
import { renderUserProfileView } from './userPage.js';

export async function renderDashboard(root, params) {
  if (!state.user) {
    navigate('/login');
    return;
  }
  const editIdParam = params.get('edit') ? Number(params.get('edit')) : null;
  const isAdminEditor =
    state.user.role === 'admin' && (Boolean(editIdParam) || params.get('tab') === 'new');
  if (state.user.role === 'admin' && !isAdminEditor) {
    navigate('/admin');
    return;
  }

  let activeTab = params.get('tab') || 'public';
  if (editIdParam) activeTab = 'new';

  let myListings = [];
  let publicData = null;
  let limits = state.limits;
  let usage = state.usage;
  let editingListing = null;

  async function loadMyData() {
    const res = await apiRequest('/api/my/listings');
    myListings = res.listings || [];
    limits = res.limits || state.limits;
    usage = res.usage || state.usage;
    state.limits = limits;
    state.usage = usage;
    if (state.user) {
      if (res.isVerified !== undefined) state.user.is_verified = Boolean(res.isVerified);
      if (res.verificationPending !== undefined) state.user.verification_pending = Boolean(res.verificationPending);
      if (res.accountType) state.user.account_type = res.accountType;
    }
    if (editIdParam && !editingListing) {
      editingListing = myListings.find((l) => l.id === editIdParam) || null;
      if (!editingListing && state.user.role === 'admin') {
        const one = await apiRequest(`/api/listings/${editIdParam}?noview=1`);
        editingListing = one.listing || null;
      }
    }
  }

  root.innerHTML = `<div class="container section">${spinnerHtml('Loading account...')}</div>`;

  try {
    await loadMyData();
  } catch (err) {
    root.innerHTML = `<div class="container section"><div class="alert alert-error">${escapeHtml(err.message)}</div></div>`;
    return;
  }

  const getAcctType = () =>
    state.user.role === 'admin' ? 'both' : ['vehicle', 'house', 'both'].includes(state.user.account_type) ? state.user.account_type : 'both';

  function quotaBlock() {
    const acctType = getAcctType();
    const isAdmin = state.user.role === 'admin';
    const showV = acctType === 'vehicle' || acctType === 'both';
    const showH = acctType === 'house' || acctType === 'both';
    const C = 150.8; // 2 * Math.PI * 24

    const ring = ({ label, sub = '', num, denom = '', pct = 0, full = false, tone = 'yellow' }) => {
      const clamped = Math.max(0, Math.min(100, pct));
      const offset = (C * (1 - clamped / 100)).toFixed(2);
      return `
        <div class="dash-qr-item">
          <div class="dash-qr-ring${full ? ' is-full' : tone === 'dark' ? ' is-dark' : ''}">
            <svg viewBox="0 0 58 58" aria-hidden="true">
              <circle class="dash-qr-track" cx="29" cy="29" r="24" />
              <circle class="dash-qr-fill" cx="29" cy="29" r="24" stroke-dasharray="${C}" stroke-dashoffset="${offset}" />
            </svg>
            <span class="dash-qr-val">${num}${denom ? `<small>/${denom}</small>` : ''}</span>
          </div>
          <span class="dash-qr-label">${label}</span>
          ${sub ? `<span class="dash-qr-sub">${sub}</span>` : ''}
        </div>
      `;
    };

    const vPct = isAdmin ? 100 : Math.round((usage.vehicles / Math.max(1, limits.maxVehicles)) * 100);
    const hPct = isAdmin ? 100 : Math.round((usage.houses / Math.max(1, limits.maxHouses)) * 100);
    const vFull = !isAdmin && usage.vehicles >= limits.maxVehicles;
    const hFull = !isAdmin && usage.houses >= limits.maxHouses;

    return `
      <div class="dash-quota-rings" role="status" aria-label="Listing limits">
        ${
          showV
            ? ring({
                label: 'Vehicles',
                num: usage.vehicles,
                denom: isAdmin ? '∞' : limits.maxVehicles,
                pct: vPct,
                full: vFull,
              })
            : ''
        }
        ${
          showH
            ? ring({
                label: 'Properties',
                num: usage.houses,
                denom: isAdmin ? '∞' : limits.maxHouses,
                pct: hPct,
                full: hFull,
              })
            : ''
        }
        ${ring({
          label: 'Max Photos',
          sub: 'Per listing',
          num: limits.maxImages,
          pct: 100,
          tone: 'dark',
        })}
      </div>
    `;
  }

  function renderStatusSelect(l) {
    const isAdmin = state.user.role === 'admin';
    const cur = l.status || 'active';
    const lockedPending = cur === 'pending' && !isAdmin;
    const toneCls =
      cur === 'active'
        ? 'is-active'
        : cur === 'rented'
        ? 'is-rented'
        : cur === 'pending'
        ? 'is-pending'
        : 'is-hidden';
    if (lockedPending) {
      return `<span class="badge badge-yellow">Pending</span>`;
    }
    return `
      <select class="select dash-status-select ${toneCls}" data-quick-status-id="${l.id}" aria-label="Change listing status">
        <option value="active" ${cur === 'active' ? 'selected' : ''}>Available</option>
        <option value="rented" ${cur === 'rented' ? 'selected' : ''}>Rented</option>
        ${isAdmin ? `<option value="pending" ${cur === 'pending' ? 'selected' : ''}>Pending</option>` : ''}
        <option value="hidden" ${cur === 'hidden' ? 'selected' : ''}>Hidden</option>
      </select>
    `;
  }

  function renderListingsTab() {
    return `
      <div class="panel-card">
        <div class="dash-panel-head">
          <h2>My Listings (${myListings.length})</h2>
          <button type="button" class="btn btn-yellow btn-sm" id="btn-go-new">Add Listing</button>
        </div>
        ${
          !myListings.length
            ? `<div class="empty-state"><h3>No listings yet</h3><p>Click "Add Listing" to upload your first vehicle or property.</p></div>`
            : `
          <div class="table-wrap dash-table-desktop">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Photo</th>
                  <th>Title</th>
                  <th>Category</th>
                  <th>Rate</th>
                  <th>Area</th>
                  <th>Status</th>
                  <th>Photos</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                ${myListings
                  .map(
                    (l) => `
                  <tr>
                    <td>
                      ${l.thumbnail ? `<img class="table-thumb" src="${escapeHtml(l.thumbnail)}" alt="" />` : `<div class="table-thumb listing-no-img" style="font-size:10px;">None</div>`}
                    </td>
                    <td>
                      <a href="/listings/${l.id}" data-link style="font-weight:700;">${escapeHtml(l.title)}</a>
                      ${l.is_featured ? `<span class="badge badge-yellow" style="margin-left:4px;font-size:9.5px;">Featured</span>` : ''}
                    </td>
                    <td>${l.category === 'vehicle' ? 'Vehicle' : 'Property'}</td>
                    <td style="font-weight:700;white-space:nowrap;">Rs. ${formatPrice(l.price)} ${formatUnit(l.price_unit)}</td>
                    <td>${escapeHtml(l.area_name || '-')}</td>
                    <td>${renderStatusSelect(l)}</td>
                    <td>${l.images.length} / ${limits.maxImages}</td>
                    <td>
                      <div class="table-actions">
                        <button type="button" class="btn btn-sm btn-outline" data-edit-id="${l.id}">Edit</button>
                        <button type="button" class="btn btn-sm btn-danger" data-del-id="${l.id}">Delete</button>
                      </div>
                    </td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>

          <div class="dash-mobile-list">
            ${myListings
              .map(
                (l) => `
              <div class="dash-m-card">
                <a href="/listings/${l.id}" data-link class="dash-m-top">
                  ${
                    l.thumbnail
                      ? `<img class="dash-m-thumb" src="${escapeHtml(l.thumbnail)}" alt="" loading="lazy" />`
                      : `<div class="dash-m-thumb dash-m-empty">No photo</div>`
                  }
                  <div class="dash-m-info">
                    <div class="dash-m-badges">
                      <span class="badge ${l.status === 'active' ? 'badge-green' : l.status === 'rented' ? 'badge-rented' : 'badge-hidden'}">${escapeHtml(l.status)}</span>
                      ${l.is_featured ? `<span class="badge badge-yellow">Featured</span>` : ''}
                      <span class="dash-m-cat">${l.category === 'vehicle' ? 'Vehicle' : 'Property'}</span>
                    </div>
                    <div class="dash-m-title">${escapeHtml(l.title)}</div>
                    <div class="dash-m-price">Rs. ${formatPrice(l.price)} <span>${formatUnit(l.price_unit)}</span></div>
                    <div class="dash-m-meta">${escapeHtml(l.area_name || '-')} | ${l.images.length}/${limits.maxImages} photos</div>
                  </div>
                </a>
                <div class="dash-m-actions">
                  ${renderStatusSelect(l)}
                  <button type="button" class="btn btn-sm btn-outline" data-edit-id="${l.id}">Edit</button>
                  <button type="button" class="btn btn-sm btn-danger" data-del-id="${l.id}">Delete</button>
                </div>
              </div>
            `
              )
              .join('')}
          </div>
        `
        }
      </div>
    `;
  }

  function renderListingFormTab() {
    const isEdit = Boolean(editingListing);
    const l = editingListing || {};
    const acctType = getAcctType();
    const category = isEdit ? l.category : acctType === 'house' ? 'house' : 'vehicle';
    const isVehLocked = state.user.role !== 'admin' && category === 'vehicle';
    const ownerHasCoords =
      state.user.lat !== null &&
      state.user.lng !== null &&
      state.user.lat !== undefined &&
      state.user.lng !== undefined &&
      state.user.lat !== '' &&
      state.user.lng !== '' &&
      Number.isFinite(Number(state.user.lat)) &&
      Number.isFinite(Number(state.user.lng));
    const d = l.details || {};
    const { provinces, districts, areas } = state.locations;
    const defaultLat =
      isVehLocked && ownerHasCoords
        ? Number(state.user.lat)
        : Number(l.lat || state.user.lat || state.settings.map_default_lat || 7.1265);
    const defaultLng =
      isVehLocked && ownerHasCoords
        ? Number(state.user.lng)
        : Number(l.lng || state.user.lng || state.settings.map_default_lng || 80.0706);
    const defaultGmap = isVehLocked
      ? state.user.google_map_url || ''
      : l.google_map_url || state.user.google_map_url || '';

    const existingImgs = isEdit ? l.images || [] : [];

    return `
      <div class="panel-card">
        <div class="dash-panel-head">
          <h2>${isEdit ? `Edit Listing #${l.id}` : 'Add Listing'}</h2>
          ${isEdit ? `<button type="button" class="btn btn-sm btn-outline" id="cancel-edit-btn">Cancel Edit</button>` : ''}
        </div>
        <div id="listing-form-alert"></div>

        <form id="listing-form">
          <div class="field">
            <label>Listing Category *</label>
            ${
              acctType === 'both'
                ? `<div class="inline-mode-switch">
                     <button type="button" data-form-cat="vehicle" class="${category === 'vehicle' ? 'active' : ''}" ${isEdit ? 'disabled' : ''}>Vehicle</button>
                     <button type="button" data-form-cat="house" class="${category === 'house' ? 'active' : ''}" ${isEdit ? 'disabled' : ''}>Property</button>
                   </div>`
                : `<div class="acct-type-pill">
                     <span class="badge badge-dark">${category === 'house' ? 'Property Account' : 'Vehicle Account'}</span>
                     <span class="field-hint" style="margin:0;">Your account is registered for ${category === 'house' ? 'properties' : 'vehicles'} only.</span>
                   </div>`
            }
            <input type="hidden" name="category" id="lf-category" value="${category}" />
            <div class="field-hint" id="lf-quota-note"></div>
          </div>

          <div class="form-grid-2">
            <div class="field">
              <label for="lf-title">Title *</label>
              <input id="lf-title" name="title" class="input" required value="${escapeHtml(l.title || '')}" placeholder="e.g. Suzuki Wagon R 2018 or 2BR Annex / Room Thihariya" />
            </div>
            <div class="field">
              <label for="lf-status">Availability</label>
              <select id="lf-status" name="status" class="select">
                <option value="active" ${l.status === 'active' || !l.status ? 'selected' : ''}>Available</option>
                <option value="rented" ${l.status === 'rented' ? 'selected' : ''}>Rented</option>
                ${state.user.role === 'admin' ? `<option value="pending" ${l.status === 'pending' ? 'selected' : ''}>Pending Review</option>` : ''}
                <option value="hidden" ${l.status === 'hidden' ? 'selected' : ''}>Hidden (Draft)</option>
              </select>
            </div>
          </div>

          <div class="form-grid-3">
            <div class="field">
              <label for="lf-price">Price (LKR Rs.) *</label>
              <input id="lf-price" name="price" type="number" min="1" step="1" class="input" required value="${escapeHtml(l.price || '')}" placeholder="6500" />
            </div>
            <div class="field">
              <label for="lf-unit">Billing Unit</label>
              <select id="lf-unit" name="price_unit" class="select">
                <option value="day" ${(l.price_unit || (category === 'vehicle' ? 'day' : 'month')) === 'day' ? 'selected' : ''}>Per Day</option>
                <option value="week" ${l.price_unit === 'week' ? 'selected' : ''}>Per Week</option>
                <option value="month" ${(l.price_unit || (category === 'vehicle' ? 'day' : 'month')) === 'month' ? 'selected' : ''}>Per Month</option>
              </select>
            </div>
            <div class="field">
              <label for="lf-deposit">Deposit / Key Money</label>
              <input id="lf-deposit" name="deposit" class="input" value="${escapeHtml(l.deposit || '')}" placeholder="e.g. Rs. 15,000 or 6 months" />
            </div>
          </div>

          <div id="lf-dynamic-specs"></div>

          <div class="field">
            <label for="lf-desc">Description</label>
            <textarea id="lf-desc" name="description" class="textarea" placeholder="Describe condition, rules, included facilities, nearby landmarks...">${escapeHtml(l.description || '')}</textarea>
          </div>

          <div class="form-grid-2">
            <div class="field">
              <label for="lf-phone">Contact Phone</label>
              <input id="lf-phone" name="contact_phone" class="input" value="${escapeHtml(l.contact_phone || state.user.phone || '')}" />
            </div>
            <div class="field">
              <label for="lf-wa">WhatsApp Number</label>
              <input id="lf-wa" name="contact_whatsapp" class="input" value="${escapeHtml(l.contact_whatsapp || state.user.whatsapp || '')}" placeholder="94771234567" />
            </div>
          </div>

          <div class="panel-card" style="background:var(--soft);border:0;padding:20px;">
            <h3 style="margin:0 0 14px;font-size:15px;">Location &amp; Map Pin</h3>
            <div class="form-grid-3">
              <div class="field">
                <label for="lf-province">Province</label>
                <select id="lf-province" name="province_id" class="select">
                  ${provinces
                    .map(
                      (p) =>
                        `<option value="${p.id}" ${Number(l.province_id || provinces[0]?.id) === p.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div class="field">
                <label for="lf-district">District</label>
                <select id="lf-district" name="district_id" class="select">
                  ${districts
                    .map(
                      (dist) =>
                        `<option value="${dist.id}" ${Number(l.district_id || districts[0]?.id) === dist.id ? 'selected' : ''}>${escapeHtml(dist.name)}</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div class="field">
                <label for="lf-area">Area</label>
                <select id="lf-area" name="area_id" class="select">
                  ${areas
                    .map(
                      (a) =>
                        `<option value="${a.id}" data-lat="${a.lat || ''}" data-lng="${a.lng || ''}" ${Number(l.area_id || state.user.area_id || areas[0]?.id) === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`
                    )
                    .join('')}
                </select>
              </div>
            </div>
            <div class="field">
              <label for="lf-address">Road / Landmark</label>
              <input id="lf-address" name="address_line" class="input" value="${escapeHtml(l.address_line || '')}" placeholder="e.g. Kandy Road, near Thihariya Mosque" />
            </div>
            <div class="field">
              <label for="lf-gmap">Google Map Link${isVehLocked ? ' (Locked to Profile)' : ' (Optional)'}</label>
              <input id="lf-gmap" name="google_map_url" type="url" class="input${isVehLocked ? ' is-locked-field' : ''}" value="${escapeHtml(defaultGmap)}" placeholder="https://www.google.com/maps/@7.1265,80.0706,15z" ${isVehLocked ? 'readonly' : ''} />
            </div>
            <div class="form-grid-2">
              <div class="field">
                <label for="lf-lat">Latitude</label>
                <input id="lf-lat" name="lat" type="number" step="0.000001" class="input${isVehLocked ? ' is-locked-field' : ''}" value="${defaultLat}" ${isVehLocked ? 'readonly' : ''} />
              </div>
              <div class="field">
                <label for="lf-lng">Longitude</label>
                <input id="lf-lng" name="lng" type="number" step="0.000001" class="input${isVehLocked ? ' is-locked-field' : ''}" value="${defaultLng}" ${isVehLocked ? 'readonly' : ''} />
              </div>
            </div>
            <div class="field-hint" id="lf-map-hint">${
              isVehLocked
                ? ownerHasCoords
                  ? 'Locked to your account shop location. To change it, update your location in Edit Profile.'
                  : 'Vehicle location uses your account shop location. Set your Google Map link & coordinates in Edit Profile first.'
                : 'Click the map or drag the pin to place your exact rental location.'
            }</div>
            <div id="lf-picker-map" class="picker-map"></div>
          </div>

          <div class="panel-card" style="background:var(--soft);border:0;padding:20px;">
            <h3 style="margin:0 0 6px;font-size:15px;">Photos (Max ${limits.maxImages})</h3>
            <p class="field-hint" style="margin:0 0 10px;">Upload clear daylight photos. Current admin limit: ${limits.maxImages} image(s) per listing.</p>
            ${
              existingImgs.length
                ? `
              <div style="margin-bottom:10px;">
                <div style="font-size:12px;font-weight:700;margin-bottom:4px;">Existing Images</div>
                <div class="image-upload-grid" id="existing-imgs-grid">
                  ${existingImgs
                    .map(
                      (img) => `
                    <div class="upload-thumb" data-existing-id="${img.id}">
                      <img src="${escapeHtml(img.image_url)}" alt="" />
                      <button type="button" class="upload-thumb-remove" data-remove-existing="${img.id}" title="Remove">&times;</button>
                    </div>
                  `
                    )
                    .join('')}
                </div>
              </div>
            `
                : ''
            }
            <input id="lf-images" type="file" accept="image/*" multiple class="input" style="padding:7px;background:#fff;" />
            ${state.user.role === 'admin' ? '' : `<div class="field-hint">Max ${USER_MAX_PHOTO_MB} MB per photo (JPG, PNG, WebP, GIF).</div>`}
            <div class="image-upload-grid" id="new-imgs-preview"></div>
          </div>

          <button type="submit" class="btn btn-yellow btn-lg dash-submit-btn" id="lf-submit">${isEdit ? 'Save Changes' : 'Publish Listing'}</button>
        </form>
      </div>
    `;
  }

  function renderVerifyBox(u, compact = false) {
    const starSeal = `<svg class="verify-star-icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M8.603 3.799A4.49 4.49 0 0 1 12 2.25c1.357 0 2.573.6 3.397 1.549a4.49 4.49 0 0 1 3.498 1.307 4.491 4.491 0 0 1 1.307 3.497A4.49 4.49 0 0 1 21.75 12a4.49 4.49 0 0 1-1.549 3.397 4.491 4.491 0 0 1-1.307 3.497 4.491 4.491 0 0 1-3.497 1.307A4.49 4.49 0 0 1 12 21.75a4.49 4.49 0 0 1-3.397-1.549 4.49 4.49 0 0 1-3.498-1.306 4.491 4.491 0 0 1-1.307-3.498A4.49 4.49 0 0 1 2.25 12c0-1.357.6-2.573 1.549-3.397a4.49 4.49 0 0 1 1.307-3.497 4.49 4.49 0 0 1 3.497-1.307Zm7.007 6.387a.75.75 0 1 0-1.22-.872l-3.236 4.53L9.53 12.22a.75.75 0 0 0-1.06 1.06l2.25 2.25a.75.75 0 0 0 1.14-.094l3.75-5.25Z" clip-rule="evenodd"/></svg>`;
    if (u.is_verified) {
      return `
        <div class="verify-box is-verified">
          <div class="verify-box-lead">${starSeal}</div>
          <div class="verify-box-text">
            <strong>Verified Rental</strong>
            <span>Your account displays the red verified badge across Home and your listings.</span>
          </div>
        </div>
      `;
    }
    if (u.verification_pending) {
      return `
        <div class="verify-box is-pending">
          <div class="verify-box-lead">${starSeal}</div>
          <div class="verify-box-text">
            <strong>Verification Pending</strong>
            <span>Your request is waiting for admin review.</span>
          </div>
          <button type="button" id="btn-cancel-verify" class="btn btn-outline btn-sm">Cancel Request</button>
        </div>
      `;
    }
    return `
      <div class="verify-box">
        <div class="verify-box-lead">${starSeal}</div>
        <div class="verify-box-text">
          <strong>Rental Verification</strong>
          <span>${compact ? 'Send a request to admin to earn the red verified badge.' : 'Send a request to admin to verify your rental account and earn the red verified badge.'}</span>
        </div>
        <button type="button" id="btn-request-verify" class="btn btn-dark btn-sm">Get Verified</button>
      </div>
    `;
  }

  function renderProfileTab() {
    const u = state.user;
    const areas = state.locations.areas || [];
    return `
      <div class="panel-card">
        <div class="dash-panel-head">
          <h2>Profile Details</h2>
          <span class="badge ${u.account_type === 'house' ? 'badge-yellow' : 'badge-dark'}">${
            u.role === 'admin'
              ? 'Admin (All)'
              : u.account_type === 'house'
              ? 'Property Account'
              : u.account_type === 'vehicle'
              ? 'Vehicle Account'
              : 'Vehicles & Properties'
          }</span>
        </div>
        <div id="verify-alert"></div>
        ${renderVerifyBox(u, false)}
        <div id="profile-alert"></div>
        <form id="profile-form">
          <div class="field">
            <label>Profile Image</label>
            <div class="avatar-upload-preview">
              ${
                u.avatar_url
                  ? `<img id="prof-avatar-preview" class="avatar-preview-img" src="${escapeHtml(u.avatar_url)}" alt="" />`
                  : `<div id="prof-avatar-preview" class="avatar-preview-img">${escapeHtml(initials(u.name))}</div>`
              }
              <input id="p-avatar" name="avatar" type="file" accept="image/*" class="input" style="padding:6px;max-width:300px;" />
            </div>
            ${state.user.role === 'admin' ? '' : `<div class="field-hint">Max ${USER_MAX_PHOTO_MB} MB (JPG, PNG, WebP, GIF).</div>`}
          </div>

          <div class="form-grid-2">
            <div class="field">
              <label for="p-name">Display Name *</label>
              <input id="p-name" name="name" class="input" required value="${escapeHtml(u.name)}" />
            </div>
            <div class="field">
              <label for="p-shop">Rental / Business Name</label>
              <input id="p-shop" name="shop_name" class="input" value="${escapeHtml(u.shop_name || '')}" placeholder="Optional business name" />
            </div>
          </div>

          <div class="form-grid-2">
            <div class="field">
              <label for="p-phone">Phone</label>
              <input id="p-phone" name="phone" class="input" value="${escapeHtml(u.phone || '')}" />
            </div>
            <div class="field">
              <label for="p-wa">WhatsApp</label>
              <input id="p-wa" name="whatsapp" class="input" value="${escapeHtml(u.whatsapp || '')}" />
            </div>
          </div>

          <div class="field">
            <label for="p-area">Area</label>
            <select id="p-area" name="area_id" class="select">
              <option value="">Select Area</option>
              ${areas
                .map(
                  (a) =>
                    `<option value="${a.id}" ${Number(u.area_id) === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`
                )
                .join('')}
            </select>
          </div>

          <div class="field">
            <label for="p-gmap">Google Map Link</label>
            <input id="p-gmap" name="google_map_url" type="url" class="input" value="${escapeHtml(u.google_map_url || '')}" placeholder="https://www.google.com/maps/@7.1265,80.0706,15z" />
            <div class="field-hint">Shown on your listing pages; coordinates auto-fill when available.</div>
          </div>

          <div class="form-grid-2">
            <div class="field">
              <label for="p-lat">Latitude (OpenStreetMap Pin)</label>
              <input id="p-lat" name="lat" type="number" step="0.000001" class="input" value="${u.lat ?? ''}" placeholder="7.126500" />
            </div>
            <div class="field">
              <label for="p-lng">Longitude (OpenStreetMap Pin)</label>
              <input id="p-lng" name="lng" type="number" step="0.000001" class="input" value="${u.lng ?? ''}" placeholder="80.070600" />
            </div>
          </div>

          <div class="field">
            <label for="p-bio">About You / Business</label>
            <textarea id="p-bio" name="bio" class="textarea">${escapeHtml(u.bio || '')}</textarea>
          </div>

          <div class="dash-form-actions">
            <button type="submit" class="btn btn-yellow btn-lg">Save Profile</button>
            <a href="/users/${u.id}" data-link class="btn btn-outline btn-lg">View Public Page</a>
          </div>
        </form>
      </div>

      <div class="panel-card" id="user-password-card" style="margin-top:16px;">
        <div class="dash-panel-head">
          <h2>Change Password</h2>
        </div>
        <div id="user-password-note"></div>
        <div id="user-password-alert"></div>
        <form id="user-password-form">
          <div class="field">
            <label for="u-cur-pw">Current Password *</label>
            <input id="u-cur-pw" name="current_password" type="password" class="input" required autocomplete="current-password" placeholder="Enter current password" />
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label for="u-new-pw">New Password *</label>
              <input id="u-new-pw" name="new_password" type="password" class="input" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="Minimum 8 characters" />
            </div>
            <div class="field">
              <label for="u-confirm-pw">Confirm New Password *</label>
              <input id="u-confirm-pw" name="confirm_password" type="password" class="input" required minlength="8" maxlength="128" autocomplete="new-password" placeholder="Re-enter new password" />
            </div>
          </div>
          <div class="dash-form-actions">
            <button type="submit" class="btn btn-dark btn-lg" id="u-save-pw-btn">Update Password</button>
          </div>
        </form>
      </div>
    `;
  }

  function renderAboutTab() {
    const u = state.user;
    const areaObj = (state.locations.areas || []).find((a) => a.id === Number(u.area_id));
    const acctLabel =
      u.role === 'admin'
        ? 'Admin (All)'
        : u.account_type === 'house'
        ? 'Property Account'
        : u.account_type === 'vehicle'
        ? 'Vehicle Account'
        : 'Vehicles & Properties';
    const gmapUrl =
      u.google_map_url ||
      (u.lat && u.lng ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${u.lat},${u.lng}`)}` : '');

    return `
      <div class="fb-about-grid">
        <div class="fb-card">
          <div class="fb-card-head">
            <h2>About</h2>
            <button type="button" class="btn btn-sm fb-btn-sec" id="fb-about-edit-btn">Edit Details</button>
          </div>
          <div class="fb-about-list">
            <div class="fb-about-row">
              <span class="fb-about-lbl">Display Name</span>
              <strong>${escapeHtml(u.name)}</strong>
            </div>
            ${u.shop_name ? `<div class="fb-about-row"><span class="fb-about-lbl">Rental / Business</span><strong>${escapeHtml(u.shop_name)}</strong></div>` : ''}
            <div class="fb-about-row">
              <span class="fb-about-lbl">Account Type</span>
              <strong>${escapeHtml(acctLabel)}</strong>
            </div>
            <div class="fb-about-row">
              <span class="fb-about-lbl">Area</span>
              <strong>${escapeHtml(areaObj?.name || u.area_name || 'Not set')}</strong>
            </div>
            <div class="fb-about-row">
              <span class="fb-about-lbl">Phone</span>
              <strong>${escapeHtml(u.phone || 'Not set')}</strong>
            </div>
            <div class="fb-about-row">
              <span class="fb-about-lbl">WhatsApp</span>
              <strong>${escapeHtml(u.whatsapp || 'Not set')}</strong>
            </div>
            <div class="fb-about-row">
              <span class="fb-about-lbl">Latitude</span>
              <strong>${u.lat !== null && u.lat !== undefined && u.lat !== '' ? escapeHtml(u.lat) : 'Not set'}</strong>
            </div>
            <div class="fb-about-row">
              <span class="fb-about-lbl">Longitude</span>
              <strong>${u.lng !== null && u.lng !== undefined && u.lng !== '' ? escapeHtml(u.lng) : 'Not set'}</strong>
            </div>
            ${
              gmapUrl
                ? `<div class="fb-about-row"><span class="fb-about-lbl">Map Pin</span><a href="${escapeHtml(gmapUrl)}" target="_blank" rel="noopener" class="fb-about-link">Open in Google Maps</a></div>`
                : ''
            }
            ${u.bio ? `<div class="fb-about-row is-stack"><span class="fb-about-lbl">Bio</span><p>${escapeHtml(u.bio)}</p></div>` : ''}
          </div>
        </div>

        <div class="fb-card">
          <div class="fb-card-head">
            <h2>Verification &amp; Limits</h2>
          </div>
          <div id="verify-alert"></div>
          ${renderVerifyBox(u, true)}
          ${quotaBlock()}
          <div class="fb-about-row" style="margin-top:14px;padding-top:14px;border-top:1px solid var(--line);align-items:center;">
            <span class="fb-about-lbl">Password &amp; Security</span>
            <button type="button" class="btn btn-sm fb-btn-sec" id="fb-about-pw-btn">Change Password</button>
          </div>
        </div>
      </div>
    `;
  }

  function bindVerifyButtons() {
    document.getElementById('btn-request-verify')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (btn.disabled) return;
      const vAlert = document.getElementById('verify-alert');
      const done = setButtonBusy(btn, 'Sending...');
      if (vAlert) showAlert(vAlert, '');
      try {
        const res = await apiRequest('/api/account/request-verification', { method: 'POST' });
        publicData = null;
        await refreshBootstrap();
        draw();
        const msg = res.message || 'Verification request sent to admin.';
        const freshAlert = document.getElementById('verify-alert');
        if (freshAlert) showAlert(freshAlert, msg, 'success');
        toast(msg);
      } catch (err) {
        if (vAlert) showAlert(vAlert, err.message);
        toast(err.message, 'error');
        done();
      }
    });

    document.getElementById('btn-cancel-verify')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (btn.disabled) return;
      const vAlert = document.getElementById('verify-alert');
      const done = setButtonBusy(btn, 'Cancelling...');
      if (vAlert) showAlert(vAlert, '');
      try {
        const res = await apiRequest('/api/account/request-verification', { method: 'DELETE' });
        publicData = null;
        await refreshBootstrap();
        draw();
        const msg = res.message || 'Verification request cancelled.';
        const freshAlert = document.getElementById('verify-alert');
        if (freshAlert) showAlert(freshAlert, msg, 'success');
        toast(msg);
      } catch (err) {
        if (vAlert) showAlert(vAlert, err.message);
        toast(err.message, 'error');
        done();
      }
    });
  }

  async function doAccountLogout() {
    const ok = await confirmAction({
      title: 'Sign Out',
      message: 'Are you sure you want to sign out of your account?',
      confirmText: 'Sign Out',
      cancelText: 'Cancel',
      danger: true,
    });
    if (!ok) return;
    const done = setButtonBusy(document.getElementById('fb-signout-btn'), '');
    try {
      await firebaseSignOut().catch(() => {});
      await apiRequest('/api/auth/logout', { method: 'POST' });
      state.pendingFirebaseReg = null;
      document.body.classList.remove('is-account-page');
      await refreshBootstrap();
      renderHeader();
      toast('Signed out.');
      navigate('/');
    } catch (err) {
      toast(err.message, 'error');
      done();
    }
  }

  async function handleQuickPhotoUpload(field, file) {
    if (field !== 'avatar') return;
    try {
      const fd = new FormData();
      fd.set('name', state.user.name || '');
      fd.set('avatar', file);
      await apiRequest('/api/profile', { method: 'PUT', body: fd });
      publicData = null;
      await refreshBootstrap();
      renderHeader();
      toast('Profile photo updated.');
      draw();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function bindDashTabs(scope) {
    scope.querySelectorAll('[data-dtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.dtab;
        if (activeTab !== 'new') editingListing = null;
        draw();
      });
    });
  }

  function draw() {
    const isProfileView = activeTab === 'public' || activeTab === 'listings' || activeTab === 'about';
    if (isProfileView) {
      const ownerSection = activeTab === 'listings' ? 'manage' : activeTab === 'about' ? 'about' : 'listings';
      const ownerBodyHtml =
        ownerSection === 'manage'
          ? `${quotaBlock()}<div class="fb-manage-wrap">${renderListingsTab()}</div>`
          : ownerSection === 'about'
          ? renderAboutTab()
          : '';

      root.innerHTML = `<div id="dash-public-root" class="fb-account-root"></div>`;
      const mountEl = document.getElementById('dash-public-root');
      renderUserProfileView(mountEl, state.user.id, {
        embedded: true,
        ownerMode: true,
        ownerSection,
        ownerBodyHtml,
        ownerListings: myListings,
        cachedData: publicData,
        onLoaded: (d) => {
          publicData = d;
        },
        onOwnerStatusChange: async (id, next) => {
          await apiRequest(`/api/listings/${id}/status`, {
            method: 'PATCH',
            body: { status: next },
          });
          const item = myListings.find((l) => l.id === id);
          if (item) item.status = next;
          publicData = null;
          toast(`Status changed to ${next === 'active' ? 'Available' : next === 'rented' ? 'Rented' : 'Hidden'}.`);
        },
        onOwnerSectionChange: (sec) => {
          activeTab = sec === 'manage' ? 'listings' : sec === 'about' ? 'about' : 'public';
          draw();
        },
        onOwnerAddListing: () => {
          editingListing = null;
          activeTab = 'new';
          draw();
        },
        onOwnerEditProfile: () => {
          activeTab = 'profile';
          draw();
        },
        onOwnerSignOut: doAccountLogout,
        onOwnerUpload: handleQuickPhotoUpload,
        onMounted: () => {
          if (ownerSection === 'manage') bindListingsTab();
          if (ownerSection === 'about') {
            bindVerifyButtons();
            document.getElementById('fb-about-edit-btn')?.addEventListener('click', () => {
              activeTab = 'profile';
              draw();
            });
            document.getElementById('fb-about-pw-btn')?.addEventListener('click', () => {
              activeTab = 'profile';
              draw();
              requestAnimationFrame(() => {
                document.getElementById('user-password-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              });
            });
          }
        },
      });
      return;
    }

    const isForm = activeTab === 'new';
    const subTitle = isForm ? (editingListing ? 'Edit Listing' : 'Add Listing') : 'Edit Profile';
    const content = isForm ? renderListingFormTab() : renderProfileTab();

    root.innerHTML = `
      <div class="fb-subpage">
        <div class="fb-subpage-bar">
          <div class="fb-container fb-subpage-inner">
            <button type="button" class="fb-sub-back" id="fb-sub-back-btn" aria-label="Back to profile">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="square" aria-hidden="true"><path d="M19 12H5"/><path d="M11 18l-6-6 6-6"/></svg>
            </button>
            <h1>${subTitle}</h1>
          </div>
        </div>
        <div class="fb-container fb-subpage-body">
          ${isForm ? quotaBlock() : ''}
          <div class="dash-main">${content}</div>
        </div>
      </div>
    `;

    document.getElementById('fb-sub-back-btn')?.addEventListener('click', () => {
      if (isAdminEditor) {
        navigate('/admin?tab=listings');
        return;
      }
      editingListing = null;
      activeTab = 'public';
      draw();
    });
    bindDashTabs(root);
    if (isForm) bindListingFormTab();
    if (activeTab === 'profile') bindProfileTab();
  }

  function bindListingsTab() {
    document.getElementById('btn-go-new')?.addEventListener('click', () => {
      editingListing = null;
      activeTab = 'new';
      draw();
    });
    root.querySelectorAll('[data-quick-status-id]').forEach((sel) => {
      let prev = sel.value;
      const applyTone = (val) => {
        sel.classList.remove('is-active', 'is-rented', 'is-pending', 'is-hidden');
        sel.classList.add(
          val === 'active' ? 'is-active' : val === 'rented' ? 'is-rented' : val === 'pending' ? 'is-pending' : 'is-hidden'
        );
      };
      sel.addEventListener('change', async () => {
        const id = Number(sel.dataset.quickStatusId);
        const next = sel.value;
        applyTone(next);
        sel.disabled = true;
        try {
          await apiRequest(`/api/listings/${id}/status`, {
            method: 'PATCH',
            body: { status: next },
          });
          const item = myListings.find((l) => l.id === id);
          if (item) item.status = next;
          prev = next;
          publicData = null;
          // Sync matching duplicate select (desktop/mobile) and mobile badge if present
          root.querySelectorAll(`[data-quick-status-id="${id}"]`).forEach((other) => {
            other.value = next;
            other.classList.remove('is-active', 'is-rented', 'is-pending', 'is-hidden');
            other.classList.add(
              next === 'active' ? 'is-active' : next === 'rented' ? 'is-rented' : next === 'pending' ? 'is-pending' : 'is-hidden'
            );
          });
          const mBadge = sel.closest('.dash-m-card')?.querySelector('.dash-m-badges .badge:first-child');
          if (mBadge) {
            mBadge.className = `badge ${next === 'active' ? 'badge-green' : next === 'rented' ? 'badge-rented' : 'badge-hidden'}`;
            mBadge.textContent = next;
          }
          toast(`Status changed to ${next === 'active' ? 'Available' : next === 'rented' ? 'Rented' : next === 'pending' ? 'Pending' : 'Hidden'}.`);
        } catch (err) {
          sel.value = prev;
          applyTone(prev);
          toast(err.message || 'Could not update status.', 'error');
        } finally {
          sel.disabled = false;
        }
      });
    });

    root.querySelectorAll('[data-edit-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        editingListing = myListings.find((l) => l.id === Number(btn.dataset.editId)) || null;
        activeTab = 'new';
        draw();
      });
    });
    root.querySelectorAll('[data-del-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (btn.disabled) return;
        const id = Number(btn.dataset.delId);
        const ok = await confirmAction({
          title: 'Delete Listing',
          message: 'Permanently delete this listing and its photos?',
          confirmText: 'Delete',
          danger: true,
        });
        if (!ok) return;
        const done = setButtonBusy(btn, 'Deleting...');
        try {
          await apiRequest(`/api/listings/${id}`, { method: 'DELETE' });
          toast('Listing deleted.');
          publicData = null;
          await loadMyData();
          draw();
        } catch (err) {
          toast(err.message, 'error');
          done();
        }
      });
    });
  }

  function bindListingFormTab() {
    const isEdit = Boolean(editingListing);
    const l = editingListing || {};
    const d = l.details || {};
    const catInput = document.getElementById('lf-category');
    const dynSpecs = document.getElementById('lf-dynamic-specs');
    const quotaNote = document.getElementById('lf-quota-note');
    const removeIds = new Set();
    let newFiles = [];

    document.getElementById('cancel-edit-btn')?.addEventListener('click', () => {
      if (isAdminEditor) {
        navigate('/admin?tab=listings');
        return;
      }
      editingListing = null;
      activeTab = 'listings';
      draw();
    });

    function renderDynamicFields(cat) {
      if (state.user.role !== 'admin' && !isEdit) {
        const used = cat === 'vehicle' ? usage.vehicles : usage.houses;
        const max = cat === 'vehicle' ? limits.maxVehicles : limits.maxHouses;
        quotaNote.innerHTML =
          used >= max
            ? `<span style="color:var(--danger);font-weight:700;">Limit reached (${used}/${max}). Remove an existing ${cat} or contact admin.</span>`
            : `Quota: ${used} of ${max} ${cat}(s) used.`;
      } else {
        quotaNote.textContent = '';
      }

      if (cat === 'vehicle') {
        dynSpecs.innerHTML = `
          <div class="form-grid-3">
            <div class="field">
              <label>Vehicle Type</label>
              <select name="d_vehicleType" class="select">
                ${['Car', 'Van', 'SUV', 'Three-Wheeler', 'Motorbike', 'Lorry']
                  .map((t) => `<option value="${t}" ${d.vehicleType === t ? 'selected' : ''}>${t}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="field">
              <label>Brand / Make</label>
              <input name="d_brand" class="input" value="${escapeHtml(d.brand || '')}" placeholder="Toyota, Suzuki, Honda" />
            </div>
            <div class="field">
              <label>Model</label>
              <input name="d_model" class="input" value="${escapeHtml(d.model || '')}" placeholder="Wagon R, Prius, Dio" />
            </div>
          </div>
          <div class="form-grid-3">
            <div class="field">
              <label>Year</label>
              <input name="d_year" class="input" value="${escapeHtml(d.year || '')}" placeholder="2018" />
            </div>
            <div class="field">
              <label>Transmission</label>
              <select name="d_transmission" class="select">
                <option value="Automatic" ${d.transmission === 'Automatic' ? 'selected' : ''}>Automatic</option>
                <option value="Manual" ${d.transmission === 'Manual' ? 'selected' : ''}>Manual</option>
              </select>
            </div>
            <div class="field">
              <label>Fuel Type</label>
              <select name="d_fuel" class="select">
                ${['Petrol', 'Diesel', 'Hybrid', 'Electric']
                  .map((f) => `<option value="${f}" ${d.fuel === f ? 'selected' : ''}>${f}</option>`)
                  .join('')}
              </select>
            </div>
          </div>
          <div class="form-grid-3">
            <div class="field">
              <label>Seats</label>
              <input name="d_seats" class="input" value="${escapeHtml(d.seats || '')}" placeholder="4" />
            </div>
            <div class="field">
              <label>AC</label>
              <select name="d_ac" class="select">
                <option value="Yes" ${d.ac === 'Yes' ? 'selected' : ''}>Yes</option>
                <option value="No" ${d.ac === 'No' ? 'selected' : ''}>No</option>
              </select>
            </div>
            <div class="field">
              <label>Driver Option</label>
              <select name="d_driverOption" class="select">
                ${['Self-Drive', 'With Driver', 'Both']
                  .map((o) => `<option value="${o}" ${d.driverOption === o ? 'selected' : ''}>${o}</option>`)
                  .join('')}
              </select>
            </div>
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label>Mileage Limit</label>
              <input name="d_mileageLimit" class="input" value="${escapeHtml(d.mileageLimit || '')}" placeholder="100 km / day" />
            </div>
            <div class="field">
              <label>Plate Prefix</label>
              <input name="d_plateArea" class="input" value="${escapeHtml(d.plateArea || '')}" placeholder="WP CBD" />
            </div>
          </div>
        `;
      } else {
        dynSpecs.innerHTML = `
          <div class="form-grid-3">
            <div class="field">
              <label>Property Type</label>
              <select name="d_propertyType" class="select">
                ${['House', 'Annex', 'Upstairs Unit', 'Room', 'Commercial']
                  .map((t) => `<option value="${t}" ${d.propertyType === t ? 'selected' : ''}>${t}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="field">
              <label>Bedrooms</label>
              <input name="d_bedrooms" class="input" value="${escapeHtml(d.bedrooms || '')}" placeholder="3" />
            </div>
            <div class="field">
              <label>Bathrooms</label>
              <input name="d_bathrooms" class="input" value="${escapeHtml(d.bathrooms || '')}" placeholder="2" />
            </div>
          </div>
          <div class="form-grid-3">
            <div class="field">
              <label>Floor Area (sq ft)</label>
              <input name="d_sqft" class="input" value="${escapeHtml(d.sqft || '')}" placeholder="1400" />
            </div>
            <div class="field">
              <label>Land Size (Perches)</label>
              <input name="d_perches" class="input" value="${escapeHtml(d.perches || '')}" placeholder="10" />
            </div>
            <div class="field">
              <label>Furnishing</label>
              <select name="d_furnished" class="select">
                ${['Unfurnished', 'Semi-Furnished', 'Furnished']
                  .map((f) => `<option value="${f}" ${d.furnished === f ? 'selected' : ''}>${f}</option>`)
                  .join('')}
              </select>
            </div>
          </div>
          <div class="form-grid-3">
            <div class="field">
              <label>Parking</label>
              <input name="d_parking" class="input" value="${escapeHtml(d.parking || '')}" placeholder="1 Car / Bike" />
            </div>
            <div class="field">
              <label>AC</label>
              <input name="d_ac" class="input" value="${escapeHtml(d.ac || '')}" placeholder="No / Master Bedroom" />
            </div>
            <div class="field">
              <label>Water &amp; Electricity</label>
              <input name="d_utilities" class="input" value="${escapeHtml(d.utilities || '')}" placeholder="Separate Meters" />
            </div>
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label>Minimum Lease</label>
              <input name="d_minLease" class="input" value="${escapeHtml(d.minLease || '')}" placeholder="12 Months" />
            </div>
            <div class="field">
              <label>Road Access</label>
              <input name="d_roadAccess" class="input" value="${escapeHtml(d.roadAccess || '')}" placeholder="12 ft Tarred Road" />
            </div>
          </div>
        `;
      }
    }

    renderDynamicFields(catInput.value);

    // Draggable pin map picker (locked for non-admin vehicle listings)
    const gmapInput = document.getElementById('lf-gmap');
    const latInput = document.getElementById('lf-lat');
    const lngInput = document.getElementById('lf-lng');
    const mapHintEl = document.getElementById('lf-map-hint');
    const ownerHasCoords =
      state.user.lat !== null &&
      state.user.lng !== null &&
      state.user.lat !== undefined &&
      state.user.lng !== undefined &&
      state.user.lat !== '' &&
      state.user.lng !== '' &&
      Number.isFinite(Number(state.user.lat)) &&
      Number.isFinite(Number(state.user.lng));
    const isVehLocked = (cat) => state.user.role !== 'admin' && cat === 'vehicle';

    const picker = initPickerMap(document.getElementById('lf-picker-map'), {
      lat: Number(latInput.value),
      lng: Number(lngInput.value),
      zoom: 14,
      category: catInput.value,
      locked: isVehLocked(catInput.value),
      onChange: (la, ln) => {
        if (isVehLocked(catInput.value)) return;
        latInput.value = la;
        lngInput.value = ln;
      },
    });

    const applyLocationLock = (cat) => {
      const locked = isVehLocked(cat);
      [gmapInput, latInput, lngInput].forEach((el) => {
        if (!el) return;
        el.readOnly = locked;
        el.classList.toggle('is-locked-field', locked);
      });
      if (locked) {
        if (gmapInput) gmapInput.value = state.user.google_map_url || '';
        if (ownerHasCoords) {
          latInput.value = Number(state.user.lat);
          lngInput.value = Number(state.user.lng);
          picker?.setPosition(Number(state.user.lat), Number(state.user.lng), 15);
        }
        if (mapHintEl) {
          mapHintEl.textContent = ownerHasCoords
            ? 'Locked to your account shop location. To change it, update your location in Edit Profile.'
            : 'Vehicle location uses your account shop location. Set your Google Map link & coordinates in Edit Profile first.';
        }
      } else if (mapHintEl) {
        mapHintEl.textContent = 'Click the map or drag the pin to place your exact rental location.';
      }
      picker?.setLocked(locked);
    };

    latInput.addEventListener('change', () => {
      if (!isVehLocked(catInput.value)) picker?.setPosition(latInput.value, lngInput.value);
    });
    lngInput.addEventListener('change', () => {
      if (!isVehLocked(catInput.value)) picker?.setPosition(latInput.value, lngInput.value);
    });
    gmapInput?.addEventListener('input', (e) => {
      if (isVehLocked(catInput.value)) return;
      const coords = extractCoordsFromMapUrl(e.target.value);
      if (coords) {
        latInput.value = coords.lat;
        lngInput.value = coords.lng;
        picker?.setPosition(coords.lat, coords.lng, 15);
      }
    });

    const lfProv = document.getElementById('lf-province');
    const lfDist = document.getElementById('lf-district');
    const lfArea = document.getElementById('lf-area');
    const { districts: allDists, areas: allAreas } = state.locations;

    const refreshLfAreas = (did) => {
      const filtered = allAreas.filter((a) => !did || String(a.district_id) === String(did));
      lfArea.innerHTML = filtered
        .map(
          (a) =>
            `<option value="${a.id}" data-lat="${a.lat || ''}" data-lng="${a.lng || ''}">${escapeHtml(a.name)}</option>`
        )
        .join('');
      const first = filtered[0];
      if (!isVehLocked(catInput.value) && first && first.lat && first.lng) {
        latInput.value = first.lat;
        lngInput.value = first.lng;
        picker?.setPosition(first.lat, first.lng, 14);
      }
    };

    lfProv.addEventListener('change', () => {
      const pid = lfProv.value;
      const filteredDists = allDists.filter((d) => !pid || String(d.province_id) === String(pid));
      lfDist.innerHTML = filteredDists
        .map((d) => `<option value="${d.id}">${escapeHtml(d.name)}</option>`)
        .join('');
      refreshLfAreas(filteredDists[0]?.id || '');
    });

    lfDist.addEventListener('change', () => refreshLfAreas(lfDist.value));

    lfArea.addEventListener('change', (e) => {
      if (isVehLocked(catInput.value)) return;
      const opt = e.target.selectedOptions[0];
      if (opt && opt.dataset.lat && opt.dataset.lng) {
        latInput.value = opt.dataset.lat;
        lngInput.value = opt.dataset.lng;
        picker?.setPosition(opt.dataset.lat, opt.dataset.lng, 14);
      }
    });

    root.querySelectorAll('[data-form-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (isEdit) return;
        const c = btn.dataset.formCat;
        catInput.value = c;
        root.querySelectorAll('[data-form-cat]').forEach((b) => b.classList.toggle('active', b === btn));
        document.getElementById('lf-unit').value = c === 'vehicle' ? 'day' : 'month';
        renderDynamicFields(c);
        picker?.setCategory(c);
        applyLocationLock(c);
      });
    });

    // Existing image removals
    root.querySelectorAll('[data-remove-existing]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const imgId = Number(btn.dataset.removeExisting);
        removeIds.add(imgId);
        btn.closest('.upload-thumb')?.remove();
      });
    });

    // New image previews enforcing admin maxImages
    const imgInput = document.getElementById('lf-images');
    const previewGrid = document.getElementById('new-imgs-preview');
    function renderNewPreviews() {
      previewGrid.innerHTML = newFiles
        .map(
          (f, idx) => `
        <div class="upload-thumb">
          <img src="${URL.createObjectURL(f)}" alt="" />
          <button type="button" class="upload-thumb-remove" data-remove-new="${idx}">&times;</button>
        </div>
      `
        )
        .join('');
      previewGrid.querySelectorAll('[data-remove-new]').forEach((rb) => {
        rb.addEventListener('click', () => {
          const i = Number(rb.dataset.removeNew);
          newFiles.splice(i, 1);
          renderNewPreviews();
        });
      });
    }

    imgInput.addEventListener('change', () => {
      const existingKept = isEdit ? (l.images || []).filter((i) => !removeIds.has(i.id)).length : 0;
      const remaining = Math.max(0, limits.maxImages - existingKept);
      let selected = Array.from(imgInput.files || []);
      if (state.user.role !== 'admin') {
        const oversized = selected.filter((f) => f.size > USER_MAX_PHOTO_BYTES);
        if (oversized.length) {
          toast(`Skipped ${oversized.length} photo(s) larger than ${USER_MAX_PHOTO_MB} MB.`, 'error');
          selected = selected.filter((f) => f.size <= USER_MAX_PHOTO_BYTES);
        }
      }
      if (selected.length > remaining) {
        toast(`Maximum ${limits.maxImages} image(s) allowed per listing. Taking the first ${remaining}.`, 'error');
      }
      newFiles = selected.slice(0, remaining);
      renderNewPreviews();
    });

    // Submit
    const form = document.getElementById('listing-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const alertEl = document.getElementById('listing-form-alert');
      const submitBtn = document.getElementById('lf-submit');
      if (submitBtn?.disabled) return;
      alertEl.innerHTML = '';
      const done = setButtonBusy(submitBtn, isEdit ? 'Saving...' : 'Publishing...');

      try {
        const rawFd = new FormData(form);
        const cat = rawFd.get('category');
        const details = {};
        for (const [k, v] of rawFd.entries()) {
          if (k.startsWith('d_')) details[k.slice(2)] = v;
        }

        const fd = new FormData();
        for (const field of [
          'category',
          'title',
          'description',
          'price',
          'price_unit',
          'deposit',
          'status',
          'province_id',
          'district_id',
          'area_id',
          'address_line',
          'lat',
          'lng',
          'google_map_url',
          'contact_phone',
          'contact_whatsapp',
        ]) {
          fd.set(field, String(rawFd.get(field) ?? ''));
        }
        fd.set('details', JSON.stringify(details));
        if (isEdit) {
          fd.set('remove_image_ids', JSON.stringify(Array.from(removeIds)));
        }
        newFiles.forEach((file) => fd.append('images', file));

        await apiRequest(isEdit ? `/api/listings/${l.id}` : '/api/listings', {
          method: isEdit ? 'PUT' : 'POST',
          body: fd,
        });

        toast(isEdit ? 'Listing updated.' : 'Listing published!');
        editingListing = null;
        publicData = null;
        await refreshBootstrap();
        if (isAdminEditor) {
          navigate('/admin?tab=listings');
          return;
        }
        await loadMyData();
        activeTab = 'listings';
        draw();
      } catch (err) {
        showAlert(alertEl, err.message);
        done();
      }
    });
  }

  function bindProfileTab() {
    bindVerifyButtons();

    document.getElementById('p-gmap')?.addEventListener('input', (e) => {
      const coords = extractCoordsFromMapUrl(e.target.value);
      if (coords) {
        document.getElementById('p-lat').value = coords.lat;
        document.getElementById('p-lng').value = coords.lng;
      }
    });

    document.getElementById('p-avatar')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      if (state.user.role !== 'admin' && f.size > USER_MAX_PHOTO_BYTES) {
        toast(`Profile photo must be ${USER_MAX_PHOTO_MB} MB or smaller.`, 'error');
        e.target.value = '';
        return;
      }
      const prev = document.getElementById('prof-avatar-preview');
      if (prev) {
        prev.outerHTML = `<img id="prof-avatar-preview" class="avatar-preview-img" src="${URL.createObjectURL(f)}" alt="" />`;
      }
    });

    const form = document.getElementById('profile-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const alertEl = document.getElementById('profile-alert');
      const saveBtn = form.querySelector('button[type="submit"]');
      if (saveBtn?.disabled) return;
      alertEl.innerHTML = '';
      const done = setButtonBusy(saveBtn, 'Saving...');
      try {
        const fd = new FormData(form);
        await apiRequest('/api/profile', { method: 'PUT', body: fd });
        publicData = null;
        await refreshBootstrap();
        renderHeader();
        showAlert(alertEl, 'Profile saved.', 'success');
        toast('Profile updated.');
      } catch (err) {
        showAlert(alertEl, err.message);
      } finally {
        done();
      }
    });

    const pwForm = document.getElementById('user-password-form');
    const pwNote = document.getElementById('user-password-note');
    const pwAlert = document.getElementById('user-password-alert');
    const u = state.user;
    const isFirebaseAcct = Boolean(u.firebase_uid);

    if (isFirebaseAcct && isFirebaseConfigured() && pwForm && pwNote) {
      getFirebaseSignInProviders().then((providers) => {
        if (!pwForm.isConnected) return;
        const hasPassword = providers.includes('password');
        const hasGoogle = providers.includes('google.com');
        if (hasGoogle && !hasPassword) {
          pwForm.style.display = 'none';
          pwNote.innerHTML = `<div class="alert alert-info" style="margin-bottom:0;">You signed in with Google. To change your password, please manage it in your Google Account security settings.</div>`;
        }
      });
    }

    pwForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = document.getElementById('u-save-pw-btn');
      if (saveBtn?.disabled) return;
      const fd = new FormData(pwForm);
      const current_password = String(fd.get('current_password') || '');
      const new_password = String(fd.get('new_password') || '');
      const confirm_password = String(fd.get('confirm_password') || '');
      pwAlert.innerHTML = '';

      if (!current_password) {
        showAlert(pwAlert, 'Please enter your current password.');
        return;
      }
      if (new_password.length < 8) {
        showAlert(pwAlert, 'New password must be at least 8 characters.');
        return;
      }
      if (new_password.length > 128) {
        showAlert(pwAlert, 'Password is too long.');
        return;
      }
      if (new_password !== confirm_password) {
        showAlert(pwAlert, 'New password and confirmation do not match.');
        return;
      }

      const ok = await confirmAction({
        title: 'Change Password',
        message: isFirebaseAcct
          ? 'Update your account password now?'
          : 'Update your password and sign out all other active devices?',
        confirmText: 'Update Password',
      });
      if (!ok) return;

      const done = setButtonBusy(saveBtn, 'Updating...');
      try {
        if (isFirebaseAcct) {
          await changeFirebasePassword(u.email, current_password, new_password);
        } else {
          await apiRequest('/api/account/password', {
            method: 'PUT',
            body: { current_password, new_password },
          });
        }
        pwForm.reset();
        showAlert(pwAlert, 'Password updated successfully.', 'success');
        toast('Password updated.');
      } catch (err) {
        const msg = isFirebaseAcct
          ? err?.code === 'auth/wrong-password' || err?.code === 'auth/invalid-credential'
            ? 'Current password is incorrect.'
            : friendlyFirebaseError(err)
          : err.message;
        showAlert(pwAlert, msg);
      } finally {
        done();
      }
    });
  }

  draw();
}
