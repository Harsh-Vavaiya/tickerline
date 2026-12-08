/*
 * Cryptographic and input-sanitization helpers for Tickerline Billing Worker.
 * Works natively on Cloudflare Workers and Node 20+ Web Crypto with zero external deps.
 */

const WEBHOOK_TOLERANCE_SEC = 300;
const textEncoder = new TextEncoder();

export function b64ToBytes(b64) {
  const clean = String(b64 || '').trim();
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToB64Url(bytes) {
  const arr = ArrayBuffer.isView(bytes) ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function constantTimeEqualBytes(a, b) {
  if (!ArrayBuffer.isView(a) || !ArrayBuffer.isView(b)) return false;
  if (a.byteLength !== b.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function emailsMatch(a, b) {
  const na = normalizeEmail(a);
  const nb = normalizeEmail(b);
  if (!na || !nb) return false;
  return constantTimeEqualBytes(textEncoder.encode(na), textEncoder.encode(nb));
}

export function headerGet(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') return headers.get(name) || '';
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) return Array.isArray(v) ? v[0] || '' : String(v || '');
  }
  return '';
}

/**
 * Verifies a Dodo Payments Standard Webhooks signature (`webhook-id`,
 * `webhook-timestamp`, `webhook-signature`) and timestamp replay window.
 */
export async function verifyStandardWebhook(rawBody, headers, secret, nowSec = Math.floor(Date.now() / 1000)) {
  if (typeof rawBody !== 'string' || !rawBody) {
    return { ok: false, reason: 'empty_body' };
  }
  if (!secret || typeof secret !== 'string') {
    return { ok: false, reason: 'missing_secret' };
  }

  const webhookId = headerGet(headers, 'webhook-id').trim();
  const webhookTimestamp = headerGet(headers, 'webhook-timestamp').trim();
  const webhookSignature = headerGet(headers, 'webhook-signature').trim();
  if (!webhookId || !webhookTimestamp || !webhookSignature) {
    return { ok: false, reason: 'missing_headers' };
  }

  const ts = Number(webhookTimestamp);
  if (!Number.isInteger(ts) || Math.abs(nowSec - ts) > WEBHOOK_TOLERANCE_SEC) {
    return { ok: false, reason: 'timestamp_out_of_window' };
  }

  let secretBytes;
  try {
    const rawSecret = secret.startsWith('whsec_') ? secret.slice(6) : secret;
    secretBytes = b64ToBytes(rawSecret);
  } catch (e) {
    return { ok: false, reason: 'invalid_secret' };
  }
  if (secretBytes.length < 16) return { ok: false, reason: 'invalid_secret' };

  const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody}`;
  const cryptoKey = await globalThis.crypto.subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const expectedSig = new Uint8Array(
    await globalThis.crypto.subtle.sign('HMAC', cryptoKey, textEncoder.encode(signedContent)),
  );

  let matched = false;
  for (const part of webhookSignature.split(/\s+/)) {
    const comma = part.indexOf(',');
    if (comma <= 0) continue;
    const version = part.slice(0, comma);
    const sigB64 = part.slice(comma + 1);
    if (version !== 'v1' || !sigB64) continue;
    try {
      const candidate = b64ToBytes(sigB64);
      if (constantTimeEqualBytes(expectedSig, candidate)) matched = true;
    } catch (e) {}
  }

  return matched ? { ok: true, webhookId, ts } : { ok: false, reason: 'bad_signature' };
}

/**
 * Signs an offline Tickerline `TL1.<payload>.<sig>` token using Ed25519 PKCS8 private key.
 */
export async function signLicenseToken(opts, privKeyPkcs8B64) {
  if (!privKeyPkcs8B64) throw new Error('TL_PRIV_KEY missing');
  const tier = opts.tier === 'team' ? 'team' : 'pro';
  const seats = tier === 'team' ? Math.max(1, Math.min(1000, Math.floor(Number(opts.seats) || 1))) : 1;
  const email = normalizeEmail(opts.email);
  const iat = Number.isFinite(Number(opts.iat)) ? Math.floor(Number(opts.iat)) : Date.now();
  const exp = opts.exp == null ? null : Math.floor(Number(opts.exp));
  const payloadObj = {
    v: 1,
    jti: String(opts.jti || ''),
    tier,
    seats,
    email,
    iat,
    exp,
  };
  const payloadBytes = textEncoder.encode(JSON.stringify(payloadObj));
  const key = await globalThis.crypto.subtle.importKey(
    'pkcs8',
    b64ToBytes(privKeyPkcs8B64),
    { name: 'Ed25519' },
    false,
    ['sign'],
  );
  const sig = await globalThis.crypto.subtle.sign('Ed25519', key, payloadBytes);
  return `TL1.${bytesToB64Url(payloadBytes)}.${bytesToB64Url(new Uint8Array(sig))}`;
}

export function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
