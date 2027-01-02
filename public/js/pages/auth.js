import { apiRequest, escapeHtml, extractCoordsFromMapUrl, openModal, setButtonBusy, showAlert, toast, USER_MAX_PHOTO_MB, USER_MAX_PHOTO_BYTES } from '../api.js';
import { state, navigate, refreshBootstrap } from '../state.js';
import { renderHeader } from '../components/header.js';

function getSiteWhatsAppInfo(nicValue = '', emailValue = '') {
  const display = String(state.settings?.contact_phone || '+94 77 412 8900').trim() || '+94 77 412 8900';
  let digits = display.replace(/[^0-9]/g, '');
  if (digits.startsWith('0') && digits.length === 10) digits = '94' + digits.slice(1);
  const parts = ['Hi Thihariya Rent, I would like to verify my account.'];
  if (nicValue) parts.push(`NIC Number: ${nicValue}`);
  if (emailValue) parts.push(`Email: ${emailValue}`);
  parts.push('I am attaching the front and back photos of my NIC.');
  const href = digits ? `https://wa.me/${digits}?text=${encodeURIComponent(parts.join('\n'))}` : '';
  return { display, href };
}
import {
  googleSignInToken,
  emailSignInToken,
  emailSignUpToken,
  firebaseSignOut,
  friendlyFirebaseError,
  isFirebaseConfigured,
} from '../firebaseClient.js';

const GOOGLE_G_ICON = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" style="flex-shrink:0"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3.01h3.88c2.27-2.09 3.54-5.17 3.54-8.88Z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.01c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.11A12 12 0 0 0 12 24Z"/><path fill="#FBBC05" d="M5.28 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28V6.61H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l3.99-3.11Z"/><path fill="#EA4335" d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.43-3.43C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l3.99 3.11c.95-2.85 3.6-4.97 6.72-4.97Z"/></svg>`;

const FIREBASE_LEGACY_FALLBACK_CODES = new Set([
  'auth/user-not-found',
  'auth/invalid-credential',
  'auth/wrong-password',
  'auth/operation-not-allowed',
  'auth/configuration-not-found',
  'auth/not-configured',
]);

const PENDING_REG_KEY = 'tr_pending_signup';

function savePendingSignup(email) {
  try {
    const clean = String(email || '').trim().toLowerCase();
    if (clean) localStorage.setItem(PENDING_REG_KEY, clean);
  } catch {}
}

function getPendingSignup() {
  try {
    return String(localStorage.getItem(PENDING_REG_KEY) || '').trim().toLowerCase();
  } catch {
    return '';
  }
}

function clearPendingSignup() {
  try {
    localStorage.removeItem(PENDING_REG_KEY);
  } catch {}
}

async function fetchApprovalStatus(email) {
  try {
    const res = await apiRequest(`/api/auth/approval-status?email=${encodeURIComponent(email)}`);
    return res.status || 'none';
  } catch {
    return 'pending';
  }
}

function renderApprovalStateCard(root, status, email, nicNumber = '') {
  const isDenied = status === 'denied';
  const waInfo = getSiteWhatsAppInfo(nicNumber, email);
  root.innerHTML = `
    <div class="container">
      <div class="auth-wrap" id="reg-approval-card" style="max-width:520px;text-align:center;">
        <span class="badge ${isDenied ? 'badge-rented' : 'badge-yellow'}" style="margin-bottom:14px;">
          ${isDenied ? 'Rejected' : 'Pending Approval'}
        </span>
        <h1>${isDenied ? 'Registration Rejected' : 'Waiting for Admin Approval'}</h1>
        <p class="auth-sub" style="margin-top:10px;">
          ${
            isDenied
              ? `Your account registration${email ? ` (${escapeHtml(email)})` : ''} was rejected by the administrator.`
              : `Your account${email ? ` (${escapeHtml(email)})` : ''} has been submitted and is waiting for admin approval.`
          }
        </p>
        ${
          !isDenied
            ? `<div class="help-guide-tip" style="text-align:left;margin:0 0 18px;font-size:13.5px;line-height:1.5;">
                <strong>NIC Verification Required:</strong> Please send your NIC number${nicNumber ? ` (<code>${escapeHtml(nicNumber)}</code>)` : ''} together with clear <strong>front and back photos of your NIC</strong> to our WhatsApp number
                ${waInfo.href ? `<a href="${escapeHtml(waInfo.href)}" target="_blank" rel="noopener" style="font-weight:700;text-decoration:underline;color:var(--ink);">${escapeHtml(waInfo.display)}</a>` : `<strong>${escapeHtml(waInfo.display)}</strong>`}.
                Admin will approve your account only after verifying your NIC.
              </div>`
            : ''
        }
        <p style="font-size:13.5px;color:var(--muted);margin:0 0 22px;">
          ${
            isDenied
              ? 'You can go back to sign in with another account or contact us for help.'
              : 'Once approved by the administrator, you can sign in and start uploading your listings.'
          }
        </p>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          ${
            isDenied
              ? `<button type="button" id="approval-back-login" class="btn btn-yellow">Back to Sign In</button>
                 <a href="/contact" data-link class="btn btn-outline">Contact Support</a>`
              : `${waInfo.href ? `<a href="${escapeHtml(waInfo.href)}" target="_blank" rel="noopener" class="btn btn-dark">Send NIC on WhatsApp</a>` : ''}
                 <button type="button" id="approval-check-btn" class="btn btn-yellow">Check Status</button>
                 <button type="button" id="approval-back-home" class="btn btn-outline">Back Home</button>`
          }
        </div>
        <div style="margin-top:16px;">
          <button type="button" id="approval-switch-acct" class="fb-text-link" style="margin-top:0;">Use another account</button>
        </div>
      </div>
    </div>
  `;

  document.getElementById('approval-back-login')?.addEventListener('click', () => {
    clearPendingSignup();
    navigate('/login');
  });
  document.getElementById('approval-back-home')?.addEventListener('click', () => {
    navigate('/');
  });
  document.getElementById('approval-switch-acct')?.addEventListener('click', () => {
    clearPendingSignup();
    state.pendingFirebaseReg = null;
    renderRegister(root);
  });

  const handleStatusResult = (nextStatus, manual = false) => {
    if (!document.getElementById('reg-approval-card')) return;
    if (nextStatus === 'denied') {
      renderApprovalStateCard(root, 'denied', email);
      if (manual) toast('Your registration was rejected.', 'error');
    } else if (nextStatus === 'approved') {
      clearPendingSignup();
      toast('Account approved! You can sign in now.');
      navigate('/login');
    } else if (nextStatus === 'none') {
      clearPendingSignup();
      renderRegister(root);
    } else if (manual) {
      toast('Still waiting for admin approval.');
    }
  };

  const checkBtn = document.getElementById('approval-check-btn');
  checkBtn?.addEventListener('click', async () => {
    if (checkBtn.disabled) return;
    const done = setButtonBusy(checkBtn, 'Checking...');
    try {
      const next = await fetchApprovalStatus(email);
      handleStatusResult(next, true);
    } finally {
      if (checkBtn.isConnected) done();
    }
  });

  if (!isDenied && email) {
    const onVis = async () => {
      if (document.visibilityState !== 'visible') return;
      if (!document.getElementById('reg-approval-card')) {
        document.removeEventListener('visibilitychange', onVis);
        return;
      }
      const next = await fetchApprovalStatus(email);
      handleStatusResult(next, false);
    };
    document.addEventListener('visibilitychange', onVis);
  }
}

async function completeFirebaseLogin(idToken, errEl, btn, defaultLabel) {
  const res = await apiRequest('/api/auth/firebase', {
    method: 'POST',
    body: { idToken, mode: 'login' },
  });
  if (res.needsRegistration) {
    state.pendingFirebaseReg = {
      idToken,
      email: res.email || '',
      name: res.name || '',
      picture: res.picture || '',
    };
    toast('Complete your rental details to finish signing up.');
    navigate('/register');
    return;
  }
  state.pendingFirebaseReg = null;
  clearPendingSignup();
  await refreshBootstrap();
  renderHeader();
  toast(`Welcome back, ${res.user.name}!`);
  navigate(res.user.role === 'admin' ? '/admin' : '/dashboard');
}

function renderGoogleButton(id, label = 'Continue with Google', dividerText = 'OR') {
  return `
    <button type="button" class="btn btn-google btn-lg btn-block" id="${id}">
      ${GOOGLE_G_ICON}
      <span>${escapeHtml(label)}</span>
    </button>
    <div class="auth-divider"><span>${escapeHtml(dividerText)}</span></div>
  `;
}

const FIREBASE_SIGNUP_FALLBACK_CODES = new Set([
  'auth/operation-not-allowed',
  'auth/configuration-not-found',
  'auth/not-configured',
]);

export function renderLogin(root) {
  if (state.user) {
    navigate(state.user.role === 'admin' ? '/admin' : '/dashboard');
    return;
  }

  root.innerHTML = `
    <div class="container auth-screen-login">
      <div class="auth-wrap">
        <h1>Sign In</h1>
        <p class="auth-sub">Access your account to manage vehicles, properties, and your profile.</p>
        <div id="login-error"></div>
        ${renderGoogleButton('google-login-btn', 'Continue with Google', 'OR SIGN IN WITH EMAIL')}
        <form id="login-form">
          <div class="field">
            <label for="l-email">Email Address</label>
            <input id="l-email" name="email" type="email" class="input" required placeholder="you@example.com" />
          </div>
          <div class="field">
            <label for="l-pass">Password</label>
            <input id="l-pass" name="password" type="password" class="input" required placeholder="Enter password" />
          </div>
          <button type="submit" class="btn btn-yellow btn-lg btn-block" id="login-submit">Sign In</button>
        </form>
        <p style="margin:18px 0 0;font-size:13.5px;text-align:center;color:var(--muted);">
          New to Thihariya Rent? <a href="/register" data-link style="font-weight:800;text-decoration:underline;color:#e52424;">Create an account</a>
        </p>
      </div>
    </div>
  `;

  const errEl = document.getElementById('login-error');
  const googleBtn = document.getElementById('google-login-btn');
  googleBtn.addEventListener('click', async () => {
    if (googleBtn.disabled) return;
    showAlert(errEl, '');
    const doneGoogle = setButtonBusy(googleBtn, 'Connecting to Google...');
    try {
      const { idToken } = await googleSignInToken();
      await completeFirebaseLogin(idToken, errEl, googleBtn, googleBtn.dataset.origHtml || 'Continue with Google');
    } catch (err) {
      const msg = err?.status ? err.message : friendlyFirebaseError(err);
      if (err?.status === 403) {
        await firebaseSignOut().catch(() => {});
      }
      showAlert(errEl, msg);
      doneGoogle();
    }
  });

  const form = document.getElementById('login-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('login-submit');
    if (btn?.disabled) return;
    errEl.innerHTML = '';
    const doneLogin = setButtonBusy(btn, 'Signing in...');
    try {
      const fd = new FormData(form);
      const email = String(fd.get('email') || '').trim();
      const password = String(fd.get('password') || '');

      let firebaseToken = null;
      let fbErr = null;
      if (isFirebaseConfigured()) {
        try {
          const out = await emailSignInToken(email, password);
          firebaseToken = out.idToken;
        } catch (fe) {
          fbErr = fe;
        }
      }

      if (firebaseToken) {
        // Do NOT mask server 403 (pending/denied/suspended) or needsRegistration
        try {
          await completeFirebaseLogin(firebaseToken, errEl, btn, 'Sign In');
        } catch (apiErr) {
          if (apiErr?.status === 403) {
            await firebaseSignOut().catch(() => {});
          }
          throw apiErr;
        }
        return;
      }

      if (fbErr && !FIREBASE_LEGACY_FALLBACK_CODES.has(fbErr.code)) {
        throw new Error(friendlyFirebaseError(fbErr));
      }

      // Fallback to server password auth for seeded legacy accounts (admin/demo)
      const res = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      state.pendingFirebaseReg = null;
      await refreshBootstrap();
      renderHeader();
      toast(`Welcome back, ${res.user.name}!`);
      navigate(res.user.role === 'admin' ? '/admin' : '/dashboard');
    } catch (err) {
      showAlert(errEl, err.message);
      doneLogin();
    }
  });
}

export function renderRegister(root) {
  if (state.user) {
    clearPendingSignup();
    navigate(state.user.role === 'admin' ? '/admin' : '/dashboard');
    return;
  }

  const savedPendingEmail = !state.pendingFirebaseReg ? getPendingSignup() : '';
  if (savedPendingEmail) {
    renderApprovalStateCard(root, 'pending', savedPendingEmail);
    fetchApprovalStatus(savedPendingEmail).then((status) => {
      if (!document.getElementById('reg-approval-card')) return;
      if (status === 'denied') {
        renderApprovalStateCard(root, 'denied', savedPendingEmail);
      } else if (status === 'approved') {
        clearPendingSignup();
        toast('Account approved! You can sign in now.');
        navigate('/login');
      } else if (status === 'none') {
        clearPendingSignup();
        renderRegister(root);
      }
    });
    return;
  }

  const pending = state.pendingFirebaseReg;
  const areas = state.locations.areas || [];
  const maxV = state.limits.globalMaxVehicles || 3;
  const maxH = state.limits.globalMaxHouses || 1;
  const maxI = state.limits.globalMaxImages || 4;

  const avatarPreviewHtml = pending?.picture
    ? `<img id="reg-avatar-preview" class="avatar-preview-img" src="${escapeHtml(pending.picture)}" alt="Google profile" />`
    : `<div id="reg-avatar-preview" class="avatar-preview-img">Photo</div>`;

  root.innerHTML = `
    <div class="container">
      <div class="auth-wrap" style="max-width:580px;">
        <h1>Create Account</h1>
        <p class="auth-sub" id="reg-sub-copy">Choose whether you are renting vehicles or properties (up to ${maxI} photo${maxI === 1 ? '' : 's'} per listing).</p>
        <div id="reg-error"></div>

        ${
          pending
            ? `
          <div class="google-linked-note">
            <div class="google-linked-meta">
              ${GOOGLE_G_ICON}
              <div>
                <strong>Connected with Google</strong>
                <span>${escapeHtml(pending.email)} | Complete the required fields below.</span>
              </div>
            </div>
            <button type="button" class="btn btn-sm btn-outline" id="google-unlink-btn">Use another account</button>
          </div>
        `
            : renderGoogleButton('google-reg-btn', 'Continue with Google', 'OR SIGN UP WITH EMAIL')
        }

        <form id="register-form" novalidate>
          <div class="field">
            <label>What are you renting? <span class="req-star">*</span></label>
            <div class="inline-mode-switch" style="width:100%;">
              <button type="button" style="flex:1;" data-reg-type="vehicle" class="active">Vehicles</button>
              <button type="button" style="flex:1;" data-reg-type="house">Properties</button>
            </div>
            <input type="hidden" name="account_type" id="r-account-type" value="vehicle" />
            <div class="field-hint" id="reg-type-hint">You can list up to ${maxV} vehicle${maxV === 1 ? '' : 's'} for rent. Each account supports one category only.</div>
          </div>

          <div class="field">
            <label>Profile Image</label>
            <div class="avatar-upload-preview">
              ${avatarPreviewHtml}
              <div>
                <input id="r-avatar" name="avatar" type="file" accept="image/*" class="input" style="padding:6px;" />
                <div class="field-hint">JPG, PNG, or WebP (max ${USER_MAX_PHOTO_MB} MB). Shown on your public rental profile page.</div>
              </div>
            </div>
          </div>

          <div class="form-grid-2">
            <div class="field">
              <label for="r-name">Full Name <span class="req-star">*</span></label>
              <input id="r-name" name="name" type="text" class="input" required value="${escapeHtml(pending?.name || '')}" placeholder="e.g. Mohamed Ashraff" />
              <span class="field-error" data-err="name"></span>
            </div>
            <div class="field">
              <label for="r-email">Email Address <span class="req-star">*</span></label>
              <input id="r-email" name="email" type="email" class="input ${pending ? 'is-locked-field' : ''}" required value="${escapeHtml(pending?.email || '')}" ${pending ? 'readonly' : ''} placeholder="you@example.com" />
              <span class="field-error" data-err="email"></span>
            </div>
          </div>

          ${
            pending
              ? `
            <div class="field">
              <label for="r-phone">Phone Number <span class="req-star">*</span></label>
              <input id="r-phone" name="phone" type="text" class="input" required placeholder="077 123 4567" />
              <span class="field-error" data-err="phone"></span>
            </div>
          `
              : `
            <div class="form-grid-2">
              <div class="field">
                <label for="r-phone">Phone Number <span class="req-star">*</span></label>
                <input id="r-phone" name="phone" type="text" class="input" required placeholder="077 123 4567" />
                <span class="field-error" data-err="phone"></span>
              </div>
              <div class="field">
                <label for="r-pass">Password <span class="req-star">*</span></label>
                <input id="r-pass" name="password" type="password" class="input" required minlength="6" placeholder="Min. 6 characters" />
                <span class="field-error" data-err="password"></span>
              </div>
            </div>
          `
          }

          <div class="form-grid-2">
            <div class="field">
              <label for="r-area">Area <span class="req-star">*</span></label>
              <select id="r-area" name="area_id" class="select" required>
                <option value="">Select Area</option>
                ${areas
                  .map((a) => `<option value="${a.id}">${escapeHtml(a.name)}</option>`)
                  .join('')}
              </select>
              <span class="field-error" data-err="area_id"></span>
            </div>
            <div class="field">
              <label for="r-shop" id="r-shop-label">Rental / Business Name <span class="req-star">*</span></label>
              <input id="r-shop" name="shop_name" type="text" class="input" required placeholder="e.g. Thihariya Car Rent" />
              <span class="field-error" data-err="shop_name"></span>
            </div>
          </div>

          <div class="field">
            <div class="latlng-head">
              <label for="r-nic" class="latlng-title" style="margin:0;">NIC Number <span class="req-star">*</span></label>
              <button type="button" class="help-link-btn" id="nic-help-btn">How to verify?</button>
            </div>
            <input id="r-nic" name="nic_number" type="text" class="input" required maxlength="12" placeholder="e.g. 991234567V or 200012345678" style="text-transform:uppercase;" />
            <span class="field-error" data-err="nic_number"></span>
            ${(() => {
              const wa = getSiteWhatsAppInfo();
              return `<div class="field-hint">Send your NIC number together with clear <strong>front &amp; back photos</strong> of your NIC on WhatsApp to ${
                wa.href
                  ? `<a href="${escapeHtml(wa.href)}" target="_blank" rel="noopener" style="font-weight:700;text-decoration:underline;color:var(--ink);">${escapeHtml(wa.display)}</a>`
                  : `<strong>${escapeHtml(wa.display)}</strong>`
              } for verification. Admin will approve your account only after verifying your NIC.</div>`;
            })()}
          </div>

          <div class="field">
            <label class="checkbox-row">
              <input type="checkbox" name="is_shop" value="1" />
              List my account as a local Rental Business
            </label>
          </div>

          <div class="field">
            <label for="r-gmap">Google Map Link <span class="req-star">*</span></label>
            <input id="r-gmap" name="google_map_url" type="url" class="input" required placeholder="https://www.google.com/maps/@7.1265,80.0706,15z" />
            <span class="field-error" data-err="google_map_url"></span>
            <div class="field-hint" id="reg-gmap-hint">All vehicle listings you add will automatically use this shop location and cannot be changed per vehicle.</div>
          </div>

          <div class="field" style="margin-bottom:6px;">
            <div class="latlng-head">
              <span class="latlng-title">Map Coordinates (Latitude &amp; Longitude) <span class="req-star">*</span></span>
              <button type="button" class="help-link-btn" id="latlng-help-btn">What's this? How to get it</button>
            </div>
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label for="r-lat">Latitude <span class="req-star">*</span></label>
              <input id="r-lat" name="lat" type="number" step="0.000001" class="input" required placeholder="e.g. 7.126500" />
              <span class="field-error" data-err="lat"></span>
            </div>
            <div class="field">
              <label for="r-lng">Longitude <span class="req-star">*</span></label>
              <input id="r-lng" name="lng" type="number" step="0.000001" class="input" required placeholder="e.g. 80.070600" />
              <span class="field-error" data-err="lng"></span>
            </div>
          </div>

          <div class="field">
            <label for="r-bio">Short Bio (Optional)</label>
            <textarea id="r-bio" name="bio" class="textarea" style="min-height:74px;" placeholder="Tell renters what you offer, opening hours, or pickup point."></textarea>
          </div>

          <button type="submit" class="btn btn-yellow btn-lg btn-block" id="reg-submit">${pending ? 'Complete Sign Up' : 'Sign Up with Email'}</button>
        </form>
        <p style="margin:18px 0 0;font-size:13.5px;text-align:center;color:var(--muted);">
          Already have an account? <a href="/login" data-link style="font-weight:700;text-decoration:underline;color:var(--ink);">Sign In</a>
        </p>
      </div>
    </div>
  `;

  const errEl = document.getElementById('reg-error');

  document.getElementById('google-unlink-btn')?.addEventListener('click', async () => {
    state.pendingFirebaseReg = null;
    await firebaseSignOut().catch(() => {});
    renderRegister(root);
  });

  const googleRegBtn = document.getElementById('google-reg-btn');
  googleRegBtn?.addEventListener('click', async () => {
    if (googleRegBtn.disabled) return;
    showAlert(errEl, '');
    const doneGoogle = setButtonBusy(googleRegBtn, 'Connecting to Google...');
    try {
      const { idToken } = await googleSignInToken();
      const res = await apiRequest('/api/auth/firebase', {
        method: 'POST',
        body: { idToken, mode: 'login' },
      });
      if (res.needsRegistration) {
        state.pendingFirebaseReg = {
          idToken,
          email: res.email || '',
          name: res.name || '',
          picture: res.picture || '',
        };
        renderRegister(root);
        return;
      }
      state.pendingFirebaseReg = null;
      await refreshBootstrap();
      renderHeader();
      toast(`Welcome back, ${res.user.name}!`);
      navigate(res.user.role === 'admin' ? '/admin' : '/dashboard');
    } catch (err) {
      const msg = err?.status ? err.message : friendlyFirebaseError(err);
      if (err?.status === 403) {
        await firebaseSignOut().catch(() => {});
      }
      showAlert(errEl, msg);
      doneGoogle();
    }
  });

  const acctTypeInput = document.getElementById('r-account-type');
  const typeHintEl = document.getElementById('reg-type-hint');
  const gmapHintEl = document.getElementById('reg-gmap-hint');
  const shopLabelEl = document.getElementById('r-shop-label');
  root.querySelectorAll('[data-reg-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const t = btn.dataset.regType;
      acctTypeInput.value = t;
      root.querySelectorAll('[data-reg-type]').forEach((b) => b.classList.toggle('active', b === btn));
      if (t === 'house') {
        typeHintEl.textContent = `You can list up to ${maxH} propert${maxH === 1 ? 'y' : 'ies'} for rent (house, annex, room, or commercial). Each account supports one category only.`;
        gmapHintEl.textContent = 'Default Google Maps location for your property (you can adjust coordinates on the listing).';
        if (shopLabelEl) shopLabelEl.innerHTML = 'Property / Owner Name <span class="req-star">*</span>';
      } else {
        typeHintEl.textContent = `You can list up to ${maxV} vehicle${maxV === 1 ? '' : 's'} for rent. Each account supports one category only.`;
        gmapHintEl.textContent = 'All vehicle listings you add will automatically use this shop location and cannot be changed per vehicle.';
        if (shopLabelEl) shopLabelEl.innerHTML = 'Rental / Business Name <span class="req-star">*</span>';
      }
    });
  });

  document.getElementById('nic-help-btn')?.addEventListener('click', () => {
    const currentNic = String(document.getElementById('r-nic')?.value || '').replace(/\s+/g, '').toUpperCase();
    const currentEmail = String(document.getElementById('r-email')?.value || '').trim();
    const wa = getSiteWhatsAppInfo(currentNic, currentEmail);
    openModal({
      title: 'How NIC Verification Works',
      maxWidth: 480,
      bodyHtml: `
        <div class="help-guide">
          <p class="help-guide-intro">We verify every rental owner using a valid <strong>Sri Lankan NIC</strong> to keep Thihariya Rent safe and trustworthy.</p>
          <ol>
            <li>Enter your <strong>NIC number</strong> in the form (old format like <code>991234567V</code> or new 12-digit format like <code>200012345678</code>).</li>
            <li>Submit your registration form below.</li>
            <li>Send your <strong>NIC number</strong> plus clear photos of the <strong>front and back of your NIC</strong> via WhatsApp to <strong>${escapeHtml(wa.display)}</strong>.</li>
            <li>Once the admin confirms your NIC details, your account will be approved and ready to post listings.</li>
          </ol>
          <p class="help-guide-tip">Your NIC number is kept strictly private and is only visible to the administrator for account approval.</p>
          ${wa.href ? `<a href="${escapeHtml(wa.href)}" target="_blank" rel="noopener" class="btn btn-dark btn-block" style="margin-top:12px;">Open WhatsApp (${escapeHtml(wa.display)})</a>` : ''}
        </div>
      `,
      footerHtml: `<button type="button" class="btn btn-yellow" data-modal-close>Got It</button>`,
    });
  });

  document.getElementById('latlng-help-btn')?.addEventListener('click', () => {
    openModal({
      title: 'How to Get Latitude & Longitude',
      maxWidth: 480,
      bodyHtml: `
        <div class="help-guide">
          <p class="help-guide-intro"><strong>Latitude</strong> and <strong>Longitude</strong> are the exact numbers that place your pin on our map.</p>
          <h4>On Mobile (Google Maps App)</h4>
          <ol>
            <li>Open <strong>Google Maps</strong> and find your shop or property.</li>
            <li><strong>Press and hold</strong> on the exact spot until a red pin drops.</li>
            <li>Tap the coordinates shown at the top search bar (for example: <code>7.126500, 80.070600</code>) to copy them.</li>
            <li>Paste the <strong>first number</strong> into <strong>Latitude</strong> and the <strong>second number</strong> into <strong>Longitude</strong>.</li>
          </ol>
          <h4>On Computer (Browser)</h4>
          <ol>
            <li>Open <strong>maps.google.com</strong> and zoom to your location.</li>
            <li><strong>Right-click</strong> the exact spot.</li>
            <li>Click the top numbers (like <code>7.1265, 80.0706</code>) to copy them automatically.</li>
            <li>Paste the first number into <strong>Latitude</strong> and the second into <strong>Longitude</strong>.</li>
          </ol>
          <p class="help-guide-tip">Tip: If you paste a full Google Maps URL containing <code>@7.1265,80.0706</code> into the Google Map Link box, both fields fill in automatically.</p>
        </div>
      `,
      footerHtml: `<button type="button" class="btn btn-yellow" data-modal-close>Got It</button>`,
    });
  });

  const setFieldErr = (fieldName, msg) => {
    const errSpan = form.querySelector(`[data-err="${fieldName}"]`);
    const input = form.querySelector(`[name="${fieldName}"]`);
    if (errSpan) errSpan.textContent = msg || '';
    if (input) input.classList.toggle('is-invalid', Boolean(msg));
  };

  document.getElementById('r-gmap').addEventListener('input', (e) => {
    const coords = extractCoordsFromMapUrl(e.target.value);
    if (coords) {
      document.getElementById('r-lat').value = coords.lat;
      document.getElementById('r-lng').value = coords.lng;
      setFieldErr('lat', '');
      setFieldErr('lng', '');
    }
  });

  document.getElementById('r-avatar').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > USER_MAX_PHOTO_BYTES) {
      toast(`Profile photo must be ${USER_MAX_PHOTO_MB} MB or smaller.`, 'error');
      e.target.value = '';
      return;
    }
    const preview = document.getElementById('reg-avatar-preview');
    if (preview) {
      const url = URL.createObjectURL(file);
      preview.outerHTML = `<img id="reg-avatar-preview" class="avatar-preview-img" src="${url}" alt="Preview" />`;
    }
  });

  const form = document.getElementById('register-form');
  ['name', 'email', 'phone', 'password', 'area_id', 'shop_name', 'nic_number', 'google_map_url', 'lat', 'lng'].forEach((fname) => {
    const el = form.querySelector(`[name="${fname}"]`);
    if (!el) return;
    el.addEventListener('input', () => setFieldErr(fname, ''));
    el.addEventListener('change', () => setFieldErr(fname, ''));
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('reg-submit');
    errEl.innerHTML = '';

    const fd = new FormData(form);
    const name = String(fd.get('name') || '').trim();
    const email = String(fd.get('email') || '').trim();
    const phone = String(fd.get('phone') || '').trim();
    const pass = String(fd.get('password') || '');
    const areaId = String(fd.get('area_id') || '').trim();
    const shopName = String(fd.get('shop_name') || '').trim();
    const nicNumber = String(fd.get('nic_number') || '').replace(/\s+/g, '').toUpperCase();
    fd.set('nic_number', nicNumber);
    const gmap = String(fd.get('google_map_url') || '').trim();
    const latRaw = String(fd.get('lat') || '').trim();
    const lngRaw = String(fd.get('lng') || '').trim();
    const latNum = Number(latRaw);
    const lngNum = Number(lngRaw);
    const isHouse = acctTypeInput.value === 'house';

    const errs = {
      name: name.length < 2 ? 'Full name is required.' : '',
      email: !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? 'Enter a valid email address.' : '',
      phone: phone.length < 7 ? 'Phone number is required.' : '',
      password: !pending && pass.length < 6 ? 'Password must be at least 6 characters.' : '',
      area_id: !areaId ? 'Please select your area.' : '',
      shop_name: shopName.length < 2 ? (isHouse ? 'Property / owner name is required.' : 'Rental / business name is required.') : '',
      nic_number: !/^(\d{9}[VX]|\d{12})$/.test(nicNumber) ? 'Enter a valid NIC number (e.g. 991234567V or 200012345678).' : '',
      google_map_url: !/^https?:\/\/.+/i.test(gmap) ? 'Please paste a valid Google Map link (starting with http:// or https://).' : '',
      lat: !latRaw || !Number.isFinite(latNum) || latNum < -90 || latNum > 90 ? 'Valid latitude is required (e.g. 7.126500).' : '',
      lng: !lngRaw || !Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180 ? 'Valid longitude is required (e.g. 80.070600).' : '',
    };

    let firstInvalid = null;
    for (const [k, msg] of Object.entries(errs)) {
      setFieldErr(k, msg);
      if (msg && !firstInvalid) firstInvalid = form.querySelector(`[name="${k}"]`);
    }
    if (firstInvalid) {
      showAlert(errEl, 'Please fill in all required fields highlighted in red.', 'error', { scroll: false });
      firstInvalid.focus();
      firstInvalid.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    if (btn?.disabled) return;
    const doneReg = setButtonBusy(btn, 'Creating account...');
    try {
      let idToken = pending?.idToken || '';
      let useServerFallback = false;
      if (!idToken) {
        if (isFirebaseConfigured()) {
          try {
            const out = await emailSignUpToken(email, pass);
            idToken = out.idToken;
          } catch (fbErr) {
            if (FIREBASE_SIGNUP_FALLBACK_CODES.has(fbErr?.code)) {
              useServerFallback = true;
            } else {
              throw fbErr;
            }
          }
        } else {
          useServerFallback = true;
        }
      }

      let res;
      if (useServerFallback) {
        res = await apiRequest('/api/auth/register', { method: 'POST', body: fd });
      } else {
        fd.delete('password');
        fd.set('idToken', idToken);
        fd.set('mode', 'register');
        res = await apiRequest('/api/auth/firebase', { method: 'POST', body: fd });
      }

      state.pendingFirebaseReg = null;
      await firebaseSignOut().catch(() => {});

      if (res.pendingApproval) {
        savePendingSignup(email);
        toast('Account submitted for admin approval.');
        renderApprovalStateCard(root, 'pending', email, nicNumber);
        return;
      }
      await refreshBootstrap();
      renderHeader();
      toast('Account created! You can now upload listings.');
      navigate('/dashboard?tab=new');
    } catch (err) {
      let msg = err?.status ? err.message : friendlyFirebaseError(err);
      if (err?.status === 401 && pending) {
        state.pendingFirebaseReg = null;
        msg = 'Your Google sign-in session expired. Please click Continue with Google again.';
      }
      showAlert(errEl, msg);
      doneReg();
    }
  });
}
