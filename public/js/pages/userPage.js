import { apiRequest, escapeHtml, initials, cleanPhoneHref, whatsappHref, nativeShare, spinnerHtml, icon } from '../api.js';
import { renderListingCard } from '../components/cards.js';

export async function renderUserPage(root, userId) {
  return renderUserProfileView(root, userId, { embedded: false });
}

export async function renderUserProfileView(
  root,
  userId,
  { embedded = false, cachedData = null, onLoaded = null, afterAvatarHtml = '', onMounted = null } = {}
) {
  if (!root) return;
  let data = cachedData;
  if (!data) {
    root.innerHTML = `<div class="${embedded ? 'dash-public-loader' : 'container section'}">${spinnerHtml('Loading profile...')}</div>`;
    try {
      data = await apiRequest(`/api/users/${userId}`);
      if (onLoaded) onLoaded(data);
    } catch (err) {
      if (!root.isConnected) return;
      root.innerHTML = `
        <div class="${embedded ? 'dash-public-embed' : 'container section'}">
          <div class="empty-state">
            <h3>Profile not found</h3>
            <p>${escapeHtml(err.message)}</p>
            ${embedded ? '' : `<a href="/" data-link class="btn btn-yellow" style="margin-top:12px;">Back Home</a>`}
          </div>
        </div>
      `;
      return;
    }
  }
  if (!root.isConnected) return;

  const u = data.user;
  const listings = data.listings || [];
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

  const metaParts = [
    u.name !== displayName ? u.name : '',
    [u.area_name, u.district_name].filter(Boolean).join(', '),
    showVehTab ? `${vehicles.length} vehicle${vehicles.length === 1 ? '' : 's'}` : '',
    showPropTab ? `${houses.length} propert${houses.length === 1 ? 'y' : 'ies'}` : '',
  ].filter(Boolean);

  let activeTab = acctType === 'vehicle' ? 'vehicle' : acctType === 'house' ? 'house' : 'all';

  function draw() {
    const shown =
      activeTab === 'all' ? visibleListings : visibleListings.filter((l) => l.category === activeTab);
    const avatarBlock = `
            <div class="up-avatar-wrap">
              ${
                u.avatar_url
                  ? `<img class="shop-profile-avatar" src="${escapeHtml(u.avatar_url)}" alt="${escapeHtml(displayName)}" />`
                  : `<div class="shop-profile-avatar">${escapeHtml(initials(displayName))}</div>`
              }
              <button type="button" id="share-profile-btn" class="up-share-btn" aria-label="Share profile" title="Share profile">
                ${icon.shareCurve}
              </button>
            </div>`;
    const inner = `
          <div class="shop-profile-header${afterAvatarHtml ? ' has-owner-tabs' : ''}">
            ${
              afterAvatarHtml
                ? `<div class="up-logo-tabs-row">${avatarBlock}${afterAvatarHtml}</div>`
                : avatarBlock
            }
            <div class="shop-profile-info">
              <div class="up-title-row">
                <h1>${escapeHtml(displayName)}${u.is_verified ? icon.verifiedTick : ''}</h1>
                ${u.is_featured_shop ? `<span class="badge badge-yellow">Featured</span>` : u.is_shop ? `<span class="badge badge-dark">Rental</span>` : ''}
                ${acctType === 'vehicle' ? `<span class="badge badge-light">Vehicles</span>` : acctType === 'house' ? `<span class="badge badge-light">Properties</span>` : ''}
              </div>
              <div class="up-meta">${metaParts.map(escapeHtml).join(' | ')}</div>
              ${u.bio ? `<p class="up-bio">${escapeHtml(u.bio)}</p>` : ''}
            </div>
            <div class="shop-profile-actions">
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
          </div>

          <div class="up-tabs-row">
            <div class="up-tabs">
              ${
                acctType === 'both'
                  ? `<button type="button" data-utab="all" class="${activeTab === 'all' ? 'active' : ''}">All (${visibleListings.length})</button>`
                  : ''
              }
              ${
                showVehTab
                  ? `<button type="button" data-utab="vehicle" class="${activeTab === 'vehicle' ? 'active' : ''}">Vehicles (${vehicles.length})</button>`
                  : ''
              }
              ${
                showPropTab
                  ? `<button type="button" data-utab="house" class="${activeTab === 'house' ? 'active' : ''}">Properties (${houses.length})</button>`
                  : ''
              }
            </div>
          </div>

          <div class="listings-grid">
            ${
              shown.length
                ? shown.map(renderListingCard).join('')
                : `<div class="empty-state" style="grid-column:1/-1"><h3>No listings here</h3><p>No ${activeTab === 'house' ? 'properties' : activeTab === 'vehicle' ? 'vehicles' : 'listings'} uploaded yet.</p></div>`
            }
          </div>
    `;
    root.innerHTML = embedded
      ? `<div class="dash-public-embed">${inner}</div>`
      : `
      <section class="up-page">
        <div class="container">
          <nav class="breadcrumb">
            <a href="/" data-link>Home</a>
            <span>/</span>
            <span>${escapeHtml(displayName)}</span>
          </nav>
          ${inner}
        </div>
      </section>
    `;

    root.querySelectorAll('[data-utab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.utab;
        draw();
      });
    });

    document.getElementById('share-profile-btn')?.addEventListener('click', () => {
      const shareUrl = `${location.origin}/users/${u.id}`;
      const summary = [
        [u.area_name, u.district_name].filter(Boolean).join(', '),
        showVehTab ? `${vehicles.length} vehicle${vehicles.length === 1 ? '' : 's'}` : '',
        showPropTab ? `${houses.length} propert${houses.length === 1 ? 'y' : 'ies'}` : '',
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
    if (onMounted) onMounted(root);
  }

  draw();
}
