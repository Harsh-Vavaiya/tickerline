/*
 * Offline Ed25519 Pro license verifier.
 *
 * Keeps Tickerline's "zero network requests" privacy guarantee intact: license
 * tokens issued at checkout (TL1.<payload>.<sig>) are verified locally using
 * Web Crypto Ed25519 public-key cryptography.
 *
 * Set PRO_ENFORCED = true and paste your SPKI public key + CHECKOUT_URL once
 * your store/checkout is live. While PRO_ENFORCED is false, all features stay
 * unlocked for beta users.
 */
(function (root) {
  'use strict';

  const PRO_ENFORCED = false;
  const CHECKOUT_URL = '';
  const PUBLIC_KEY_SPKI_B64 = 'MCowBQYDK2VwAyEAP2e7B5meeBs9afg2gdzVCZ2mOccBf3AnJdnH6Xbj2y0=';
  const STORAGE_KEY = 'meetStripLicense';
  const MAX_TOKEN_LEN = 4096;
  const ED25519_SIG_BYTES = 64;
  const FREE_TEMPLATES = Object.freeze(['keynote', 'studio', 'minimal', 'broadcast']);
  const PRO_FEATURES = Object.freeze([
    'pro_templates',
    'liquid_fill',
    'logo',
    'qr',
    'profiles',
    'brand_kit',
  ]);

  function b64UrlToBytes(str) {
    const pad = '='.repeat((4 - (str.length % 4)) % 4);
    const b64 = (str + pad).replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function importPublicKey(spkiB64) {
    const subtle = root.crypto && root.crypto.subtle;
    if (!subtle) throw new Error('Web Crypto unavailable');
    return subtle.importKey('spki', b64ToBytes(spkiB64), { name: 'Ed25519' }, false, ['verify']);
  }

  async function verifyToken(token, nowMs = Date.now(), publicKeyB64 = PUBLIC_KEY_SPKI_B64) {
    const raw = String(token || '').trim();
    if (!raw) return { valid: false, reason: 'empty' };
    if (raw.length > MAX_TOKEN_LEN) return { valid: false, reason: 'format' };
    if (!publicKeyB64) return { valid: false, reason: 'unconfigured' };
    const parts = raw.split('.');
    if (parts.length !== 3 || parts[0] !== 'TL1') return { valid: false, reason: 'format' };

    try {
      const payloadBytes = b64UrlToBytes(parts[1]);
      const sigBytes = b64UrlToBytes(parts[2]);
      if (sigBytes.length !== ED25519_SIG_BYTES) return { valid: false, reason: 'format' };
      const key = await importPublicKey(publicKeyB64);
      const ok = await root.crypto.subtle.verify('Ed25519', key, sigBytes, payloadBytes);
      if (!ok) return { valid: false, reason: 'signature' };

      const payload = JSON.parse(new TextDecoder().decode(payloadBytes));
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return { valid: false, reason: 'invalid' };
      }
      if (payload.tier != null && payload.tier !== 'pro' && payload.tier !== 'team') {
        return { valid: false, reason: 'invalid' };
      }
      const tier = payload.tier === 'team' ? 'team' : 'pro';
      let exp = null;
      if (payload.exp != null) {
        if (typeof payload.exp === 'boolean' || payload.exp === '') {
          return { valid: false, reason: 'invalid' };
        }
        exp = Number(payload.exp);
        if (!Number.isFinite(exp) || exp < 0) return { valid: false, reason: 'invalid' };
        if (exp < nowMs) return { valid: false, reason: 'expired', payload };
      }
      const rawSeats = Number(payload.seats);
      const seats = tier === 'team' && Number.isFinite(rawSeats)
        ? Math.max(1, Math.min(1000, Math.floor(rawSeats)))
        : 1;
      return {
        valid: true,
        tier,
        email: typeof payload.email === 'string' ? payload.email : '',
        seats,
        exp,
      };
    } catch (e) {
      return { valid: false, reason: 'invalid' };
    }
  }

  function isProActive(result, enforce = PRO_ENFORCED) {
    return !enforce || !!(result && result.valid);
  }

  function tierFor(result, enforce = PRO_ENFORCED) {
    if (!enforce) return 'team';
    if (!result || !result.valid) return 'free';
    return result.tier === 'team' ? 'team' : 'pro';
  }

  function canUse(feature, result, enforce = PRO_ENFORCED) {
    const tier = tierFor(result, enforce);
    if (tier === 'team') return true;
    if (tier === 'pro') return feature !== 'team_seats';
    return !PRO_FEATURES.includes(feature) && feature !== 'team_seats';
  }

  function canUseTemplate(id, result, enforce = PRO_ENFORCED) {
    return tierFor(result, enforce) !== 'free' || FREE_TEMPLATES.includes(id);
  }

  function sanitizeBarForFree(bar) {
    if (!bar || typeof bar !== 'object') return bar;
    return bar.fill === 'liquid' ? Object.assign({}, bar, { fill: 'glass' }) : Object.assign({}, bar);
  }

  // Enforces tier boundaries on raw configs (storage tampering, expired keys, imported kits).
  function sanitizeForTier(cfg, result, enforce = PRO_ENFORCED) {
    if (!cfg || typeof cfg !== 'object') return cfg;
    if (tierFor(result, enforce) !== 'free') return cfg;
    const out = Object.assign({}, cfg, { qrUrl: '', logo: null });
    if (out.top) out.top = sanitizeBarForFree(out.top);
    if (out.bottom) out.bottom = sanitizeBarForFree(out.bottom);
    return out;
  }

  const api = Object.freeze({
    PRO_ENFORCED,
    CHECKOUT_URL,
    PUBLIC_KEY_SPKI_B64,
    STORAGE_KEY,
    FREE_TEMPLATES,
    PRO_FEATURES,
    verifyToken,
    isProActive,
    tierFor,
    canUse,
    canUseTemplate,
    sanitizeForTier,
  });
  try {
    Object.defineProperty(root, 'MeetStripLicense', { value: api, configurable: true });
  } catch (e) {
    root.MeetStripLicense = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
