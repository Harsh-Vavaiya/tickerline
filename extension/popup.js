(() => {
  'use strict';
  const KEY = 'meetStripCfg';
  const PROFILES_KEY = 'meetStripProfiles';
  const SHARE_URL = 'https://harsh-vavaiya.github.io/tickerline/';

  /*
   * Tip jar. The link hides itself if this is ever blanked out, so the popup
   * cannot ship a dead link.
   */
  const SUPPORT_URL = 'https://buymeacoffee.com/hrpatelishd';

  const R = window.MeetStrip;
  const C = window.MeetStripConfig;
  const L = window.MeetStripLicense;
  const SAFE_IMAGE_DATA_URL = /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);base64,/i;
  const $ = (id) => document.getElementById(id);

  const BARS = ['top', 'bottom'];
  const el = {
    enabled: $('enabled'), stateLabel: $('stateLabel'), guides: $('guides'),
    color: $('color'), textColor: $('textColor'), accent: $('accent'),
    opacity: $('opacity'), opacityVal: $('opacityVal'),
    unmirror: $('unmirror'), qrUrl: $('qrUrl'), qrPos: $('qrPos'),
    qrUrlLabel: $('qrUrlLabel'), qrPosLabel: $('qrPosLabel'), qrHint: $('qrHint'),
    templateList: $('templateList'), templateSwatches: $('templateSwatches'), templateNote: $('templateNote'),
    pickLogo: $('pickLogo'), logoFile: $('logoFile'), logoThumb: $('logoThumb'), clearLogo: $('clearLogo'),
    profilesHeading: $('profilesHeading'),
    profileList: $('profileList'), profileName: $('profileName'), saveProfile: $('saveProfile'), deleteProfile: $('deleteProfile'),
    exportKit: $('exportKit'), importKit: $('importKit'), kitFile: $('kitFile'), shareApp: $('shareApp'),
    licenseDetails: $('licenseDetails'), licenseSummary: $('licenseSummary'), licenseKey: $('licenseKey'),
    activateLicense: $('activateLicense'), licenseStatus: $('licenseStatus'), upgradeLink: $('upgradeLink'),
    deactivateSeat: $('deactivateSeat'), seatStatus: $('seatStatus'),
    upgradeBanner: $('upgradeBanner'), upgradeMsg: $('upgradeMsg'),
    upgradeKeyBtn: $('upgradeKeyBtn'), upgradeBannerLink: $('upgradeBannerLink'), dismissBanner: $('dismissBanner'),
    tabBtnLook: $('tabBtnLook'), tabBtnText: $('tabBtnText'), tabBtnKit: $('tabBtnKit'),
    tabLook: $('tabLook'), tabText: $('tabText'), tabKit: $('tabKit'),
    preview: $('preview'),
    cfgStatus: $('cfgStatus'), support: $('support'),
  };
  for (const b of BARS) {
    el[b] = {
      enabled: $(b + 'Enabled'), items: $(b + 'Items'), mode: $(b + 'Mode'),
      rate: $(b + 'Rate'), rateLabel: $(b + 'RateLabel'),
      x: $(b + 'X'), y: $(b + 'Y'), w: $(b + 'W'), h: $(b + 'H'),
      xVal: $(b + 'XVal'), yVal: $(b + 'YVal'), wVal: $(b + 'WVal'), hVal: $(b + 'HVal'),
      shape: $(b + 'Shape'), fill: $(b + 'Fill'), font: $(b + 'Font'), weight: $(b + 'Weight'),
      tracking: $(b + 'Tracking'), trackingVal: $(b + 'TrackingVal'),
      uppercase: $(b + 'Uppercase'), shadow: $(b + 'Shadow'), divider: $(b + 'Divider'),
    };
  }

  let state = null; // normalised config + optional logo data URL
  let logoBmp = null;
  let saveTimer = null;
  let statusTimer = null;
  let dirtySave = false;
  let previewVer = 0;
  let lastPreviewKey = '';
  let sceneCanvas = null;
  let licenseRes = null;
  const compositor = R.createCompositor ? R.createCompositor() : null;

  function hasPro(feature) {
    return !L || L.canUse(feature, licenseRes);
  }

  function hasTpl(id) {
    return !L || L.canUseTemplate(id, licenseRes);
  }

  function switchTab(name) {
    const map = [
      ['look', el.tabBtnLook, el.tabLook],
      ['text', el.tabBtnText, el.tabText],
      ['kit', el.tabBtnKit, el.tabKit],
    ];
    for (const [k, btn, panel] of map) {
      const active = k === name;
      if (btn) btn.setAttribute('aria-selected', active ? 'true' : 'false');
      if (panel) panel.hidden = !active;
    }
  }

  function promptUpgrade(label) {
    if (el.upgradeBanner && el.upgradeMsg) {
      el.upgradeMsg.textContent = `${label} is a Pro feature.`;
      el.upgradeBanner.hidden = false;
    } else {
      status(`${label} is a Pro feature — activate a key in Kit & License.`, true);
    }
  }

  function status(msg, isError) {
    if (!el.cfgStatus) return;
    el.cfgStatus.textContent = msg || '';
    el.cfgStatus.classList.toggle('is-error', !!isError);
    el.cfgStatus.hidden = !msg;
    clearTimeout(statusTimer);
    if (msg) {
      statusTimer = setTimeout(() => {
        el.cfgStatus.textContent = '';
        el.cfgStatus.hidden = true;
      }, 4000);
    }
  }

  function updateQrHint() {
    if (!el.qrHint || !state) return;
    const raw = (el.qrUrl ? el.qrUrl.value : state.qrUrl || '').trim();
    if (!raw) {
      el.qrHint.textContent = '';
      el.qrHint.className = 'caption';
      el.qrHint.hidden = true;
      return;
    }
    el.qrHint.hidden = false;
    const pos = el.qrPos ? el.qrPos.value : state.qrPos || 'bottom-right';
    const targetBar = pos.includes('top') ? state.top : state.bottom;
    if (targetBar && !targetBar.enabled) {
      const stripLabel = pos.includes('top') ? 'Top strip' : 'Bottom strip';
      el.qrHint.textContent = `${stripLabel} is hidden; enable Show on ${stripLabel} to display this QR badge.`;
      el.qrHint.className = 'caption hint-warn';
    } else if (!/^https?:\/\//i.test(raw)) {
      el.qrHint.textContent = 'Start with https:// so phones open it directly as a link.';
      el.qrHint.className = 'caption hint-warn';
    } else if (raw.length > 64) {
      el.qrHint.textContent = `Long URL (${raw.length} chars) makes a dense QR — shorter links scan better on calls.`;
      el.qrHint.className = 'caption hint-warn';
    } else if (pos.endsWith('-text') && targetBar && targetBar.mode === 'scroll') {
      el.qrHint.textContent = '"Beside text" docks to the strip edge while scrolling; switch Motion to Static/Rotate or pick Floating for 360p tiles.';
      el.qrHint.className = 'caption';
    } else if (!pos.startsWith('float-') && (!targetBar || Number(targetBar.heightPct || 11) < 14)) {
      el.qrHint.textContent = 'Edge QR needs 720p+ video to scan cleanly; choose Floating for 360p or compact tiles.';
      el.qrHint.className = 'caption';
    } else {
      el.qrHint.textContent = 'QR active. Scans cleanly even on compressed or self-view tiles.';
      el.qrHint.className = 'caption';
    }
  }

  // "rate" is seconds per item when rotating, pixels per second when scrolling.
  function rateFor(bar) {
    return bar.mode === 'scroll' ? bar.speed : bar.seconds;
  }
  function applyRateUi(name) {
    const bar = state[name];
    const scroll = bar.mode === 'scroll';
    const f = el[name];
    f.rateLabel.textContent = scroll ? 'Speed (px/s)' : 'Seconds per item';
    f.rate.min = scroll ? 10 : 1.5;
    f.rate.max = scroll ? 400 : 30;
    f.rate.step = scroll ? 5 : 0.5;
    f.rate.value = rateFor(bar);
    f.rate.disabled = bar.mode === 'static';
  }

  function fillForm() {
    el.enabled.checked = state.enabled;
    el.stateLabel.textContent = state.enabled ? 'On' : 'Off';
    el.color.value = state.color;
    el.textColor.value = state.textColor;
    el.accent.value = state.accent;
    el.opacity.value = Math.round(state.opacity * 100);
    el.opacityVal.textContent = Math.round(state.opacity * 100) + '%';
    el.unmirror.checked = state.unmirror;
    if (el.qrUrl) el.qrUrl.value = state.qrUrl || '';
    if (el.qrPos) el.qrPos.value = state.qrPos || 'bottom-right';
    for (const name of BARS) {
      const bar = state[name];
      const f = el[name];
      f.enabled.checked = bar.enabled;
      f.items.value = bar.items.join('\n');
      f.mode.value = bar.mode;
      f.shape.value = bar.shape;
      f.fill.value = bar.fill;
      f.font.value = bar.font;
      f.weight.value = String(bar.weight);
      f.tracking.value = Math.round(bar.tracking * 100);
      f.trackingVal.textContent = bar.tracking.toFixed(2);
      f.uppercase.checked = bar.uppercase;
      f.shadow.checked = bar.shadow;
      f.divider.checked = bar.divider;
      f.x.value = bar.xPct; f.xVal.textContent = bar.xPct + '%';
      f.y.value = bar.yPct; f.yVal.textContent = bar.yPct + '%';
      f.w.value = bar.widthPct; f.wVal.textContent = bar.widthPct + '%';
      f.h.value = bar.heightPct; f.hVal.textContent = bar.heightPct + '%';
      applyRateUi(name);
    }
    showLogo();
    updateQrHint();
  }

  function readBar(name) {
    const f = el[name];
    const mode = f.mode.value;
    const rate = Number(f.rate.value);
    const prev = state[name];
    return {
      enabled: f.enabled.checked,
      mode: mode,
      items: f.items.value.split('\n'),
      xPct: Number(f.x.value),
      yPct: Number(f.y.value),
      widthPct: Number(f.w.value),
      heightPct: Number(f.h.value),
      speed: mode === 'scroll' ? rate : prev.speed,
      seconds: mode === 'rotate' ? rate : prev.seconds,
      shape: f.shape.value,
      fill: f.fill.value,
      font: f.font.value,
      weight: Number(f.weight.value),
      tracking: Number(f.tracking.value) / 100,
      uppercase: f.uppercase.checked,
      shadow: f.shadow.checked,
      divider: f.divider.checked,
    };
  }

  function readForm() {
    const next = R.normalize({
      enabled: el.enabled.checked,
      color: el.color.value,
      textColor: el.textColor.value,
      accent: el.accent.value,
      opacity: Number(el.opacity.value) / 100,
      unmirror: el.unmirror.checked,
      qrUrl: el.qrUrl ? el.qrUrl.value : '',
      qrPos: el.qrPos ? el.qrPos.value : 'bottom-right',
      top: readBar('top'),
      bottom: readBar('bottom'),
    });
    next.logo = state.logo || null;
    const modeChanged = BARS.some((b) => state[b].mode !== next[b].mode);
    state = next;
    el.stateLabel.textContent = state.enabled ? 'On' : 'Off';
    el.opacityVal.textContent = Math.round(state.opacity * 100) + '%';
    for (const name of BARS) {
      const bar = state[name];
      const f = el[name];
      f.xVal.textContent = bar.xPct + '%';
      f.yVal.textContent = bar.yPct + '%';
      f.wVal.textContent = bar.widthPct + '%';
      f.hVal.textContent = bar.heightPct + '%';
      f.trackingVal.textContent = bar.tracking.toFixed(2);
      if (modeChanged) applyRateUi(name);
    }
    updateQrHint();
  }

  function flushSave() {
    if (!dirtySave || !state) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    dirtySave = false;
    chrome.storage.local.set({ [KEY]: state });
  }

  function save(immediate) {
    dirtySave = true;
    clearTimeout(saveTimer);
    if (immediate) {
      flushSave();
      return;
    }
    saveTimer = setTimeout(flushSave, 80);
  }

  async function applyCfg(raw, logo) {
    const next = R.normalize(raw);
    next.logo = typeof logo === 'string' && SAFE_IMAGE_DATA_URL.test(logo) ? logo : null;
    state = L && typeof L.sanitizeForTier === 'function' ? L.sanitizeForTier(next, licenseRes) : next;
    fillForm();
    await loadLogoBitmap();
    previewVer += 1;
  }

  function showLogo() {
    const has = !!state.logo;
    el.logoThumb.style.display = has ? 'block' : 'none';
    el.clearLogo.hidden = !has;
    if (has) el.logoThumb.src = state.logo;
  }

  async function loadLogoBitmap() {
    if (logoBmp && logoBmp.close) logoBmp.close();
    logoBmp = null;
    if (!state.logo) return;
    try {
      const blob = await (await fetch(state.logo)).blob();
      if (blob.type !== 'image/svg+xml') {
        try {
          logoBmp = await createImageBitmap(blob);
          return;
        } catch (e) {}
      }
      const url = URL.createObjectURL(blob);
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        const nw = img.naturalWidth || 320;
        const nh = img.naturalHeight || 160;
        const scale = Math.min(1, 160 / nh, 640 / nw);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(nw * scale));
        c.height = Math.max(1, Math.round(nh * scale));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        logoBmp = await createImageBitmap(c);
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (e) {
      console.warn('logo decode failed', e);
    }
  }

  // Downscale the logo before storing so the strip never carries a huge image around.
  async function importLogo(file) {
    const src = await createImageBitmap(file).catch(() => null);
    let bmp = src;
    if (!bmp) {
      // SVGs need an <img> to rasterise
      const url = URL.createObjectURL(file);
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        bmp = img;
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    const maxH = 160;
    const maxW = 640;
    const scale = Math.min(1, maxH / bmp.height, maxW / bmp.width);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * scale));
    c.height = Math.max(1, Math.round(bmp.height * scale));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    if (src && src.close) src.close();
    state.logo = c.toDataURL('image/png');
    showLogo();
    await loadLogoBitmap();
    previewVer += 1;
    save(true);
  }

  // Warm studio-lit room illustration so the preview reflects real glass/overlay contrast.
  function drawScene(ctx, w, h) {
    if (!sceneCanvas || sceneCanvas.width !== w || sceneCanvas.height !== h) {
      sceneCanvas = document.createElement('canvas');
      sceneCanvas.width = w;
      sceneCanvas.height = h;
      const sctx = sceneCanvas.getContext('2d', { alpha: false });
      const bg = sctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, '#1e2733');
      bg.addColorStop(0.55, '#2b3440');
      bg.addColorStop(1, '#362d2a');
      sctx.fillStyle = bg;
      sctx.fillRect(0, 0, w, h);

      // Soft daylight glow from left window
      const glow = sctx.createRadialGradient(w * 0.18, h * 0.25, 10, w * 0.18, h * 0.25, w * 0.45);
      glow.addColorStop(0, 'rgba(255, 224, 185, 0.24)');
      glow.addColorStop(1, 'rgba(255, 224, 185, 0)');
      sctx.fillStyle = glow;
      sctx.fillRect(0, 0, w, h);

      // Framed wall art & warm wood shelf
      sctx.fillStyle = '#3d4652';
      sctx.fillRect(w * 0.68, h * 0.14, w * 0.18, h * 0.34);
      sctx.fillStyle = '#536273';
      sctx.fillRect(w * 0.70, h * 0.17, w * 0.14, h * 0.28);
      sctx.fillStyle = '#4f3b30';
      sctx.fillRect(w * 0.06, h * 0.62, w * 0.24, h * 0.04);

      // Natural illustrated caller bust
      const shirt = sctx.createLinearGradient(w * 0.32, h * 0.62, w * 0.68, h);
      shirt.addColorStop(0, '#36587a');
      shirt.addColorStop(1, '#1f364d');
      sctx.fillStyle = shirt;
      sctx.beginPath();
      sctx.ellipse(w * 0.5, h * 1.0, w * 0.22, h * 0.37, 0, Math.PI, 0);
      sctx.fill();

      // Neck & collar
      sctx.fillStyle = '#c88f6b';
      sctx.fillRect(w * 0.465, h * 0.55, w * 0.07, h * 0.13);

      // Hair back & face
      sctx.fillStyle = '#241c1a';
      sctx.beginPath();
      sctx.arc(w * 0.5, h * 0.41, h * 0.145, 0, Math.PI * 2);
      sctx.fill();
      sctx.fillStyle = '#d99e79';
      sctx.beginPath();
      sctx.arc(w * 0.5, h * 0.44, h * 0.125, 0, Math.PI * 2);
      sctx.fill();
      sctx.fillStyle = '#241c1a';
      sctx.beginPath();
      sctx.ellipse(w * 0.5, h * 0.34, h * 0.125, h * 0.06, 0, Math.PI, 0);
      sctx.fill();
    }
    ctx.drawImage(sceneCanvas, 0, 0);
  }

  function isScrollingPreview() {
    if (!state || !state.enabled) return false;
    const hasLogo = !!(logoBmp && logoBmp.width && logoBmp.height);
    const topScroll = state.top.enabled && state.top.mode === 'scroll' && (state.top.items.length > 0 || hasLogo);
    const botScroll = state.bottom.enabled && state.bottom.mode === 'scroll' && state.bottom.items.length > 0;
    return topScroll || botScroll;
  }

  const reducedMotionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const previewCtx = el.preview.getContext('2d', { alpha: false });
  function loop() {
    requestAnimationFrame(loop);
    const reduceMotion = !!(reducedMotionQuery && reducedMotionQuery.matches);
    const nowMs = reduceMotion ? 0 : Date.now();
    const guides = el.guides.checked;
    if (reduceMotion || (state && !isScrollingPreview())) {
      const topIdx = state && state.enabled && R.rotateIndex ? R.rotateIndex(state.top, nowMs) : 0;
      const botIdx = state && state.enabled && R.rotateIndex ? R.rotateIndex(state.bottom, nowMs) : 0;
      const key = `${previewVer}|${guides ? 1 : 0}|${topIdx}|${botIdx}|${reduceMotion ? 1 : 0}`;
      if (key === lastPreviewKey) return;
      lastPreviewKey = key;
    } else {
      lastPreviewKey = '';
    }
    const w = el.preview.width;
    const h = el.preview.height;
    drawScene(previewCtx, w, h);
    if (state) {
      const opts = { guides };
      if (compositor) compositor.draw(previewCtx, w, h, state, logoBmp, nowMs, opts);
      else R.draw(previewCtx, w, h, state, logoBmp, nowMs, opts);
    }
  }

  function sameHex(a, b) {
    return String(a || '').toLowerCase() === String(b || '').toLowerCase();
  }

  function matchesTemplate(cur, tpl) {
    if (!cur || !tpl || !tpl.cfg) return false;
    const t = tpl.cfg;
    if (!sameHex(cur.color, t.color) || !sameHex(cur.textColor, t.textColor) || !sameHex(cur.accent, t.accent)) return false;
    if (Math.abs(cur.opacity - t.opacity) > 0.015) return false;
    for (const k of BARS) {
      const a = cur[k], b = t[k];
      if (a.shape !== b.shape || a.fill !== b.fill || a.font !== b.font || a.weight !== b.weight) return false;
      if (!!a.uppercase !== !!b.uppercase || !!a.shadow !== !!b.shadow || !!a.divider !== !!b.divider) return false;
    }
    return true;
  }

  function syncTemplateUi(id) {
    const activeId = id !== undefined
      ? id
      : (C.TEMPLATES.find((t) => matchesTemplate(state, t)) || {}).id || '';
    el.templateList.value = activeId;
    const tpl = C.templateById(activeId);
    el.templateNote.textContent = tpl ? tpl.note : '';
    if (el.templateSwatches) {
      for (const btn of el.templateSwatches.querySelectorAll('.tpl-card')) {
        btn.setAttribute('aria-pressed', btn.dataset.tpl === activeId ? 'true' : 'false');
      }
    }
  }

  async function selectTemplate(id) {
    const tpl = C.templateById(id);
    if (tpl && !hasTpl(id)) {
      syncTemplateUi();
      promptUpgrade(tpl.name);
      return;
    }
    syncTemplateUi(tpl ? id : '');
    if (!tpl) return;
    // a template is a look, not content: keep the words and the logo
    await applyCfg(C.applyTemplate(state, id), state.logo);
    syncTemplateUi(id);
    save(true);
    status(`Applied "${tpl.name}".`);
  }

  function syncProTag(container, show) {
    if (!container) return;
    let tag = container.querySelector(':scope > .pro-tag');
    if (show && !tag) {
      tag = document.createElement('span');
      tag.className = 'pro-tag';
      tag.textContent = 'PRO';
      container.appendChild(tag);
    } else if (!show && tag) {
      tag.remove();
    }
  }

  function renderProLocks() {
    const locked = !!(L && L.PRO_ENFORCED && !L.isProActive(licenseRes));
    if (el.templateSwatches) {
      for (const btn of el.templateSwatches.querySelectorAll('.tpl-card')) {
        const id = btn.dataset.tpl;
        const isProTpl = locked && !hasTpl(id);
        btn.classList.toggle('is-locked', isProTpl);
        syncProTag(btn, isProTpl);
      }
    }
    if (el.templateList) {
      for (const opt of el.templateList.options) {
        if (!opt.value) continue;
        const tpl = C.templateById(opt.value);
        if (tpl) opt.textContent = locked && !hasTpl(opt.value) ? `${tpl.name} (PRO)` : tpl.name;
      }
    }
    for (const b of BARS) {
      const fillSel = el[b] && el[b].fill;
      const liqOpt = fillSel && fillSel.querySelector('option[value="liquid"]');
      if (liqOpt) liqOpt.textContent = locked && !hasPro('liquid_fill') ? 'Liquid Glass (PRO)' : 'Liquid Glass';
    }
    if (el.pickLogo) {
      el.pickLogo.textContent = locked && !hasPro('logo') ? 'Choose logo (PRO)' : 'Choose logo';
    }
    if (el.qrUrlLabel) {
      el.qrUrlLabel.textContent =
        locked && !hasPro('qr')
          ? 'QR badge link (PRO · booking or site)'
          : 'QR badge link (booking or site)';
    }
    if (el.qrPosLabel) {
      el.qrPosLabel.textContent = locked && !hasPro('qr') ? 'QR position (PRO)' : 'QR position';
    }
    if (el.profilesHeading) {
      el.profilesHeading.textContent = locked && !hasPro('profiles') ? 'Profiles & Brand Kit (PRO)' : 'Profiles & Brand Kit';
    }
    if (el.saveProfile) el.saveProfile.textContent = locked && !hasPro('profiles') ? 'Save (PRO)' : 'Save';
    if (el.exportKit) el.exportKit.textContent = locked && !hasPro('brand_kit') ? 'Export Kit (PRO)' : 'Export Kit';
    if (el.importKit) el.importKit.textContent = locked && !hasPro('brand_kit') ? 'Import Kit (PRO)' : 'Import Kit';
  }

  function wireTemplates() {
    const blank = document.createElement('option');
    blank.value = '';
    blank.textContent = '— custom —';
    el.templateList.appendChild(blank);
    for (const t of C.TEMPLATES) {
      const o = document.createElement('option');
      o.value = t.id;
      o.textContent = t.name;
      el.templateList.appendChild(o);

      if (el.templateSwatches) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tpl-card';
        btn.dataset.tpl = t.id;
        btn.title = t.note;
        btn.setAttribute('aria-pressed', 'false');

        const swatch = document.createElement('span');
        swatch.className = 'tpl-swatch' + (t.cfg.top.fill === 'liquid' || t.cfg.bottom.fill === 'liquid' ? ' is-liquid' : '');
        swatch.style.background = t.cfg.color;
        const bar = document.createElement('i');
        bar.style.background = t.cfg.accent;
        swatch.appendChild(bar);

        const name = document.createElement('span');
        name.className = 'tpl-name';
        name.textContent = t.name;

        btn.append(swatch, name);
        btn.addEventListener('click', () => selectTemplate(t.id));
        el.templateSwatches.appendChild(btn);
      }
    }
    el.templateList.addEventListener('change', () => selectTemplate(el.templateList.value));
    syncTemplateUi();
  }

  function wireSupport() {
    if (!el.support) return;
    // Hide rather than ship a dead link.
    if (!SUPPORT_URL || SUPPORT_URL.includes('YOUR_HANDLE')) {
      el.support.hidden = true;
      return;
    }
    el.support.href = SUPPORT_URL;
    el.support.hidden = false;
  }

  let profiles = {};

  function renderProfiles(selectedName) {
    if (!el.profileList) return;
    const names = Object.keys(profiles).sort((a, b) => a.localeCompare(b));
    el.profileList.textContent = '';
    const blank = document.createElement('option');
    blank.value = '';
    blank.textContent = names.length ? 'Switch profile...' : 'No saved profiles';
    el.profileList.appendChild(blank);
    for (const n of names) {
      const o = document.createElement('option');
      o.value = n;
      o.textContent = n;
      el.profileList.appendChild(o);
    }
    el.profileList.value = selectedName && profiles[selectedName] ? selectedName : '';
    if (el.deleteProfile) el.deleteProfile.hidden = !el.profileList.value;
  }

  async function wireProfilesAndKits() {
    const stored = await chrome.storage.local.get(PROFILES_KEY);
    profiles = stored[PROFILES_KEY] && typeof stored[PROFILES_KEY] === 'object' ? stored[PROFILES_KEY] : {};
    renderProfiles();

    if (el.profileList) {
      el.profileList.addEventListener('change', async () => {
        const name = el.profileList.value;
        if (el.deleteProfile) el.deleteProfile.hidden = !name;
        if (!name || !profiles[name]) return;
        await applyCfg(profiles[name], profiles[name].logo || null);
        syncTemplateUi();
        save(true);
        status(`Loaded profile "${name}".`);
      });
    }

    if (el.saveProfile) {
      el.saveProfile.addEventListener('click', async () => {
        if (!hasPro('profiles')) { promptUpgrade('Saved profiles'); return; }
        const name = (el.profileName.value || '').trim().slice(0, 40);
        if (!name) { status('Enter a profile name first.', true); return; }
        profiles[name] = JSON.parse(JSON.stringify(state));
        await chrome.storage.local.set({ [PROFILES_KEY]: profiles });
        el.profileName.value = '';
        renderProfiles(name);
        status(`Saved profile "${name}".`);
      });
    }

    if (el.deleteProfile) {
      el.deleteProfile.addEventListener('click', async () => {
        const name = el.profileList.value;
        if (!name || !profiles[name]) return;
        delete profiles[name];
        await chrome.storage.local.set({ [PROFILES_KEY]: profiles });
        renderProfiles();
        status(`Deleted "${name}".`);
      });
    }

    if (el.exportKit) {
      el.exportKit.addEventListener('click', () => {
        if (!hasPro('brand_kit')) { promptUpgrade('Brand Kit export'); return; }
        const kit = { format: 'tickerline-kit-v1', config: state };
        const blob = new Blob([JSON.stringify(kit, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'tickerline-brand-kit.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        status('Exported Brand Kit.');
      });
    }

    if (el.importKit && el.kitFile) {
      el.importKit.addEventListener('click', () => {
        if (!hasPro('brand_kit')) { promptUpgrade('Brand Kit import'); return; }
        el.kitFile.click();
      });
      el.kitFile.addEventListener('change', async () => {
        const f = el.kitFile.files && el.kitFile.files[0];
        el.kitFile.value = '';
        if (!f) return;
        try {
          const parsed = JSON.parse(await f.text());
          const raw = parsed && parsed.config ? parsed.config : parsed;
          if (!raw || typeof raw !== 'object') throw new Error('Invalid kit');
          await applyCfg(raw, raw.logo || null);
          syncTemplateUi();
          save(true);
          status('Imported Brand Kit.');
        } catch (err) {
          status('Could not read Brand Kit JSON.', true);
        }
      });
    }

    if (el.shareApp) {
      el.shareApp.addEventListener('click', async () => {
        const msg = `I use Tickerline to show my name, role, and contact strip on Google Meet (blur-proof): ${SHARE_URL}`;
        try {
          await navigator.clipboard.writeText(msg);
          status('Share link copied.');
        } catch {
          status(SHARE_URL);
        }
      });
    }
  }

  async function wireLicense() {
    if (!L || !el.licenseSummary) return;
    if (L.CHECKOUT_URL) {
      if (el.upgradeLink) { el.upgradeLink.href = L.CHECKOUT_URL; el.upgradeLink.hidden = false; }
      if (el.upgradeBannerLink) { el.upgradeBannerLink.href = L.CHECKOUT_URL; el.upgradeBannerLink.hidden = false; }
    }
    const keys = [L.STORAGE_KEY, L.LEASE_KEY, L.DEVICE_ID_KEY, L.ONLINE_STATUS_KEY].filter(Boolean);
    const initial = await chrome.storage.local.get(keys);
    const saved = (initial && initial[L.STORAGE_KEY]) || '';
    if (saved && el.licenseKey) el.licenseKey.value = saved;

    const refresh = async (token, persistOnDowngrade = false) => {
      const cleanToken = String(token || '').trim();
      const got = await chrome.storage.local.get(keys);
      const leaseRaw = (got && got[L.LEASE_KEY]) || '';
      const deviceId = (got && got[L.DEVICE_ID_KEY]) || '';
      const onlineState = (got && got[L.ONLINE_STATUS_KEY]) || null;

      if (!cleanToken) {
        licenseRes = null;
        el.licenseSummary.textContent = L.PRO_ENFORCED ? 'Free tier · Upgrade to Pro' : 'Pro & Team unlocked (Beta)';
        el.licenseStatus.textContent = 'Free mode uses zero network requests. Keys check device seats every 7 days.';
        if (el.seatStatus) el.seatStatus.textContent = '';
        if (el.deactivateSeat) el.deactivateSeat.hidden = true;
      } else {
        const tokRes = await L.verifyToken(cleanToken);
        const leaseRes = typeof L.verifyLease === 'function'
          ? await L.verifyLease(leaseRaw, tokRes.jti || '', deviceId)
          : null;
        const effective = typeof L.resolveEffectiveLicense === 'function'
          ? L.resolveEffectiveLicense({ tokenResult: tokRes, leaseResult: leaseRes, onlineState, deviceId })
          : tokRes;
        licenseRes = effective;

        if (!tokRes.valid) {
          if (tokRes.reason === 'unconfigured') {
            el.licenseSummary.textContent = 'Pro & Team unlocked (Beta)';
            el.licenseStatus.textContent = 'Hybrid key verifier ready; beta unlocked.';
          } else {
            el.licenseSummary.textContent = L.PRO_ENFORCED ? 'Free tier (Invalid key)' : 'Pro & Team unlocked (Beta)';
            el.licenseStatus.textContent = `License not active (${tokRes.reason}).`;
          }
          if (el.seatStatus) el.seatStatus.textContent = '';
          if (el.deactivateSeat) el.deactivateSeat.hidden = true;
        } else if (effective.valid) {
          const tierLabel = effective.tier === 'team' ? `Team (${effective.seats || 1} seats)` : 'Pro';
          el.licenseSummary.textContent = effective.beta ? `${tierLabel} unlocked (Beta)` : `${tierLabel} active`;
          el.licenseStatus.textContent = effective.email ? `Licensed to ${effective.email}` : 'License verified.';
          if (el.upgradeBanner) el.upgradeBanner.hidden = true;
          if (el.seatStatus) {
            el.seatStatus.textContent = effective.activeSeats && effective.seatLimit
              ? `Device seat ${effective.activeSeats} of ${effective.seatLimit} active (7-day offline lease).`
              : '7-day offline seat lease active.';
          }
          if (el.deactivateSeat) el.deactivateSeat.hidden = false;
        } else {
          el.licenseSummary.textContent = L.PRO_ENFORCED ? 'Free tier (Verification needed)' : 'Pro & Team unlocked (Beta)';
          const r = effective.reason;
          if (r === 'seat_limit') {
            el.licenseStatus.textContent = `Seat limit reached (${effective.activeSeats}/${effective.seatLimit}). Deactivate another device first.`;
          } else if (r === 'revoked') {
            el.licenseStatus.textContent = 'License was refunded or cancelled.';
          } else if (r === 'lease_expired') {
            el.licenseStatus.textContent = '7-day offline lease expired. Connect to internet & click Activate.';
          } else {
            el.licenseStatus.textContent = 'Click Activate while online to register this device seat.';
          }
          if (el.seatStatus) el.seatStatus.textContent = '';
          if (el.deactivateSeat) el.deactivateSeat.hidden = false;
        }
      }
      renderProLocks();
      if (state && L && typeof L.sanitizeForTier === 'function') {
        const sanitized = L.sanitizeForTier(state, licenseRes);
        const changed =
          sanitized !== state &&
          (sanitized.qrUrl !== state.qrUrl ||
            sanitized.logo !== state.logo ||
            sanitized.top.fill !== state.top.fill ||
            sanitized.bottom.fill !== state.bottom.fill);
        if (changed) {
          state = sanitized;
          fillForm();
          syncTemplateUi();
          await loadLogoBitmap();
          previewVer += 1;
          if (persistOnDowngrade) save(true);
        }
      }
    };
    await refresh(saved, false);

    // Silent background re-check if lease is missing or older than 24h
    if (saved && typeof L.verifyOnline === 'function') {
      const tokRes = await L.verifyToken(saved);
      if (tokRes.valid) {
        const devId = await L.getOrCreateDeviceId(chrome.storage.local);
        const got = await chrome.storage.local.get(L.LEASE_KEY);
        const leaseRes = await L.verifyLease(got[L.LEASE_KEY], tokRes.jti || '', devId);
        if (!leaseRes.valid || Date.now() - leaseRes.checkedAt >= (L.LEASE_RECHECK_MS || 86400000)) {
          L.verifyOnline({ token: saved, deviceId: devId }).then(async (out) => {
            if (!out || out.networkError) return;
            if (out.valid) {
              const updates = {
                [L.LEASE_KEY]: out.leaseToken,
                [L.ONLINE_STATUS_KEY]: { status: 'active', checkedAt: Date.now(), activeSeats: out.activeSeats, seatLimit: out.seatLimit },
              };
              if (out.refreshedToken && out.refreshedToken !== saved) {
                updates[L.STORAGE_KEY] = out.refreshedToken;
                if (el.licenseKey) el.licenseKey.value = out.refreshedToken;
              }
              await chrome.storage.local.set(updates);
              await refresh(out.refreshedToken || saved, true);
            } else {
              await chrome.storage.local.set({
                [L.LEASE_KEY]: '',
                [L.ONLINE_STATUS_KEY]: { status: out.reason || 'revoked', checkedAt: Date.now(), activeSeats: out.activeSeats, seatLimit: out.seatLimit },
              });
              await refresh(saved, true);
            }
          }).catch(() => {});
        }
      }
    }

    if (el.activateLicense) {
      el.activateLicense.addEventListener('click', async () => {
        const token = (el.licenseKey.value || '').trim();
        if (!token) {
          await chrome.storage.local.set({ [L.STORAGE_KEY]: '', [L.LEASE_KEY]: '', [L.ONLINE_STATUS_KEY]: null });
          await refresh('', true);
          return;
        }
        const tokRes = await L.verifyToken(token);
        if (!tokRes.valid) {
          await chrome.storage.local.set({ [L.STORAGE_KEY]: token, [L.LEASE_KEY]: '', [L.ONLINE_STATUS_KEY]: null });
          await refresh(token, true);
          return;
        }
        el.activateLicense.disabled = true;
        const origLabel = el.activateLicense.textContent;
        el.activateLicense.textContent = 'Checking...';
        try {
          const deviceId = typeof L.getOrCreateDeviceId === 'function'
            ? await L.getOrCreateDeviceId(chrome.storage.local)
            : '';
          const out = typeof L.verifyOnline === 'function'
            ? await L.verifyOnline({ token, deviceId })
            : { ok: false, networkError: true };
          if (out.valid) {
            const finalTok = out.refreshedToken || token;
            if (out.refreshedToken && el.licenseKey) el.licenseKey.value = finalTok;
            await chrome.storage.local.set({
              [L.STORAGE_KEY]: finalTok,
              [L.LEASE_KEY]: out.leaseToken,
              [L.ONLINE_STATUS_KEY]: { status: 'active', checkedAt: Date.now(), activeSeats: out.activeSeats, seatLimit: out.seatLimit },
            });
            await refresh(finalTok, true);
            status(`Activated (${out.activeSeats}/${out.seatLimit} device seats).`);
          } else if (!out.networkError) {
            await chrome.storage.local.set({
              [L.STORAGE_KEY]: token,
              [L.LEASE_KEY]: '',
              [L.ONLINE_STATUS_KEY]: { status: out.reason || 'revoked', checkedAt: Date.now(), activeSeats: out.activeSeats, seatLimit: out.seatLimit },
            });
            await refresh(token, true);
            status(out.reason === 'seat_limit' ? 'Seat limit reached on another device.' : 'License revoked or invalid.', true);
          } else {
            await chrome.storage.local.set({ [L.STORAGE_KEY]: token, [L.LEASE_KEY]: '', [L.ONLINE_STATUS_KEY]: { status: 'verify_required', checkedAt: Date.now() } });
            await refresh(token, true);
            status('Connect once to register this device seat.', true);
          }
        } finally {
          el.activateLicense.disabled = false;
          el.activateLicense.textContent = origLabel;
        }
      });
    }

    if (el.deactivateSeat) {
      el.deactivateSeat.addEventListener('click', async () => {
        const token = (el.licenseKey.value || '').trim();
        const deviceId = (await chrome.storage.local.get(L.DEVICE_ID_KEY))[L.DEVICE_ID_KEY] || '';
        if (token && deviceId && typeof L.deactivateOnline === 'function') {
          await L.deactivateOnline({ token, deviceId });
        }
        if (el.licenseKey) el.licenseKey.value = '';
        await chrome.storage.local.set({ [L.STORAGE_KEY]: '', [L.LEASE_KEY]: '', [L.ONLINE_STATUS_KEY]: null });
        await refresh('', true);
        status('Device seat released.');
      });
    }
  }

  async function init() {
    const saved = (await chrome.storage.local.get(KEY))[KEY];
    state = R.normalize(saved || R.DEFAULTS);
    state.logo = saved && typeof saved.logo === 'string' && SAFE_IMAGE_DATA_URL.test(saved.logo) ? saved.logo : null;
    fillForm();
    wireTemplates();
    wireSupport();
    if (el.tabBtnLook) el.tabBtnLook.addEventListener('click', () => switchTab('look'));
    if (el.tabBtnText) el.tabBtnText.addEventListener('click', () => switchTab('text'));
    if (el.tabBtnKit) el.tabBtnKit.addEventListener('click', () => switchTab('kit'));
    if (el.upgradeKeyBtn) {
      el.upgradeKeyBtn.addEventListener('click', () => {
        if (el.upgradeBanner) el.upgradeBanner.hidden = true;
        switchTab('kit');
        if (el.licenseDetails) el.licenseDetails.open = true;
        if (el.licenseKey) el.licenseKey.focus();
      });
    }
    if (el.dismissBanner) {
      el.dismissBanner.addEventListener('click', () => {
        if (el.upgradeBanner) el.upgradeBanner.hidden = true;
      });
    }
    await wireProfilesAndKits();
    await wireLicense();
    if (L && typeof L.sanitizeForTier === 'function') {
      const sanitized = L.sanitizeForTier(state, licenseRes);
      if (sanitized !== state) {
        state = sanitized;
        fillForm();
      }
    }
    await loadLogoBitmap();
    if (!saved) chrome.storage.local.set({ [KEY]: state });

    const onChange = (e) => {
      const tgt = e && e.target;
      if ((tgt === el.qrUrl && tgt.value.trim() || tgt === el.qrPos) && !hasPro('qr')) {
        if (tgt === el.qrUrl) tgt.value = state.qrUrl || '';
        if (tgt === el.qrPos) tgt.value = state.qrPos || 'bottom-right';
        promptUpgrade(tgt === el.qrPos ? 'QR position' : 'QR badge');
        return;
      }
      if ((tgt === el.top.fill || tgt === el.bottom.fill) && tgt.value === 'liquid' && !hasPro('liquid_fill')) {
        tgt.value = tgt === el.top.fill ? state.top.fill : state.bottom.fill;
        promptUpgrade('Liquid Glass surface');
        return;
      }
      readForm();
      syncTemplateUi();
      previewVer += 1;
      save(e && e.type === 'change');
    };
    const simple = ['enabled', 'color', 'textColor', 'accent', 'opacity', 'unmirror', 'qrUrl', 'qrPos'];
    for (const k of simple) {
      el[k].addEventListener('input', onChange);
      el[k].addEventListener('change', onChange);
    }
    el.guides.addEventListener('change', () => { previewVer += 1; });
    const barControls = [
      'enabled', 'items', 'mode', 'rate', 'x', 'y', 'w', 'h',
      'shape', 'fill', 'font', 'weight', 'tracking', 'uppercase', 'shadow', 'divider',
    ];
    for (const name of BARS) {
      for (const k of barControls) {
        el[name][k].addEventListener('input', onChange);
        el[name][k].addEventListener('change', onChange);
      }
    }

    el.pickLogo.addEventListener('click', () => {
      if (!hasPro('logo')) { promptUpgrade('Custom logo'); return; }
      el.logoFile.click();
    });
    el.logoFile.addEventListener('change', () => {
      const f = el.logoFile.files && el.logoFile.files[0];
      if (f) importLogo(f).catch((e) => console.warn('logo import failed', e));
      el.logoFile.value = '';
    });
    el.clearLogo.addEventListener('click', async () => {
      state.logo = null;
      showLogo();
      await loadLogoBitmap();
      previewVer += 1;
      save(true);
    });
    window.addEventListener('pagehide', flushSave);
    // Reflect toggles made with the keyboard shortcut while the popup is open.
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[KEY] || !changes[KEY].newValue) return;
      const nv = changes[KEY].newValue;
      if (!!nv.enabled !== state.enabled) {
        state.enabled = !!nv.enabled;
        el.enabled.checked = state.enabled;
        el.stateLabel.textContent = state.enabled ? 'On' : 'Off';
        previewVer += 1;
      }
    });
    requestAnimationFrame(loop);
  }

  init();
})();
