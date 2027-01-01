import { apiRequest, escapeHtml, cleanPhoneHref, toast, icon, isPhoneView } from '../api.js';
import { state } from '../state.js';
import { renderBannerSocial } from '../components/header.js';

let hwCleanup = null;

const HW_DESIGNS = {
  desktop: {
    w: 1000,
    h: 1246,
    start: [155, 24],
    end: [738, 1212],
    d:
      'M 155 24 ' +
      'C 148 64, 174 88, 200 122 ' +
      'C 200 198, 200 206, 360 218 ' +
      'C 680 240, 910 210, 880 286 ' +
      'C 862 318, 825 322, 800 326 ' +
      'C 800 398, 800 412, 640 424 ' +
      'C 320 448, 90 418, 120 492 ' +
      'C 138 524, 175 528, 200 532 ' +
      'C 200 612, 340 644, 520 638 ' +
      'C 665 632, 745 588, 728 518 ' +
      'C 712 456, 616 446, 568 498 ' +
      'C 524 546, 528 626, 636 648 ' +
      'C 752 672, 916 618, 882 694 ' +
      'C 864 726, 826 730, 800 734 ' +
      'C 800 806, 800 820, 640 832 ' +
      'C 320 856, 90 826, 120 900 ' +
      'C 138 932, 175 936, 200 940 ' +
      'C 200 1012, 200 1024, 360 1036 ' +
      'C 680 1060, 910 1032, 882 1106 ' +
      'C 864 1138, 826 1142, 800 1146 ' +
      'C 770 1152, 745 1172, 738 1212',
    stops: [
      { x: 200, y: 122, side: 'right' },
      { x: 800, y: 326, side: 'left' },
      { x: 200, y: 532, side: 'right' },
      { x: 800, y: 734, side: 'left' },
      { x: 200, y: 940, side: 'right' },
      { x: 800, y: 1146, side: 'left' },
    ],
  },
  mobile: {
    w: 390,
    h: 1052,
    start: [48, 18],
    end: [292, 1026],
    d:
      'M 48 18 ' +
      'C 46 50, 54 70, 66 96 ' +
      'C 66 156, 66 168, 160 176 ' +
      'C 280 186, 368 172, 356 238 ' +
      'C 348 262, 336 266, 324 270 ' +
      'C 324 330, 324 342, 230 350 ' +
      'C 110 360, 22 346, 34 412 ' +
      'C 42 436, 54 440, 66 444 ' +
      'C 66 516, 130 562, 206 558 ' +
      'C 262 555, 290 520, 272 496 ' +
      'C 254 474, 210 480, 198 510 ' +
      'C 186 540, 224 568, 286 566 ' +
      'C 334 564, 368 548, 356 588 ' +
      'C 348 612, 336 616, 324 620 ' +
      'C 324 680, 324 692, 230 700 ' +
      'C 110 710, 22 696, 34 762 ' +
      'C 42 786, 54 790, 66 794 ' +
      'C 66 854, 66 866, 160 874 ' +
      'C 280 884, 368 870, 356 936 ' +
      'C 348 960, 336 964, 324 968 ' +
      'C 310 976, 298 996, 292 1026',
    stops: [
      { x: 66, y: 96, side: 'right' },
      { x: 324, y: 270, side: 'left' },
      { x: 66, y: 444, side: 'right' },
      { x: 324, y: 620, side: 'left' },
      { x: 66, y: 794, side: 'right' },
      { x: 324, y: 968, side: 'left' },
    ],
  },
};

function initHowItWorksRoad() {
  if (typeof hwCleanup === 'function') {
    hwCleanup();
    hwCleanup = null;
  }
  const stage = document.getElementById('hw-stage');
  const svg = document.getElementById('hw-road-svg');
  if (!stage || !svg) return;

  const bedPath = svg.querySelector('#hw-path-bed');
  const trackPath = svg.querySelector('#hw-path-track');
  const activePath = svg.querySelector('#hw-path-active');
  const maskEl = svg.querySelector('#hw-reveal-mask');
  const maskPath = svg.querySelector('#hw-path-mask');
  const centerDash = svg.querySelector('#hw-path-dash');
  const startDot = svg.querySelector('#hw-dot-start');
  const endDot = svg.querySelector('#hw-dot-end');
  const headDot = svg.querySelector('#hw-dot-head');
  const nodes = Array.from(stage.querySelectorAll('.hw-node-abs'));
  if (!nodes.length || !activePath) return;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let totalLen = 0;
  let stopLengths = [];
  let targetPct = 0;
  let currentPct = 0;
  let rafId = 0;
  let alive = true;
  let lastMode = '';

  function applyDesign() {
    const isMob = isPhoneView();
    const mode = isMob ? 'mobile' : 'desktop';
    const spec = HW_DESIGNS[mode];

    stage.style.aspectRatio = `${spec.w} / ${spec.h}`;
    svg.setAttribute('viewBox', `0 0 ${spec.w} ${spec.h}`);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');

    if (maskEl) {
      maskEl.setAttribute('x', '-40');
      maskEl.setAttribute('y', '-40');
      maskEl.setAttribute('width', String(spec.w + 80));
      maskEl.setAttribute('height', String(spec.h + 80));
    }

    const bedW = isMob ? 11 : 18;
    const trackW = isMob ? 2.5 : 4;
    const activeW = isMob ? 6 : 9.5;
    const dashW = isMob ? 1.6 : 2.2;

    [
      [bedPath, bedW],
      [trackPath, trackW],
      [activePath, activeW],
      [maskPath, activeW + 6],
      [centerDash, dashW],
    ].forEach(([el, sw]) => {
      if (!el) return;
      el.setAttribute('d', spec.d);
      el.setAttribute('stroke-width', String(sw));
    });

    if (startDot) {
      startDot.setAttribute('cx', String(spec.start[0]));
      startDot.setAttribute('cy', String(spec.start[1]));
      startDot.setAttribute('r', isMob ? '6.5' : '9');
    }
    if (endDot) {
      endDot.setAttribute('cx', String(spec.end[0]));
      endDot.setAttribute('cy', String(spec.end[1]));
      endDot.setAttribute('r', isMob ? '6.5' : '9');
    }
    if (headDot) {
      headDot.setAttribute('r', isMob ? '7' : '10');
    }

    nodes.forEach((node, i) => {
      const st = spec.stops[i];
      if (!st) return;
      node.style.left = `${(st.x / spec.w) * 100}%`;
      node.style.top = `${(st.y / spec.h) * 100}%`;
      node.classList.toggle('copy-right', st.side === 'right');
      node.classList.toggle('copy-left', st.side === 'left');
    });

    totalLen = activePath.getTotalLength();
    activePath.style.strokeDasharray = `${totalLen}`;
    if (maskPath) maskPath.style.strokeDasharray = `${totalLen}`;

    const samples = 420;
    const samplePts = [];
    for (let s = 0; s <= samples; s++) {
      const len = (s / samples) * totalLen;
      const pt = activePath.getPointAtLength(len);
      samplePts.push({ len, x: pt.x, y: pt.y });
    }
    stopLengths = spec.stops.map((st) => {
      let best = samplePts[0].len;
      let bestDist = Infinity;
      for (const sp of samplePts) {
        const dx = sp.x - st.x;
        const dy = sp.y - st.y;
        const dist = dx * dx + dy * dy;
        if (dist < bestDist) {
          bestDist = dist;
          best = sp.len;
        }
      }
      return best;
    });

    lastMode = mode;
    if (reduceMotion) {
      currentPct = 1;
      targetPct = 1;
      renderFrame(1);
    } else {
      computeTarget();
      renderFrame(currentPct);
    }
  }

  function renderFrame(pct) {
    const drawn = totalLen * pct;
    const offset = `${Math.max(0, totalLen - drawn)}`;
    activePath.style.strokeDashoffset = offset;
    if (maskPath) maskPath.style.strokeDashoffset = offset;

    if (headDot && totalLen > 0) {
      const pt = activePath.getPointAtLength(drawn);
      headDot.setAttribute('cx', pt.x.toFixed(1));
      headDot.setAttribute('cy', pt.y.toFixed(1));
      headDot.style.opacity = pct > 0.01 && pct < 0.99 && !reduceMotion ? '1' : '0';
    }
    if (endDot) {
      endDot.style.opacity = pct >= 0.95 || reduceMotion ? '1' : '0.32';
    }

    nodes.forEach((node, idx) => {
      const stopLen = stopLengths[idx] ?? 0;
      const reached = reduceMotion || drawn >= stopLen - 16;
      node.classList.toggle('is-reached', reached);
    });
  }

  function tick() {
    if (!alive || !stage.isConnected) {
      cleanup();
      return;
    }
    const diff = targetPct - currentPct;
    const ease = isPhoneView() ? 0.14 : 0.2;
    if (Math.abs(diff) > 0.0007) {
      currentPct += diff * ease;
      renderFrame(currentPct);
      rafId = requestAnimationFrame(tick);
    } else {
      currentPct = targetPct;
      renderFrame(currentPct);
      rafId = 0;
    }
  }

  function computeTarget() {
    const sr = stage.getBoundingClientRect();
    let raw;
    if (!isPhoneView()) {
      const startTop = window.innerHeight * 0.76;
      const endTop = window.innerHeight - 96 - sr.height;
      raw = (startTop - sr.top) / Math.max(1, startTop - endTop);
    } else {
      const triggerY = window.innerHeight * 0.72;
      raw = (triggerY - sr.top) / Math.max(1, sr.height - 20);
    }
    targetPct = Math.max(0, Math.min(1, raw));
    if (!rafId && !reduceMotion) {
      rafId = requestAnimationFrame(tick);
    }
  }

  const onScroll = () => computeTarget();
  const onResize = () => {
    const nextMode = isPhoneView() ? 'mobile' : 'desktop';
    if (nextMode !== lastMode) applyDesign();
    else computeTarget();
  };

  function cleanup() {
    alive = false;
    if (rafId) cancelAnimationFrame(rafId);
    if (hsObs) hsObs.disconnect();
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onResize);
  }

  let hsObs = null;
  const hsStage = document.querySelector('.hw-hs-stage');
  if (hsStage) {
    hsStage.addEventListener('animationend', (e) => {
      if (e.animationName === 'hsArmLeftIn') {
        hsStage.classList.remove('is-inview');
        hsStage.classList.add('is-settled');
      }
    });
    if (reduceMotion) {
      hsStage.classList.add('is-settled');
    } else if ('IntersectionObserver' in window) {
      hsObs = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              hsStage.classList.remove('is-settled', 'is-inview');
              void hsStage.offsetWidth;
              hsStage.classList.add('is-inview');
            } else if (entry.boundingClientRect.top > window.innerHeight * 0.5) {
              hsStage.classList.remove('is-settled', 'is-inview');
            }
          });
        },
        { threshold: 0.35 }
      );
      hsObs.observe(hsStage);
    } else {
      hsStage.classList.add('is-settled');
    }
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });
  hwCleanup = cleanup;

  applyDesign();
}

export function renderAbout(root) {
  const s = state.settings;
  const areas = state.locations.areas || [];
  const stats = state.stats || {};

  const stops = [
    {
      title: 'Create Account',
      desc: 'Sign up & pin location',
      tone: 'yellow',
      img: '/images/hw-account.jpg?v=1',
    },
    {
      title: 'Admin Approval',
      desc: 'Checked before going live',
      tone: 'yellow',
      img: '/images/hw-approve.jpg?v=1',
    },
    {
      title: 'Post Listings',
      desc: 'Add photos & daily rates',
      tone: 'yellow',
      img: '/images/hw-post.jpg?v=1',
    },
    {
      title: 'Live on Map',
      desc: 'Auto-pinned for renters',
      tone: 'yellow',
      img: '/images/hw-map.jpg?v=1',
    },
    {
      title: 'Get Verified',
      desc: 'Red badge to stand out',
      tone: 'red',
      img: '/images/hw-verified.jpg?v=1',
    },
    {
      title: 'Direct Calls',
      desc: 'Phone & WhatsApp direct',
      tone: 'yellow',
      img: '/images/hw-call.jpg?v=1',
    },
  ];

  root.innerHTML = `
    <div class="page-banner has-banner-social">
      <div class="container">
        <h1>About</h1>
      </div>
      ${renderBannerSocial()}
    </div>

    <section class="about-stage">
      <div class="about-stage-bg" aria-hidden="true">
        <img src="/images/about-sketch.jpg" alt="" class="about-sketch" />
      </div>
      <div class="container about-inner">
        <div class="about-grid">
          <div class="about-copy">
            <h2 class="about-heading">
              <span class="about-h-main">Thihariya</span>
              <span class="about-h-accent">Rent</span>
            </h2>
            <p class="about-lead">${escapeHtml(s.about_intro || '')}</p>
            <p class="about-body">${escapeHtml(s.about_body || '')}</p>
            <div class="about-actions">
              <a href="/listings" data-link class="btn btn-yellow">Listings</a>
              <a href="/map" data-link class="btn btn-dark">Map</a>
              <a href="/register" data-link class="btn btn-outline">Create Account</a>
            </div>
          </div>

          <div class="about-orbit">
            <div class="stat-bubble sb-yellow">
              <strong>${stats.vehicles || 0}</strong>
              <span>Vehicles</span>
            </div>
            <div class="stat-bubble sb-dark">
              <strong>${stats.houses || 0}</strong>
              <span>Properties</span>
            </div>
            <div class="stat-bubble sb-soft">
              <strong>${stats.shops || 0}</strong>
              <span>Rentals</span>
            </div>
            <div class="stat-bubble sb-white">
              <strong>${areas.length}</strong>
              <span>Areas</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="hw-section" id="how-it-works">
      <div class="container">
        <div class="hw-head">
          <h2>How It Works</h2>
        </div>

        <div class="hw-stage-canvas" id="hw-stage">
          <svg class="hw-road-svg" id="hw-road-svg" aria-hidden="true">
            <defs>
              <mask id="hw-reveal-mask" maskUnits="userSpaceOnUse">
                <path id="hw-path-mask" fill="none" stroke="#ffffff" stroke-width="15" stroke-linecap="round" stroke-linejoin="round" />
              </mask>
            </defs>
            <path id="hw-path-bed" fill="none" stroke="#18181b" stroke-width="18" stroke-linecap="round" stroke-linejoin="round" />
            <path id="hw-path-track" fill="none" stroke="rgba(255,255,255,0.2)" stroke-width="4" stroke-linecap="round" stroke-dasharray="8 11" />
            <path id="hw-path-active" fill="none" stroke="#facc15" stroke-width="9.5" stroke-linecap="round" stroke-linejoin="round" />
            <path id="hw-path-dash" mask="url(#hw-reveal-mask)" fill="none" stroke="#0a0a0a" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="9 12" />
            <circle id="hw-dot-start" r="9" fill="#facc15" stroke="#ffffff" stroke-width="2.8" />
            <circle id="hw-dot-end" r="9" fill="#ffffff" stroke="#facc15" stroke-width="2.8" />
            <circle id="hw-dot-head" r="10" fill="#ffffff" stroke="#0a0a0a" stroke-width="2.8" style="opacity:0;" />
          </svg>

          ${stops
            .map(
              (st, idx) => `
            <div class="hw-node-abs tone-${st.tone}" data-step="${idx}">
              <div class="hw-node-dot" aria-hidden="true"></div>
              <div class="hw-node-badge"><img src="${st.img}" alt="${escapeHtml(st.title)}" loading="lazy" /></div>
              <div class="hw-node-label">
                <h3>${escapeHtml(st.title)}</h3>
                <span class="hw-sticker">${escapeHtml(st.desc)}</span>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    </section>

    <section class="hw-hs-band">
      <div class="container">
        <div class="hw-hs-wrap">
          <div class="hw-hs-stage" id="hw-hs-stage">
            <div class="hs-ground-shadow" aria-hidden="true"></div>
            <div class="hs-layer hs-hands" aria-hidden="true">
              <img src="/images/hs-hands.png?v=1" alt="" class="hs-img" />
            </div>
            <div class="hs-layer hs-left">
              <img src="/images/hs-open-left.png?v=2" alt="" class="hs-open-img" aria-hidden="true" />
              <img src="/images/hs-left-arm.png?v=1" alt="Start your free account" class="hs-img" />
              <a href="/register" data-link class="hw-hs-overlay is-left">
                <span>Start Free Account</span>
              </a>
            </div>
            <div class="hs-layer hs-right">
              <img src="/images/hs-open-right.png?v=2" alt="" class="hs-open-img" aria-hidden="true" />
              <img src="/images/hs-right-arm.png?v=1" alt="Explore listings" class="hs-img" />
              <a href="/listings" data-link class="hw-hs-overlay is-right">
                <span>Explore Listings</span>
              </a>
            </div>
            <svg class="hs-burst" viewBox="0 0 1344 375" aria-hidden="true">
              <g stroke="#0a0a0a" stroke-width="5" stroke-linecap="square">
                <line x1="636" y1="36" x2="624" y2="10" />
                <line x1="672" y1="26" x2="672" y2="0" />
                <line x1="708" y1="36" x2="720" y2="10" />
                <line x1="640" y1="330" x2="628" y2="354" />
                <line x1="672" y1="340" x2="672" y2="366" />
                <line x1="704" y1="330" x2="716" y2="354" />
              </g>
              <g stroke="#facc15" stroke-width="4" stroke-linecap="square">
                <line x1="612" y1="54" x2="594" y2="34" />
                <line x1="732" y1="54" x2="750" y2="34" />
              </g>
            </svg>
          </div>
          <div class="hw-hs-mobile-btns">
            <a href="/register" data-link class="hw-hs-mbtn is-dark">Start Free Account</a>
            <a href="/listings" data-link class="hw-hs-mbtn is-yellow">Explore Listings</a>
          </div>
        </div>
      </div>
    </section>
  `;

  initHowItWorksRoad();
}

export function renderContact(root) {
  const s = state.settings;
  const addr = s.contact_address || 'No. 42, Kandy Road, Thihariya, Gampaha District, Western Province';
  const phone = s.contact_phone || '+94 77 412 8900';
  const email = s.contact_email || 'hello@thihariyarent.lk';
  const hours = s.contact_hours || 'Mon – Sun, 8:00 AM – 8:00 PM';
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addr)}`;
  const waDigits = phone.replace(/[^0-9]/g, '');
  const waUrl = waDigits ? `https://wa.me/${waDigits}` : '';

  const icPhone = `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M1.5 4.5a3 3 0 0 1 3-3h1.372c.86 0 1.61.586 1.819 1.42l1.105 4.423a1.875 1.875 0 0 1-.694 1.955l-1.293.97c-.135.101-.164.249-.126.352a11.285 11.285 0 0 0 6.697 6.697c.103.038.25.009.352-.126l.97-1.293a1.875 1.875 0 0 1 1.955-.694l4.423 1.105c.834.209 1.42.959 1.42 1.82V19.5a3 3 0 0 1-3 3h-2.25C8.552 22.5 1.5 15.448 1.5 6.75V4.5Z" clip-rule="evenodd"/></svg>`;
  const icPin = `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="m11.54 22.351.07.04.028.016a.76.76 0 0 0 .723 0l.028-.015.071-.041a16.975 16.975 0 0 0 1.144-.742 19.58 19.58 0 0 0 2.683-2.282c1.944-1.99 3.963-4.98 3.963-8.827a8.25 8.25 0 0 0-16.5 0c0 3.846 2.02 6.837 3.963 8.827a19.58 19.58 0 0 0 2.682 2.282 16.975 16.975 0 0 0 1.145.742ZM12 13.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" clip-rule="evenodd"/></svg>`;
  const icMail = `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M1.5 8.67v8.58a3 3 0 0 0 3 3h15a3 3 0 0 0 3-3V8.67l-8.928 5.493a3 3 0 0 1-3.144 0L1.5 8.67Z"/><path d="M22.5 6.908V6.75a3 3 0 0 0-3-3h-15a3 3 0 0 0-3 3v.158l9.714 5.978a1.5 1.5 0 0 0 1.572 0L22.5 6.908Z"/></svg>`;
  const icClock = `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25ZM12.75 6a.75.75 0 0 0-1.5 0v6c0 .414.336.75.75.75h4.5a.75.75 0 0 0 0-1.5h-3.75V6Z" clip-rule="evenodd"/></svg>`;

  root.innerHTML = `
    <section class="contact-hero-stage contact-page">
      <div class="contact-stage-bg" aria-hidden="true">
        <img src="/images/contact-sketch-crop.jpg" alt="" class="contact-sketch" />
      </div>
      <svg class="contact-wave" viewBox="0 0 1440 240" preserveAspectRatio="none" aria-hidden="true">
        <path fill="#facc15" d="M-20,62 C110,128 240,18 390,52 C540,86 670,136 840,94 C1010,52 1170,18 1310,98 C1370,132 1420,122 1460,104 L1460,218 C1390,236 1310,208 1220,152 C1110,84 980,104 820,154 C640,210 490,148 350,118 C220,90 110,178 -20,148 Z" />
      </svg>

      <div class="container contact-card-wrap">
        <div class="contact-split-card">
          <div class="contact-left">
            <div class="contact-info-block">
              <div class="contact-info-head">
                <span class="contact-ic">${icPhone}</span>
                <h3>Call Us</h3>
              </div>
              <div class="contact-phone-row">
                <a href="tel:${escapeHtml(cleanPhoneHref(phone))}" class="contact-link">${escapeHtml(phone)}</a>
                ${waUrl ? `<a href="${escapeHtml(waUrl)}" target="_blank" rel="noopener" class="contact-wa-icon" aria-label="Chat on WhatsApp" title="WhatsApp">${icon.whatsapp}</a>` : ''}
              </div>
            </div>

            <div class="contact-info-block">
              <div class="contact-info-head">
                <span class="contact-ic">${icPin}</span>
                <h3>Location</h3>
              </div>
              <a href="${escapeHtml(mapsUrl)}" target="_blank" rel="noopener" class="contact-link">${escapeHtml(addr)}</a>
            </div>

            <div class="contact-info-block">
              <div class="contact-info-head">
                <span class="contact-ic">${icMail}</span>
                <h3>Email</h3>
              </div>
              <a href="mailto:${escapeHtml(email)}" class="contact-link">${escapeHtml(email)}</a>
            </div>

            <div class="contact-info-block">
              <div class="contact-info-head">
                <span class="contact-ic">${icClock}</span>
                <h3>Business Hours</h3>
              </div>
              <div class="contact-hours">${escapeHtml(hours)}</div>
            </div>
          </div>

          <div class="contact-right">
            <h2>Contact Us</h2>
            <div id="contact-status"></div>
            <form id="contact-form">
              <div class="field">
                <input id="c-name" name="name" class="input" required placeholder="Enter your Name" aria-label="Your Name" />
              </div>
              <div class="form-grid-2">
                <div class="field">
                  <input id="c-phone" name="phone" class="input" placeholder="Phone / WhatsApp" aria-label="Phone or WhatsApp" />
                </div>
                <div class="field">
                  <select id="c-subject" name="subject" class="select" aria-label="Topic">
                    <option value="General Inquiry">General Inquiry</option>
                    <option value="Banner Advertising">Banner Advertising</option>
                    <option value="Increase Upload Limit">Increase Upload Limit (Rental Business)</option>
                    <option value="Featured Listing Request">Featured Listing Request</option>
                    <option value="Report a Listing">Report a Listing</option>
                  </select>
                </div>
              </div>
              <div class="field">
                <input id="c-email" name="email" type="email" class="input" placeholder="Enter a valid email address" aria-label="Email Address" />
              </div>
              <div class="field">
                <textarea id="c-message" name="message" class="textarea" required placeholder="Write your message here..." aria-label="Message"></textarea>
              </div>
              <button type="submit" class="btn btn-yellow contact-submit-btn" id="contact-submit">Submit</button>
            </form>
          </div>
        </div>
      </div>
    </section>
  `;

  const form = document.getElementById('contact-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const statusEl = document.getElementById('contact-status');
    const btn = document.getElementById('contact-submit');
    statusEl.innerHTML = '';
    btn.disabled = true;
    try {
      const fd = new FormData(form);
      await apiRequest('/api/contact', {
        method: 'POST',
        body: Object.fromEntries(fd.entries()),
      });
      form.reset();
      statusEl.innerHTML = `<div class="alert alert-success">Thank you. Your message has been received by the admin.</div>`;
      toast('Message sent.');
    } catch (err) {
      statusEl.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
    } finally {
      btn.disabled = false;
    }
  });
}
