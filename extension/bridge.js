/*
 * Runs in the extension's isolated world on Meet.
 * Reads the saved strip config and hands it to inject.js (Meet's world) via postMessage.
 * The logo travels as a Blob so the page never has to load a data: URL.
 *
 * Drawing - both the outgoing track and the self-view overlay - happens in inject.js.
 * This file only moves settings across the world boundary.
 */
(() => {
  'use strict';
  const KEY = 'meetStripCfg';
  const L = typeof MeetStripLicense !== 'undefined' ? MeetStripLicense : null;
  const LICENSE_KEY = (L && L.STORAGE_KEY) || 'meetStripLicense';
  const LEASE_KEY = (L && L.LEASE_KEY) || 'meetStripLicenseLease';
  const DEVICE_ID_KEY = (L && L.DEVICE_ID_KEY) || 'meetStripDeviceId';
  const ONLINE_STATUS_KEY = (L && L.ONLINE_STATUS_KEY) || 'meetStripLicenseOnline';
  const SAFE_IMAGE_DATA_URL = /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);base64,/i;

  function dataUrlToBlob(url) {
    const comma = url.indexOf(',');
    const head = url.slice(0, comma);
    const mime = (head.match(/^data:([^;,]+)/) || [])[1] || 'image/png';
    const bin = atob(url.slice(comma + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  let lastLogoUrl = null;
  let lastLogoBlob = null;
  let lastLogoKey = 0;
  let lastLicSig = null;
  let lastLicenseRes = null;

  function logoFor(logo) {
    if (typeof logo !== 'string' || !SAFE_IMAGE_DATA_URL.test(logo)) {
      lastLogoUrl = null;
      lastLogoBlob = null;
      return { logoBlob: null, logoKey: 0 };
    }
    if (logo === lastLogoUrl) {
      return { logoBlob: lastLogoBlob, logoKey: lastLogoKey };
    }
    let blob = null;
    try {
      blob = dataUrlToBlob(logo);
    } catch (e) {}
    lastLogoUrl = logo;
    lastLogoBlob = blob;
    lastLogoKey = blob ? lastLogoKey + 1 : 0;
    return { logoBlob: blob, logoKey: lastLogoKey };
  }

  async function resolveLicense(all) {
    if (!L) return null;
    const raw = typeof all[LICENSE_KEY] === 'string' ? all[LICENSE_KEY].trim() : '';
    const leaseRaw = typeof all[LEASE_KEY] === 'string' ? all[LEASE_KEY].trim() : '';
    const deviceId = typeof all[DEVICE_ID_KEY] === 'string' ? all[DEVICE_ID_KEY].trim() : '';
    const onlineState = all[ONLINE_STATUS_KEY] || null;
    const sig = `${raw}|${leaseRaw}|${deviceId}|${onlineState ? `${onlineState.status}:${onlineState.checkedAt}` : ''}`;
    if (!raw) {
      lastLicSig = '';
      lastLicenseRes = null;
      return null;
    }
    if (sig === lastLicSig && lastLicenseRes) return lastLicenseRes;
    lastLicSig = sig;
    try {
      const tokRes = await L.verifyToken(raw);
      const leaseRes = typeof L.verifyLease === 'function'
        ? await L.verifyLease(leaseRaw, tokRes.jti || '', deviceId)
        : null;
      lastLicenseRes = typeof L.resolveEffectiveLicense === 'function'
        ? L.resolveEffectiveLicense({ tokenResult: tokRes, leaseResult: leaseRes, onlineState, deviceId })
        : tokRes;
    } catch (e) {
      lastLicenseRes = { valid: false, reason: 'invalid' };
    }
    return lastLicenseRes;
  }

  async function send() {
    let all;
    try {
      all = await chrome.storage.local.get(L ? [KEY, LICENSE_KEY, LEASE_KEY, DEVICE_ID_KEY, ONLINE_STATUS_KEY] : KEY);
    } catch (e) {
      return; // extension reloaded while the tab stayed open
    }
    const saved = all && all[KEY];
    const lic = L ? await resolveLicense(all || {}) : null;
    const safeCfg = L && saved && typeof L.sanitizeForTier === 'function'
      ? L.sanitizeForTier(saved, lic)
      : saved;
    const { logo, ...cfg } = safeCfg || {};
    const { logoBlob, logoKey } = logoFor(logo);
    window.postMessage({ __meetStrip: 'cfg', cfg, logoBlob, logoKey }, location.origin);
  }

  window.addEventListener('message', (e) => {
    if (e.origin === location.origin && e.data && e.data.__meetStrip === 'ready') send();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes[KEY] || changes[LICENSE_KEY] || changes[LEASE_KEY] || changes[ONLINE_STATUS_KEY])) send();
  });
  send();
})();
