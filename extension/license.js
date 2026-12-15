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

  const PRO_ENFORCED = true;
  const CHECKOUT_URL = 'https://tickerline-billing.tickerline.workers.dev/';
  const VERIFY_URL = 'https://tickerline-billing.tickerline.workers.dev';
  const PUBLIC_KEY_SPKI_B64 = 'MCowBQYDK2VwAyEAP2e7B5meeBs9afg2gdzVCZ2mOccBf3AnJdnH6Xbj2y0=';
  const STORAGE_KEY = 'meetStripLicense';
  const LEASE_KEY = 'meetStripLicenseLease';
  const DEVICE_ID_KEY = 'meetStripDeviceId';
  const ONLINE_STATUS_KEY = 'meetStripLicenseOnline';
  const LEASE_RECHECK_MS = 24 * 60 * 60 * 1000;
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
      const out = {
        valid: true,
        tier,
        email: typeof payload.email === 'string' ? payload.email : '',
        seats,
        exp,
      };
      if (typeof payload.jti === 'string' && payload.jti) out.jti = payload.jti;
      return out;
    } catch (e) {
      return { valid: false, reason: 'invalid' };
    }
  }

  async function verifyLease(leaseToken, expectedJti = '', expectedDeviceId = '', nowMs = Date.now(), publicKeyB64 = PUBLIC_KEY_SPKI_B64) {
    const raw = String(leaseToken || '').trim();
    if (!raw) return { valid: false, reason: 'empty' };
    if (raw.length > MAX_TOKEN_LEN || !publicKeyB64) return { valid: false, reason: raw.length > MAX_TOKEN_LEN ? 'format' : 'unconfigured' };
    const parts = raw.split('.');
    if (parts.length !== 3 || parts[0] !== 'TL2') return { valid: false, reason: 'format' };
    try {
      const payloadBytes = b64UrlToBytes(parts[1]);
      const sigBytes = b64UrlToBytes(parts[2]);
      if (sigBytes.length !== ED25519_SIG_BYTES) return { valid: false, reason: 'format' };
      const key = await importPublicKey(publicKeyB64);
      const ok = await root.crypto.subtle.verify('Ed25519', key, sigBytes, payloadBytes);
      if (!ok) return { valid: false, reason: 'signature' };
      const payload = JSON.parse(new TextDecoder().decode(payloadBytes));
      if (!payload || typeof payload !== 'object' || payload.kind !== 'lease') return { valid: false, reason: 'invalid' };
      if (expectedJti && String(payload.jti || '') !== String(expectedJti)) return { valid: false, reason: 'mismatch' };
      if (expectedDeviceId && String(payload.deviceId || '') !== String(expectedDeviceId)) return { valid: false, reason: 'device_mismatch' };
      const leaseUntil = Number(payload.leaseUntil);
      const checkedAt = Number(payload.checkedAt) || 0;
      if (!Number.isFinite(leaseUntil) || leaseUntil <= 0) return { valid: false, reason: 'invalid' };
      if (leaseUntil < nowMs) return { valid: false, reason: 'expired', payload };
      return {
        valid: true,
        jti: String(payload.jti || ''),
        deviceId: String(payload.deviceId || ''),
        checkedAt,
        leaseUntil,
        activeSeats: Math.max(1, Number(payload.activeSeats) || 1),
        seatLimit: Math.max(1, Number(payload.seatLimit) || 1),
      };
    } catch (e) {
      return { valid: false, reason: 'invalid' };
    }
  }

  function resolveEffectiveLicense({ tokenResult, leaseResult = null, onlineState = null, deviceId = '', enforce = PRO_ENFORCED }) {
    if (!enforce) {
      return {
        valid: true,
        beta: true,
        tier: tokenResult && tokenResult.valid ? tokenResult.tier : 'team',
        email: (tokenResult && tokenResult.email) || '',
        seats: (tokenResult && tokenResult.seats) || 10,
      };
    }
    if (!tokenResult || !tokenResult.valid) {
      return { valid: false, reason: (tokenResult && tokenResult.reason) || 'empty' };
    }
    if (onlineState && (onlineState.status === 'revoked' || onlineState.status === 'seat_limit')) {
      return {
        valid: false,
        reason: onlineState.status,
        activeSeats: onlineState.activeSeats,
        seatLimit: onlineState.seatLimit,
      };
    }
    if (
      leaseResult &&
      leaseResult.valid &&
      (!tokenResult.jti || leaseResult.jti === tokenResult.jti) &&
      (!deviceId || leaseResult.deviceId === deviceId)
    ) {
      return {
        valid: true,
        tier: tokenResult.tier,
        email: tokenResult.email,
        seats: tokenResult.seats,
        exp: tokenResult.exp,
        ...(tokenResult.jti ? { jti: tokenResult.jti } : {}),
        activeSeats: leaseResult.activeSeats,
        seatLimit: leaseResult.seatLimit,
        checkedAt: leaseResult.checkedAt,
        leaseUntil: leaseResult.leaseUntil,
      };
    }
    return {
      valid: false,
      reason: leaseResult && leaseResult.reason === 'expired' ? 'lease_expired' : 'verify_required',
      email: tokenResult.email,
      tier: tokenResult.tier,
    };
  }

  async function getOrCreateDeviceId(storageLocal) {
    if (!storageLocal) return '';
    try {
      const got = await storageLocal.get(DEVICE_ID_KEY);
      const existing = got && typeof got[DEVICE_ID_KEY] === 'string' ? got[DEVICE_ID_KEY].trim() : '';
      if (/^[a-zA-Z0-9_-]{8,80}$/.test(existing)) return existing;
      const bytes = new Uint8Array(12);
      root.crypto.getRandomValues(bytes);
      let id = 'tl_';
      for (const b of bytes) id += b.toString(16).padStart(2, '0');
      await storageLocal.set({ [DEVICE_ID_KEY]: id });
      return id;
    } catch (e) {
      return '';
    }
  }

  async function verifyOnline({ token, deviceId, verifyUrl = VERIFY_URL, fetchImpl = root.fetch, nowMs = Date.now(), publicKeyB64 = PUBLIC_KEY_SPKI_B64 }) {
    if (!verifyUrl || typeof fetchImpl !== 'function') {
      return { ok: false, networkError: true, reason: 'unavailable' };
    }
    try {
      const res = await fetchImpl(`${verifyUrl.replace(/\/+$/, '')}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, deviceId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data || !data.valid) {
        return {
          ok: true,
          valid: false,
          reason: (data && data.reason) || 'invalid',
          activeSeats: data && data.activeSeats,
          seatLimit: data && data.seatLimit,
        };
      }
      const effectiveTok = data.refreshedToken || token;
      const tokRes = await verifyToken(effectiveTok, nowMs, publicKeyB64);
      const leaseRes = await verifyLease(data.leaseToken || '', tokRes.jti || '', deviceId, nowMs, publicKeyB64);
      if (!tokRes.valid || !leaseRes.valid) {
        return { ok: true, valid: false, reason: 'invalid_lease' };
      }
      return {
        ok: true,
        valid: true,
        token: effectiveTok,
        refreshedToken: data.refreshedToken || '',
        leaseToken: data.leaseToken,
        activeSeats: data.activeSeats,
        seatLimit: data.seatLimit,
        leaseUntil: data.leaseUntil,
      };
    } catch (e) {
      return { ok: false, networkError: true, reason: 'network' };
    }
  }

  async function deactivateOnline({ token, deviceId, verifyUrl = VERIFY_URL, fetchImpl = root.fetch }) {
    if (!verifyUrl || typeof fetchImpl !== 'function') return { ok: false };
    try {
      const res = await fetchImpl(`${verifyUrl.replace(/\/+$/, '')}/deactivate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, deviceId }),
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok && !!data.deactivated, ...data };
    } catch (e) {
      return { ok: false };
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
    if (tierFor(result, enforce) !== 'free') {
      return cfg.watermark ? Object.assign({}, cfg, { watermark: false }) : cfg;
    }
    const out = Object.assign({}, cfg, { qrUrl: '', logo: null, watermark: true });
    if (out.top) out.top = sanitizeBarForFree(out.top);
    if (out.bottom) out.bottom = sanitizeBarForFree(out.bottom);
    return out;
  }

  const api = Object.freeze({
    PRO_ENFORCED,
    CHECKOUT_URL,
    VERIFY_URL,
    PUBLIC_KEY_SPKI_B64,
    STORAGE_KEY,
    LEASE_KEY,
    DEVICE_ID_KEY,
    ONLINE_STATUS_KEY,
    LEASE_RECHECK_MS,
    FREE_TEMPLATES,
    PRO_FEATURES,
    verifyToken,
    verifyLease,
    resolveEffectiveLicense,
    getOrCreateDeviceId,
    verifyOnline,
    deactivateOnline,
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
