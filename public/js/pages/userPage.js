import { getCachedApi, escapeHtml, initials, cleanPhoneHref, whatsappHref, nativeShare, spinnerHtml, icon, uiIcon, toast, USER_MAX_PHOTO_MB, USER_MAX_PHOTO_BYTES } from '../api.js';
import { state } from '../state.js';
import { renderListingCard } from '../components/cards.js';

export const DEFAULT_COVER_URL = '/images/default-cover.jpg?v=2';

const backArrowSvg = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><path d="M19 12H5"/><path d="M11 18l-6-6 6-6"/></svg>`;
const cameraSvg = `<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 9a3.75 3.75 0 1 0 0 7.5A3.75 3.75 0 0 0 12 9Z"/><path fill-rule="evenodd" d="M9.344 3.071a49.52 49.52 0 0 1 5.312 0c.967.052 1.83.585 2.332 1.39l.821 1.317c.24.383.645.643 1.11.71.386.054.77.113 1.152.177 1.432.239 2.429 1.493 2.429 2.909V18a3 3 0 0 1-3 3h-15a3 3 0 0 1-3-3V9.574c0-1.416.997-2.67 2.429-2.909.382-.064.766-.123 1.151-.178a1.56 1.56 0 0 0 1.11-.71l.822-1.315a2.942 2.942 0 0 1 2.332-1.39ZM6.75 12.75a5.25 5.25 0 1 1 10.5 0 5.25 5.25 0 0 1-10.5 0Zm12-1.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Z" clip-rule="evenodd"/></svg>`;
const plusSvg = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="square" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`;
const editSvg = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`;
const logoutSvg = uiIcon('logout', 16);

export async function renderUserPage(root, userId) {
  return renderUserProfileView(root, userId, { embedded: false });
}

export async function renderUserProfileView(
  root,
  userId,
  {
    embedded = false,
    ownerMode = false,
    ownerSection = 'listings',
    ownerBodyHtml = '',
    ownerListings = null,
    onOwnerSectionChange = null,
    onOwnerAddListing = null,
    onOwnerEditProfile = null,
    onOwnerSignOut = null,
    onOwnerUpload = null,
    onOwnerStatusChange = null,
    cachedData = null,
    onLoaded = null,
    onMounted = null,
  } = {}
) {
  if (!root) return;
  let data = cachedData;
  if (!data) {
    root.innerHTML = `<div class="${embedded ? 'fb-loading-wrap' : 'container section'}">${spinnerHtml('Loading profile...')}</div>`;
    try {
      data = await getCachedApi(`/api/users/${userId}`, 25_000);
      if (onLoaded) onLoaded(data);
    } catch (err) {
      if (!root.isConnected) return;
      root.innerHTML = `
        <div class="${embedded ? 'fb-container fb-section' : 'container section'}">
          <div class="empty-state">
            <h3>Profile not found</h3>
            <p>${escapeHtml(err.message)}</p>
            ${embedded ? `<a href="/" data-link class="btn btn-yellow" style="margin-top:12px;">Back Home</a>` : `<a href="/" data-link class="btn btn-yellow" style="margin-top:12px;">Back Home</a>`}
          </div>
        </div>
      `;
      return;
    }
  }
  if (!root.isConnected) return;

  const u = data.user;
  const listings = ownerMode && Array.isArray(ownerListings) ? ownerListings : data.listings || [];
  const vehicles = listings.filter((l) => l.category === 'vehicle');
  const houses = listings.filter((l) => l.category === 'house');
  const acctType = ['vehicle', 'house', 'both'].includes(u.account_type) ? u.account_type : 'both';
  const showVehTab = acctType === 'vehicle' || (acctType === 'both' && vehicles.length > 0);
  const showPropTab = acctType === 'house' || (acctType === 'both' && houses.length > 0);
  const visibleListings =
    acctType === 'vehicle' ? vehicles : acctType === 'house' ? houses : listings;
  const displayName = u.shop_name || u.name;
  const wa = whatsappHref(u.whatsapp, u.phone, displayName);
  const gmapUrl =
    u.google_map_url ||
    (u.lat && u.lng ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${u.lat},${u.lng}`)}` : '');
  const coverUrl = DEFAULT_COVER_URL;

  const metaParts = [
    u.name !== displayName ? u.name : '',
    [u.area_name, u.district_name].filter(Boolean).join(', '),
    showVehTab ? `${vehicles.length} vehicle${vehicles.length === 1 ? '' : 's'}` : '',
    showPropTab ? `${houses.length} propert${houses.length === 1 ? '' : 'y'}` : '',
  ].filter(Boolean);

  let activeFilter = acctType === 'vehicle' ? 'vehicle' : acctType === 'house' ? 'house' : 'all';

  function bindShare(btn) {
    btn?.addEventListener('click', () => {
      const shareUrl = `${location.origin}/users/${u.id}`;
      const summary = [
        [u.area_name, u.district_name].filter(Boolean).join(', '),
        showVehTab ? `${vehicles.length} vehicle${vehicles.length === 1 ? '' : 's'}` : '',
        showPropTab ? `${houses.length} propert${houses.length === 1 ? '' : 'y'}` : '',
      ]
        .filter(Boolean)
        .join(' | ');
      const lines = [
        displayName,
        summary,
        u.phone ? `Call: ${u.phone}` : '',
        '',
        'View all listings:',
        shareUrl,
      ].filter((v, idx, arr) => v !== '' || (idx > 0 && arr[idx - 1] !== ''));
      nativeShare({
        title: displayName,
        text: lines.join('\n'),
        url: shareUrl,
        imageUrl: u.avatar_url,
        filename: `thihariyarent-shop-${u.id}`,
      });
    });
  }

  function draw() {
    const shown =
      activeFilter === 'all' ? visibleListings : visibleListings.filter((l) => l.category === activeFilter);
    const showingOwnerListings = !ownerMode || ownerSection === 'listings';

    const avatarMedia = u.avatar_url
      ? `<img class="fb-avatar" src="${escapeHtml(u.avatar_url)}" alt="${escapeHtml(displayName)}" />`
      : `<div class="fb-avatar">${escapeHtml(initials(displayName))}</div>`;

    const actionsHtml = ownerMode
      ? `
        <div class="fb-actions fb-owner-actions">
          <button type="button" id="fb-add-listing-btn" class="btn btn-yellow fb-btn-main">${plusSvg}<span>Add Listing</span></button>
          <button type="button" id="fb-edit-profile-btn" class="btn fb-btn-sec">${editSvg}<span>Edit Profile</span></button>
          <button type="button" id="share-profile-btn" class="btn fb-btn-icon" aria-label="Share profile" title="Share profile">${icon.shareCurve}</button>
          <button type="button" id="fb-signout-btn" class="btn fb-btn-icon fb-btn-signout" aria-label="Sign out" title="Sign out">${logoutSvg}</button>
        </div>
      `
      : `
        <div class="fb-actions fb-public-actions">
          ${
            u.phone || wa
              ? `<div class="up-contact-row">
                  ${u.phone ? `<a href="tel:${escapeHtml(cleanPhoneHref(u.phone))}" class="btn btn-yellow">${icon.phone} ${escapeHtml(u.phone)}</a>` : ''}
                  ${wa ? `<a href="${escapeHtml(wa)}" target="_blank" rel="noopener" class="btn btn-dark">${icon.whatsapp} WhatsApp</a>` : ''}
                </div>`
              : ''
          }
          ${gmapUrl ? `<a href="${escapeHtml(gmapUrl)}" target="_blank" rel="noopener" class="btn btn-outline btn-block">${icon.pin} Google Maps</a>` : ''}
        </div>
      `;

    const tabsHtml = ownerMode
      ? `
        <nav class="fb-tabs" aria-label="Profile sections">
          <button type="button" data-fb-sec="listings" class="${ownerSection === 'listings' ? 'active' : ''}">Listings</button>
          <button type="button" data-fb-sec="manage" class="${ownerSection === 'manage' ? 'active' : ''}">Manage</button>
          <button type="button" data-fb-sec="about" class="${ownerSection === 'about' ? 'active' : ''}">About</button>
        </nav>
      `
      : `
        <div class="fb-tabs" role="tablist">
          ${acctType === 'both' ? `<button type="button" data-utab="all" class="${activeFilter === 'all' ? 'active' : ''}">All <span>${visibleListings.length}</span></button>` : ''}
          ${showVehTab ? `<button type="button" data-utab="vehicle" class="${activeFilter === 'vehicle' ? 'active' : ''}">Vehicles <span>${vehicles.length}</span></button>` : ''}
          ${showPropTab ? `<button type="button" data-utab="house" class="${activeFilter === 'house' ? 'active' : ''}">Properties <span>${houses.length}</span></button>` : ''}
        </div>
      `;

    const filterPillsHtml =
      ownerMode && ownerSection === 'listings' && acctType === 'both' && showVehTab && showPropTab
        ? `
          <div class="fb-filter-pills">
            <button type="button" data-utab="all" class="${activeFilter === 'all' ? 'active' : ''}">All (${visibleListings.length})</button>
            <button type="button" data-utab="vehicle" class="${activeFilter === 'vehicle' ? 'active' : ''}">Vehicles (${vehicles.length})</button>
            <button type="button" data-utab="house" class="${activeFilter === 'house' ? 'active' : ''}">Properties (${houses.length})</button>
          </div>
        `
        : '';

    const renderOwnerStatusBar = (l) => {
      const cur = l.status || 'active';
      const toneCls =
        cur === 'active'
          ? 'is-active'
          : cur === 'rented'
          ? 'is-rented'
          : cur === 'pending'
          ? 'is-pending'
          : 'is-hidden';
      if (cur === 'pending' && state.user?.role !== 'admin') {
        return `<div class="fb-owner-card-status"><span class="fb-owner-status-lbl">Status</span><span class="badge badge-yellow">Pending</span></div>`;
      }
      return `
        <div class="fb-owner-card-status">
          <span class="fb-owner-status-lbl">Status</span>
          <select class="select dash-status-select ${toneCls}" data-owner-card-status="${l.id}" aria-label="Change status for ${escapeHtml(l.title)}">
            <option value="active" ${cur === 'active' ? 'selected' : ''}>Available</option>
            <option value="rented" ${cur === 'rented' ? 'selected' : ''}>Rented</option>
            <option value="hidden" ${cur === 'hidden' ? 'selected' : ''}>Hidden</option>
          </select>
        </div>
      `;
    };

    const listingsBody = `
      ${filterPillsHtml}
      <div class="listings-grid">
        ${
          shown.length
            ? shown
                .map((l) =>
                  ownerMode
                    ? `<div class="fb-owner-card" data-owner-card-id="${l.id}">${renderListingCard(l)}${renderOwnerStatusBar(l)}</div>`
                    : renderListingCard(l)
                )
                .join('')
            : `<div class="fb-empty-state" style="grid-column:1/-1">
                <div class="fb-empty-icon" aria-hidden="true">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="square"><rect x="3" y="4" width="18" height="16"/><path d="M3 15l5-5 4 4 3-3 6 6"/><circle cx="15.5" cy="8.5" r="1.2" fill="currentColor" stroke="none"/></svg>
                </div>
                <h3>No listings yet</h3>
                <p>${
                  ownerMode
                    ? `Your uploaded listings will appear here. <button type="button" class="fb-empty-inline" id="fb-empty-add-btn">Post your first one</button>`
                    : `No ${activeFilter === 'house' ? 'properties' : activeFilter === 'vehicle' ? 'vehicles' : 'listings'} uploaded yet.`
                }</p>
              </div>`
        }
      </div>
    `;

    root.innerHTML = `
      <div class="fb-profile-shell${ownerMode ? ' is-owner' : ''}">
        <div class="fb-header-surface">
          <div class="fb-cover-wrap">
            <img class="fb-cover-img" src="${escapeHtml(coverUrl)}" alt="${escapeHtml(displayName)} cover" />
            <div class="fb-cover-scrim" aria-hidden="true"></div>
            ${
              ownerMode
                ? `
                  <a href="/" data-link class="fb-cover-back" aria-label="Back to Home" title="Home">
                    ${backArrowSvg}
                  </a>
                `
                : ''
            }
          </div>

          <div class="fb-container">
            <div class="fb-identity-row">
              <div class="fb-avatar-wrap">
                ${avatarMedia}
                <div class="fb-avatar-loader" id="fb-avatar-loader" hidden><span class="spinner spinner-sm" aria-hidden="true"></span></div>
                ${
                  ownerMode
                    ? `
                      <label class="fb-avatar-edit-btn" for="fb-avatar-file" aria-label="Change profile photo" title="Change profile photo">
                        ${cameraSvg}
                      </label>
                      <input id="fb-avatar-file" type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden />
                    `
                    : `
                      <button type="button" id="share-profile-btn" class="up-share-btn" aria-label="Share profile" title="Share profile">
                        ${icon.shareCurve}
                      </button>
                    `
                }
              </div>

              <div class="fb-info">
                <div class="fb-title-row">
                  <h1>${escapeHtml(displayName)}${u.is_verified ? icon.verifiedTick : ''}</h1>
                </div>
                ${
                  u.is_featured_shop || acctType === 'vehicle' || acctType === 'house'
                    ? `<div class="fb-tags-row">
                        ${u.is_featured_shop ? `<span class="badge badge-yellow">Featured</span>` : ''}
                        ${acctType === 'vehicle' ? `<span class="badge badge-light">Vehicles</span>` : acctType === 'house' ? `<span class="badge badge-light">Properties</span>` : ''}
                      </div>`
                    : ''
                }
                ${metaParts.length ? `<div class="fb-meta">${metaParts.map(escapeHtml).join(' &bull; ')}</div>` : ''}
                ${u.bio ? `<p class="fb-bio">${escapeHtml(u.bio)}</p>` : ''}
              </div>

              ${actionsHtml}
            </div>

            <div class="fb-tabs-wrap">
              ${tabsHtml}
            </div>
          </div>
        </div>

        <div class="fb-body">
          <div class="fb-container">
            ${showingOwnerListings ? listingsBody : ownerBodyHtml}
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll('[data-utab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeFilter = btn.dataset.utab;
        draw();
      });
    });

    root.querySelectorAll('[data-fb-sec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sec = btn.dataset.fbSec;
        if (onOwnerSectionChange) onOwnerSectionChange(sec);
      });
    });

    document.getElementById('fb-add-listing-btn')?.addEventListener('click', () => onOwnerAddListing?.());
    document.getElementById('fb-empty-add-btn')?.addEventListener('click', () => onOwnerAddListing?.());
    document.getElementById('fb-edit-profile-btn')?.addEventListener('click', () => onOwnerEditProfile?.());
    document.getElementById('fb-signout-btn')?.addEventListener('click', () => onOwnerSignOut?.());
    bindShare(document.getElementById('share-profile-btn'));

    if (ownerMode && onOwnerUpload) {
      const avatarInput = document.getElementById('fb-avatar-file');
      avatarInput?.addEventListener('change', async () => {
        const f = avatarInput.files?.[0];
        if (!f) return;
        if (state.user?.role !== 'admin' && f.size > USER_MAX_PHOTO_BYTES) {
          toast(`Profile photo must be ${USER_MAX_PHOTO_MB} MB or smaller.`, 'error');
          avatarInput.value = '';
          return;
        }
        const loader = document.getElementById('fb-avatar-loader');
        if (loader) loader.hidden = false;
        try {
          await onOwnerUpload('avatar', f);
        } finally {
          if (loader) loader.hidden = true;
        }
      });
    }

    root.querySelectorAll('[data-owner-card-status]').forEach((sel) => {
      let prev = sel.value;
      const applyTone = (val) => {
        sel.classList.remove('is-active', 'is-rented', 'is-pending', 'is-hidden');
        sel.classList.add(
          val === 'active' ? 'is-active' : val === 'rented' ? 'is-rented' : val === 'pending' ? 'is-pending' : 'is-hidden'
        );
      };
      sel.addEventListener('change', async () => {
        const id = Number(sel.dataset.ownerCardStatus);
        const next = sel.value;
        applyTone(next);
        sel.disabled = true;
        try {
          if (onOwnerStatusChange) await onOwnerStatusChange(id, next);
          const item = listings.find((x) => x.id === id);
          if (item) item.status = next;
          prev = next;
          const media = sel.closest('.fb-owner-card')?.querySelector('.card-media');
          if (media) {
            media.querySelector('.tag')?.remove();
            if (next === 'rented') {
              media.insertAdjacentHTML('beforeend', `<span class="tag tag-red">Rented</span>`);
            } else if (next === 'hidden') {
              media.insertAdjacentHTML('beforeend', `<span class="tag tag-dark">Hidden</span>`);
            } else if (item?.is_featured) {
              media.insertAdjacentHTML('beforeend', `<span class="tag tag-yellow">Featured</span>`);
            }
          }
        } catch (err) {
          sel.value = prev;
          applyTone(prev);
          toast(err.message || 'Could not update status.', 'error');
        } finally {
          sel.disabled = false;
        }
      });
    });

    if (onMounted) onMounted(root);
  }

  draw();
}
