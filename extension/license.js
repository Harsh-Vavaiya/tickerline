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
  const PUBLIC_KEY_SPKI_B64 = '';
  const STORAGE_KEY = 'meetStripLicense';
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
    if (!publicKeyB64) return { valid: false, reason: 'unconfigured' };
    const parts = raw.split('.');
    if (parts.length !== 3 || parts[0] !== 'TL1') return { valid: false, reason: 'format' };

    try {
      const payloadBytes = b64UrlToBytes(parts[1]);
      const sigBytes = b64UrlToBytes(parts[2]);
      const key = await importPublicKey(publicKeyB64);
      const ok = await root.crypto.subtle.verify('Ed25519', key, sigBytes, payloadBytes);
      if (!ok) return { valid: false, reason: 'signature' };

      const payload = JSON.parse(new TextDecoder().decode(payloadBytes));
      if (payload.exp != null && Number(payload.exp) < nowMs) {
        return { valid: false, reason: 'expired', payload };
      }
      return {
        valid: true,
        tier: payload.tier || 'pro',
        email: payload.email || '',
        seats: payload.seats || 1,
        exp: payload.exp ?? null,
      };
    } catch (e) {
      return { valid: false, reason: 'invalid' };
    }
  }

  function isProActive(result) {
    return !PRO_ENFORCED || !!(result && result.valid);
  }

  function tierFor(result) {
    if (!PRO_ENFORCED) return 'team';
    if (!result || !result.valid) return 'free';
    return result.tier === 'team' ? 'team' : 'pro';
  }

  function canUse(feature, result) {
    const tier = tierFor(result);
    if (tier === 'team') return true;
    if (tier === 'pro') return feature !== 'team_seats';
    return !PRO_FEATURES.includes(feature) && feature !== 'team_seats';
  }

  function canUseTemplate(id, result) {
    return tierFor(result) !== 'free' || FREE_TEMPLATES.includes(id);
  }

  const api = {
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
  };
  try {
    Object.defineProperty(root, 'MeetStripLicense', { value: api, configurable: true });
  } catch (e) {
    root.MeetStripLicense = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
