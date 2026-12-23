/*
 * Tickerline Billing Worker (Cloudflare Workers + Dodo Payments).
 *
 * Security model:
 * - Verifies Dodo Standard Webhooks (HMAC-SHA256 + 300s replay window + KV dedup).
 * - Maps product_id -> tier/seats/duration strictly from server PRODUCT_MAP_JSON.
 * - Never trusts redirect query parameters; /claim checks KV or calls Dodo API
 *   server-to-server with DODO_API_KEY AND verifies buyer email + IP rate limit.
 * - Revokes orders/subscriptions on refund, dispute, cancellation, or failure.
 * - Signs offline Ed25519 TL1.<payload>.<sig> tokens using secret TL_PRIV_KEY.
 */

import { bytesToB64Url, constantTimeEqualBytes, emailsMatch, escHtml, normalizeEmail, signLeaseToken, signLicenseToken, verifySignedToken, verifyStandardWebhook } from './security.js';

const DEFAULT_PUB_KEY_SPKI_B64 = 'MCowBQYDK2VwAyEAP2e7B5meeBs9afg2gdzVCZ2mOccBf3AnJdnH6Xbj2y0=';

const MAX_WEBHOOK_BYTES = 64 * 1024;
const MAX_CLAIM_FAILURES = 10;
const RATE_WINDOW_SEC = 600;
const ORDER_TTL_SEC = 60 * 60 * 24 * 400; // 400 days
const WEBHOOK_DEDUP_TTL_SEC = 60 * 60 * 24;
const GRACE_DAYS = 3;
const FAILURE_STATUSES = new Set(['failed', 'cancelled', 'canceled', 'requires_payment_method', 'expired']);

const BASE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

const HTML_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'self' https://*.dodopayments.com https://test.checkout.dodopayments.com https://checkout.dodopayments.com; frame-ancestors 'none'; base-uri 'none'";

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders },
  });
}

function corsJson(data, status = 200) {
  return json(data, status, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
}

const PREFILL_COOKIE = 'tl_prefill';
const WAITLIST_PLANS = new Set(['pro_monthly', 'pro_annual', 'pro_lifetime', 'team']);
const WAITLIST_LABELS = {
  pro_monthly: 'Pro Monthly ($6 / mo)',
  pro_annual: 'Pro Annual ($39 / yr)',
  pro_lifetime: 'Pro Lifetime ($49 once)',
  team: 'Team · 10 seats ($39 / mo)',
};

function isValidEmail(email) {
  return typeof email === 'string' && email.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function isWaitlistMode(env) {
  return String((env && env.WAITLIST_MODE) || '').toLowerCase() === 'true';
}

function planToSlug(plan) {
  if (!plan) return 'pro_annual';
  if (plan.tier === 'team') return 'team';
  if (plan.days == null) return 'pro_lifetime';
  return plan.days <= 45 ? 'pro_monthly' : 'pro_annual';
}
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function cleanStr(val, maxLen) {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
}

function sanitizeProfile(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const srcCust = raw.customer && typeof raw.customer === 'object' ? raw.customer : raw;
  const srcAddr =
    (raw.billing_address && typeof raw.billing_address === 'object' && raw.billing_address) ||
    (raw.billing && typeof raw.billing === 'object' && raw.billing) ||
    raw;

  const customer = {};
  const email = normalizeEmail(cleanStr(srcCust.email, 160));
  if (email && email.includes('@')) customer.email = email;
  const name = cleanStr(srcCust.name, 120);
  if (name) customer.name = name;
  const phone = cleanStr(srcCust.phone_number, 40);
  if (phone) customer.phone_number = phone;

  const addr = {};
  const street = cleanStr(srcAddr.street, 160);
  if (street) addr.street = street;
  const city = cleanStr(srcAddr.city, 80);
  if (city) addr.city = city;
  const state = cleanStr(srcAddr.state, 80);
  if (state) addr.state = state;
  const zipcode = cleanStr(srcAddr.zipcode, 32);
  if (zipcode) addr.zipcode = zipcode;
  const country = cleanStr(srcAddr.country, 2).toUpperCase();
  if (/^[A-Z]{2}$/.test(country)) addr.country = country;

  const hasCustomer = Object.keys(customer).length > 0;
  const hasAddress = Boolean(addr.country && (addr.street || addr.city || addr.state || addr.zipcode));
  if (!hasCustomer && !hasAddress) return null;

  const out = {};
  if (hasCustomer) out.customer = customer;
  if (hasAddress) out.billing_address = addr;
  return out;
}

function encodeProfileCookie(profile) {
  return bytesToB64Url(textEncoder.encode(JSON.stringify(profile)));
}

function decodeProfileCookie(token) {
  if (!token || typeof token !== 'string' || token.length > 2048) return null;
  try {
    const pad = '='.repeat((4 - (token.length % 4)) % 4);
    const b64 = (token + pad).replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return sanitizeProfile(JSON.parse(textDecoder.decode(bytes)));
  } catch (e) {
    return null;
  }
}

function readCookie(headers, name) {
  const raw = headers && typeof headers.get === 'function' ? headers.get('cookie') : '';
  if (!raw) return '';
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return '';
}

function buildPrefillCookie(value, maxAgeSec, isHttps) {
  return `${PREFILL_COOKIE}=${value}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; SameSite=Lax${isHttps ? '; Secure' : ''}`;
}

function safeInlineJson(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

function html(body, status = 200, extraHeaders = {}) {
  return new Response(body, {
    status,
    headers: {
      ...BASE_HEADERS,
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': HTML_CSP,
      ...extraHeaders,
    },
  });
}

function dodoBaseUrl(env) {
  return String(env.DODO_ENV || 'test').toLowerCase() === 'live'
    ? 'https://live.dodopayments.com'
    : 'https://test.dodopayments.com';
}

function parseProductMap(env) {
  try {
    const parsed = JSON.parse(env.PRODUCT_MAP_JSON || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (e) {
    return {};
  }
}

function getPlan(productMap, productId) {
  if (!productId || typeof productId !== 'string') return null;
  const entry = Object.prototype.hasOwnProperty.call(productMap, productId) ? productMap[productId] : null;
  if (!entry || typeof entry !== 'object') return null;
  return {
    productId,
    tier: entry.tier === 'team' ? 'team' : 'pro',
    seats: entry.tier === 'team' ? Math.max(1, Math.min(1000, Math.floor(Number(entry.seats) || 1))) : 1,
    days: entry.days == null ? null : Math.max(1, Math.floor(Number(entry.days))),
    label: String(entry.label || (entry.tier === 'team' ? 'Team' : 'Pro')),
    priceLabel: String(entry.priceLabel || ''),
  };
}

function resolvePlanInput(productMap, productId, planSlug) {
  const direct = getPlan(productMap, productId);
  if (direct) return direct;
  const slug = String(planSlug || '').trim().toLowerCase();
  if (!slug) return null;
  for (const id of Object.keys(productMap)) {
    const p = getPlan(productMap, id);
    if (!p) continue;
    if (slug === 'team' && p.tier === 'team') return p;
    if (slug === 'pro_monthly' && p.tier === 'pro' && p.days && p.days <= 45) return p;
    if (slug === 'pro_annual' && p.tier === 'pro' && p.days && p.days >= 300) return p;
    if (slug === 'pro_lifetime' && p.tier === 'pro' && p.days === null) return p;
  }
  return null;
}

function computeExp(plan, periodEndIso, nowMs) {
  if (periodEndIso) {
    const parsed = Date.parse(periodEndIso);
    if (Number.isFinite(parsed)) return parsed + GRACE_DAYS * 86400 * 1000;
  }
  if (plan.days == null) return null;
  return nowMs + plan.days * 86400 * 1000;
}

function extractProductId(data) {
  if (!data || typeof data !== 'object') return '';
  if (typeof data.product_id === 'string' && data.product_id) return data.product_id;
  if (Array.isArray(data.product_cart) && data.product_cart[0] && data.product_cart[0].product_id) {
    return String(data.product_cart[0].product_id);
  }
  return '';
}

async function kvGetJson(kv, key) {
  if (!kv) return null;
  const raw = await kv.get(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

async function kvPutJson(kv, key, val, expirationTtl) {
  if (!kv) return;
  await kv.put(key, JSON.stringify(val), expirationTtl ? { expirationTtl } : undefined);
}

async function sendLicenseEmail(env, fetchImpl, toEmail, token, planLabel) {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM || !toEmail) return;
  try {
    await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: [toEmail],
        subject: `Your Tickerline ${planLabel} License Key`,
        text:
          `Thanks for upgrading to Tickerline ${planLabel}!\n\n` +
          `Paste this offline license key into the Tickerline Chrome extension popup -> Kit & License tab -> paste your key & click Activate:\n\n` +
          `${token}\n\n` +
          `Your extension verifies this key locally with zero network requests.\n`,
      }),
    });
  } catch (e) {
    // Email is best-effort; buyer can always claim immediately at /claim.
  }
}

export function isValidOrderId(id) {
  return /^[a-zA-Z0-9_-]{4,80}$/.test(String(id || '').trim());
}

export function isValidDeviceId(id) {
  return /^[a-zA-Z0-9_-]{8,80}$/.test(String(id || '').trim());
}

export function evaluateSeatCheck({ seatRec = null, deviceId = '', seatLimit = 2, nowSec = 0, remove = false }) {
  const cleanId = String(deviceId || '').trim();
  const limit = Math.max(1, Math.floor(Number(seatLimit) || 1));
  const raw = Array.isArray(seatRec && seatRec.devices) ? seatRec.devices : [];
  const devices = raw
    .filter((d) => d && typeof d.id === 'string' && d.id)
    .map((d) => ({ id: d.id, seenAt: Number(d.seenAt) || nowSec }));

  if (remove) {
    const next = devices.filter((d) => d.id !== cleanId);
    return {
      allowed: true,
      changed: next.length !== devices.length,
      devices: next,
      activeSeats: next.length,
      seatLimit: limit,
    };
  }

  const existing = devices.find((d) => d.id === cleanId);
  if (existing) {
    existing.seenAt = nowSec;
    return { allowed: true, changed: true, devices, activeSeats: devices.length, seatLimit: limit };
  }
  if (devices.length >= limit) {
    return { allowed: false, reason: 'seat_limit', changed: false, devices, activeSeats: devices.length, seatLimit: limit };
  }
  devices.push({ id: cleanId, seenAt: nowSec });
  return { allowed: true, changed: true, devices, activeSeats: devices.length, seatLimit: limit };
}

async function shortTokenKey(token) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', textEncoder.encode(String(token || '')));
  return `tok_${bytesToB64Url(new Uint8Array(digest)).slice(0, 22)}`;
}

export function evaluateWebhookRevoke({ ordRec = null, subRec = null, hasPaymentId = false, hasSubId = false, reason = 'revoked' }) {
  return {
    ord: hasPaymentId ? { ...(ordRec || {}), revoked: true, reason } : ordRec,
    sub: hasSubId ? { ...(subRec || {}), revoked: true, reason } : subRec,
  };
}

export function evaluateWebhookIssue({ existingOrd = null, existingSub = null, type = 'payment.succeeded', exp = null }) {
  if ((existingOrd && existingOrd.revoked) || (existingSub && existingSub.revoked)) {
    return { action: 'revoked', reuseToken: false };
  }
  const activeExisting = existingOrd || existingSub;
  const isRenewal = type === 'subscription.renewed';
  const sameExp = activeExisting && activeExisting.exp === exp;
  const reuseToken = Boolean(!isRenewal && existingOrd && existingOrd.token && sameExp);
  return { action: 'issue', reuseToken };
}

export function evaluateClaimState({ ordRec = null, subRec = null, email = '', remoteStatus = '', remoteEmail = '', hasPlan = false }) {
  if ((ordRec && ordRec.revoked) || (subRec && subRec.revoked)) {
    return { allowed: false, reason: 'revoked' };
  }
  if (ordRec) {
    return emailsMatch(ordRec.email, email)
      ? { allowed: true, source: 'kv', record: ordRec }
      : { allowed: false, reason: 'mismatch' };
  }
  const st = String(remoteStatus || '').toLowerCase();
  if (FAILURE_STATUSES.has(st) && emailsMatch(remoteEmail, email)) {
    return { allowed: false, reason: 'failed_payment' };
  }
  const validStatus = st === 'succeeded' || st === 'active';
  if (!validStatus || !hasPlan || !emailsMatch(remoteEmail, email)) {
    return { allowed: false, reason: 'invalid' };
  }
  return { allowed: true, source: 'remote' };
}

async function fetchDodoOrder(env, fetchImpl, id) {
  if (!env.DODO_API_KEY || !id) return null;
  const cleanId = String(id).trim();
  if (!isValidOrderId(cleanId)) return null;
  const endpoint = cleanId.startsWith('sub_') ? 'subscriptions' : 'payments';
  const res = await fetchImpl(`${dodoBaseUrl(env)}/${endpoint}/${encodeURIComponent(cleanId)}`, {
    headers: { Authorization: `Bearer ${env.DODO_API_KEY}` },
  });
  if (!res.ok) return null;
  return await res.json().catch(() => null);
}

function layoutHtml(title, bodyHtml, supportEmail = 'harshvavaiya+tickerline@gmail.com') {
  const SUPPORT_EMAIL = supportEmail;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escHtml(title)}</title>
  <style>
    body{margin:0;background:#0b0c10;color:#eef1f6;font:15px/1.5 -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;padding:40px 18px}
    .wrap{max-width:680px;margin:0 auto}
    h1{margin:0 0 8px;font-size:28px;letter-spacing:-0.02em}
    .muted{color:#9aa3b2}
    a{color:#7eb0ff}
    .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px;margin-top:22px}
    .card{background:#151821;border:1px solid #262b38;border-radius:12px;padding:18px}
    .price{font-size:24px;font-weight:700;margin:6px 0}
    label{display:block;font-size:13px;color:#b7c0cf;margin:12px 0 4px}
    input,select{width:100%;min-height:44px;box-sizing:border-box;background:#0e1016;color:#fff;border:1px solid #2f3646;border-radius:8px;padding:10px 12px;font-size:14px}
    button,.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;box-sizing:border-box;margin-top:12px;background:#2f6fed;color:#fff;border:0;border-radius:8px;padding:10px 16px;font-size:14px;font-weight:600;cursor:pointer;text-decoration:none}
    button:hover,.btn:hover{background:#255fd4}
    button:disabled{opacity:.65;cursor:wait}
    .btn-sec{background:#1d2230;border:1px solid #384154;color:#eef1f6}
    .btn-sec:hover{background:#262d3f}
    .nav{display:flex;flex-wrap:wrap;gap:14px;margin:18px 0 6px;font-size:13.5px}
    .nav a{display:inline-flex;align-items:center;justify-content:center;min-height:44px;min-width:44px;padding:0 6px}
    .saved-row{display:flex;align-items:center;justify-content:space-between;gap:12px}
    .clear-btn{margin:0;min-height:36px;padding:6px 12px;font-size:12px;background:#262b38;flex:none}
    .token-box{background:#090a0d;border:1px solid #355087;border-radius:10px;padding:14px;margin-top:14px;word-break:break-all;font:13px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace}
    .err{background:#2d1619;border:1px solid #6e2b33;color:#ffbec4;padding:12px;border-radius:8px;margin-top:14px}
    .ok{background:#12281d;border:1px solid #26593e;color:#bbf3d4;padding:12px;border-radius:8px;margin-top:14px}
  </style>
</head>
<body><div class="wrap">${bodyHtml}
<div class="nav">
  <a href="https://harsh-vavaiya.github.io/tickerline/">Home</a>
  <a href="https://harsh-vavaiya.github.io/tickerline/terms.html">Terms &amp; Refunds</a>
  <a href="https://harsh-vavaiya.github.io/tickerline/privacy.html">Privacy</a>
  <a href="mailto:${escHtml(SUPPORT_EMAIL)}">Support</a>
</div>
</div>
<script>
document.addEventListener('submit',function(e){
  var b=e.target&&e.target.querySelector('button[type="submit"]');
  if(b){
    if(!b.dataset.origText)b.dataset.origText=b.textContent;
    b.disabled=true;
    b.textContent=e.target.action.indexOf('/waitlist')!==-1?'Saving...':(e.target.action.indexOf('/claim')!==-1?'Verifying...':'Connecting to Dodo...');
  }
});
window.addEventListener('pageshow',function(){
  document.querySelectorAll('button[type="submit"][data-orig-text]').forEach(function(b){
    b.disabled=false;
    b.textContent=b.dataset.origText;
  });
});
</script>
</body>
</html>`;
}

export function createHandler(deps = {}) {
  const fetchImpl = deps.fetchImpl || ((...a) => globalThis.fetch(...a));
  const nowMsFn = deps.nowMs || (() => Date.now());

  return async function handleRequest(request, env = {}) {
    const url = new URL(request.url);
    const productMap = parseProductMap(env);
    const nowMs = nowMsFn();
    const nowSec = Math.floor(nowMs / 1000);

    // 1. Storefront / Waitlist page
    if (request.method === 'GET' && url.pathname === '/') {
      if (isWaitlistMode(env)) {
        const reqPlan = String(url.searchParams.get('plan') || '').trim().toLowerCase();
        const selectedPlan = WAITLIST_PLANS.has(reqPlan) ? reqPlan : 'pro_annual';
        const preEmail = normalizeEmail(url.searchParams.get('email') || '');
        const options = Array.from(WAITLIST_PLANS)
          .map((slug) => `<option value="${slug}"${slug === selectedPlan ? ' selected' : ''}>${escHtml(WAITLIST_LABELS[slug])}</option>`)
          .join('');
        return html(
          layoutHtml(
            'Join Tickerline Pro Waitlist',
            `<h1>Tickerline Pro &amp; Team — Early Access</h1>
             <div class="ok"><strong>Beta unlocked free today:</strong> Install the extension now to use all 15 looks, Liquid Glass, logos, and QR badges while card billing finishes Dodo merchant review.</div>
             <p class="muted">Leave your email below and we will send your launch link (and founding Lifetime / Annual priority access) as soon as live checkout opens.</p>
             <div class="card" id="waitlist">
               <form method="post" action="/waitlist">
                 <label for="wl_email">Email address</label>
                 <input id="wl_email" type="email" name="email" value="${escHtml(preEmail)}" placeholder="you@company.com" required />
                 <label for="wl_plan">Plan you want at launch</label>
                 <select id="wl_plan" name="plan">${options}</select>
                 <button type="submit">Join Pro Waitlist</button>
               </form>
             </div>
             <div class="grid">
               <div class="card"><div><strong>Pro Monthly / Annual</strong></div><div class="price">$6 / mo or $39 / yr</div><div class="muted">Liquid Glass, 15 Looks, Logos, QR Badges, Profiles &amp; Brand Kits (2 devices)</div></div>
               <div class="card"><div><strong>Pro Lifetime</strong></div><div class="price">$49 once</div><div class="muted">Single payment, all Pro features for 2 personal devices</div></div>
               <div class="card"><div><strong>Team (10 seats)</strong></div><div class="price">$39 / mo</div><div class="muted">All Pro features · Up to 10 devices · Shared Brand Kits</div></div>
             </div>
             <p class="muted" style="margin-top:22px">
               <a class="btn btn-sec" href="https://harsh-vavaiya.github.io/tickerline/#install" style="margin-right:10px">Install Free Beta Extension</a>
               <a class="btn btn-sec" href="/claim">Retrieve License Key</a>
             </p>`,
            env.SUPPORT_EMAIL,
          ),
        );
      }
      const isHttps = url.protocol === 'https:';
      const paymentStatus = (url.searchParams.get('payment_status') || '').trim().toLowerCase();
      const retryPlan = getPlan(productMap, (url.searchParams.get('product_id') || '').trim());
      const cookieProfile = decodeProfileCookie(readCookie(request.headers, PREFILL_COOKIE));
      const plans = Object.entries(productMap)
        .map(([id, p]) => getPlan(productMap, id))
        .filter(Boolean);
      const cards = plans.length
        ? plans
            .map(
              (p) => `<div class="card">
                <div><strong>${escHtml(p.label)}</strong></div>
                <div class="price">${escHtml(p.priceLabel || (p.days ? `${p.days} days` : 'Lifetime'))}</div>
                <div class="muted">${p.tier === 'team' ? `All Pro features · Up to ${p.seats} seats · Brand Kits` : 'Liquid Glass, 15 Looks, Logos, QR Badges, Profiles & Brand Kits'}</div>
                <form method="post" action="/buy" class="buy-form">
                  <input type="hidden" name="product_id" value="${escHtml(p.productId)}" />
                  <button type="submit">Continue to Checkout</button>
                </form>
              </div>`,
            )
            .join('')
        : `<div class="card"><p>Checkout plans are not configured yet. Set <code>PRODUCT_MAP_JSON</code> in Wrangler config.</p></div>`;

      let statusBanner = '';
      if (FAILURE_STATUSES.has(paymentStatus)) {
        const retryForm = retryPlan
          ? `<form method="post" action="/buy" class="buy-form" style="margin-top:10px">
               <input type="hidden" name="product_id" value="${escHtml(retryPlan.productId)}" />
               <button type="submit">Retry ${escHtml(retryPlan.label)}${retryPlan.priceLabel ? ` (${escHtml(retryPlan.priceLabel)})` : ''}</button>
             </form>`
          : '';
        const headline =
          paymentStatus === 'cancelled' || paymentStatus === 'canceled'
            ? 'Payment was cancelled.'
            : 'Payment failed or was declined.';
        statusBanner = `<div class="err"><strong>${escHtml(headline)}</strong> No charge was completed and no license was issued. Please try your payment again below.${retryForm}</div>`;
      }

      const incomingScript = cookieProfile
        ? `try{localStorage.setItem('tl_checkout_profile',${safeInlineJson(JSON.stringify(cookieProfile))});}catch(e){}`
        : '';

      const profileScript = `<div id="savedProfileBox" class="ok" style="display:none;margin-top:14px">
        <div class="saved-row">
          <span id="savedProfileText"></span>
          <button type="button" id="clearProfileBtn" class="clear-btn">Clear</button>
        </div>
      </div>
      <script>
      (function(){
        var KEY='tl_checkout_profile';
        ${incomingScript}
        function load(){try{return JSON.parse(localStorage.getItem(KEY)||'null');}catch(e){return null;}}
        function render(){
          var box=document.getElementById('savedProfileBox'),txt=document.getElementById('savedProfileText');
          var p=load();
          if(!p){box.style.display='none';return;}
          var c=p.customer||{},a=p.billing_address||{};
          var who=c.name||c.email||(a.city&&a.country?a.city+', '+a.country:'your checkout details');
          if(!who){box.style.display='none';return;}
          txt.textContent='Saved checkout details for '+who;
          box.style.display='block';
        }
        document.getElementById('clearProfileBtn').onclick=function(){
          try{localStorage.removeItem(KEY);}catch(e){}
          render();
        };
        document.addEventListener('submit',function(ev){
          var f=ev.target;
          if(!f||!f.classList||!f.classList.contains('buy-form'))return;
          var p=load();
          if(!p)return;
          var inp=f.querySelector('input[name="prefill"]');
          if(!inp){inp=document.createElement('input');inp.type='hidden';inp.name='prefill';f.appendChild(inp);}
          inp.value=JSON.stringify(p);
        });
        render();
      })();
      </script>`;

      const extraHeaders = cookieProfile
        ? { 'Set-Cookie': buildPrefillCookie('', 0, isHttps) }
        : {};

      return html(
        layoutHtml(
          'Tickerline Pro & Team',
          `<h1>Upgrade Tickerline</h1>
           <p class="muted">License key delivered after Dodo checkout and verified in Chrome (7-day offline lease per device). 14-day refund policy.</p>
           <div class="ok" style="margin-top:14px"><strong>Founding 50% Off (first 50 buyers):</strong> Enter code <code>FOUNDER50</code> at checkout for <strong>$19.50/yr Pro Annual</strong> or <strong>$24.50 Pro Lifetime</strong>.</div>
           ${statusBanner}
           ${profileScript}
           <div class="grid">${cards}</div>
           <p class="muted" style="margin-top:22px">Already paid? <a class="btn btn-sec" href="/claim">Retrieve License Key</a></p>`,
          env.SUPPORT_EMAIL,
        ),
        200,
        extraHeaders,
      );
    }

    // 2. Create Dodo Checkout Session for server-approved product IDs or stable plan slugs
    if ((request.method === 'POST' || request.method === 'GET') && url.pathname === '/buy') {
      let productId = url.searchParams.get('product_id') || '';
      let planSlug = url.searchParams.get('plan') || '';
      let rawDiscount = url.searchParams.get('discount') || url.searchParams.get('code') || '';
      let rawProfile = null;
      let isJsonReq = (request.headers.get('accept') || '').includes('application/json');
      if (request.method === 'POST') {
        const ct = request.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          isJsonReq = true;
          const body = await request.json().catch(() => null);
          productId = body && body.product_id ? String(body.product_id) : '';
          planSlug = body && body.plan ? String(body.plan) : planSlug;
          if (body && (body.discount_code || body.discount)) rawDiscount = String(body.discount_code || body.discount);
          if (body && (body.customer || body.billing_address)) rawProfile = body;
        } else {
          const form = await request.formData().catch(() => null);
          productId = form ? String(form.get('product_id') || '') : '';
          planSlug = form ? String(form.get('plan') || planSlug) : planSlug;
          if (form && (form.get('discount') || form.get('discount_code'))) {
            rawDiscount = String(form.get('discount') || form.get('discount_code'));
          }
          const prefillStr = form ? form.get('prefill') : '';
          if (typeof prefillStr === 'string' && prefillStr) {
            try {
              rawProfile = JSON.parse(prefillStr);
            } catch (e) {}
          }
        }
      }
      const plan = resolvePlanInput(productMap, productId, planSlug);
      if (!plan) return json({ error: 'Unknown product_id' }, 400);
      if (isWaitlistMode(env) && !isJsonReq) {
        const slug = WAITLIST_PLANS.has(String(planSlug).toLowerCase()) ? String(planSlug).toLowerCase() : planToSlug(plan);
        return new Response(null, {
          status: 303,
          headers: { ...BASE_HEADERS, Location: `${url.origin}/?plan=${encodeURIComponent(slug)}#waitlist` },
        });
      }
      if (!env.DODO_API_KEY) return json({ error: 'DODO_API_KEY not configured' }, 503);

      const discountCandidate = cleanStr(rawDiscount, 32).toUpperCase();
      const discountCode = /^[A-Z0-9_-]{3,32}$/.test(discountCandidate) ? discountCandidate : '';
      const profile = sanitizeProfile(rawProfile) || decodeProfileCookie(readCookie(request.headers, PREFILL_COOKIE));
      const baseCheckout = {
        product_cart: [{ product_id: plan.productId, quantity: 1 }],
        return_url: `${url.origin}/claim`,
      };
      const checkoutBody = { ...baseCheckout };
      if (discountCode) checkoutBody.discount_code = discountCode;
      if (profile && profile.customer) checkoutBody.customer = profile.customer;
      if (profile && profile.billing_address) checkoutBody.billing_address = profile.billing_address;

      let res = await fetchImpl(`${dodoBaseUrl(env)}/checkouts`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.DODO_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(checkoutBody),
      });
      if (!res.ok && (res.status === 400 || res.status === 422) && (checkoutBody.customer || checkoutBody.billing_address || checkoutBody.discount_code)) {
        res = await fetchImpl(`${dodoBaseUrl(env)}/checkouts`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.DODO_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(baseCheckout),
        });
      }
      const session = await res.json().catch(() => null);
      if (!res.ok || !session || !session.checkout_url) {
        if (isJsonReq) return json({ error: 'Failed to create checkout session' }, 502);
        return html(
          layoutHtml(
            'Checkout Unavailable',
            `<h1>Checkout Temporarily Unavailable</h1>
             <div class="err">Dodo Payments could not start a checkout session right now. Please try again in a moment or inspect all plans below.</div>
             <p><a class="btn" href="/">View All Plans</a> <a class="btn btn-sec" href="https://harsh-vavaiya.github.io/tickerline/">Back to Website</a></p>`,
            env.SUPPORT_EMAIL,
          ),
          502,
        );
      }
      if (request.method === 'GET' || !isJsonReq) {
        return new Response(null, {
          status: 303,
          headers: { ...BASE_HEADERS, Location: session.checkout_url },
        });
      }
      return json({ checkout_url: session.checkout_url });
    }

    // 3. Verified Dodo Payments Standard Webhook endpoint
    if (request.method === 'POST' && url.pathname === '/webhooks/dodo') {
      const contentLen = Number(request.headers.get('content-length') || 0);
      if (contentLen > MAX_WEBHOOK_BYTES) return json({ error: 'Payload too large' }, 413);
      const rawBody = await request.text();
      if (rawBody.length > MAX_WEBHOOK_BYTES) return json({ error: 'Payload too large' }, 413);

      const sigCheck = await verifyStandardWebhook(rawBody, request.headers, env.DODO_WEBHOOK_SECRET, nowSec);
      if (!sigCheck.ok) {
        return json({ error: 'Unauthorized', reason: sigCheck.reason }, 401);
      }

      const dedupKey = `wh:${sigCheck.webhookId}`;
      if (await kvGetJson(env.BILLING_KV, dedupKey)) {
        return json({ received: true, duplicate: true });
      }

      let event;
      try {
        event = JSON.parse(rawBody);
      } catch (e) {
        return json({ error: 'Invalid JSON' }, 400);
      }

      const type = String(event && event.type ? event.type : '');
      const data = (event && event.data) || {};
      const paymentId = typeof data.payment_id === 'string' ? data.payment_id : '';
      const subscriptionId = typeof data.subscription_id === 'string' ? data.subscription_id : '';

      if (type === 'subscription.cancelled') {
        if (subscriptionId) {
          const prevSub = (await kvGetJson(env.BILLING_KV, `sub:${subscriptionId}`)) || {};
          await kvPutJson(
            env.BILLING_KV,
            `sub:${subscriptionId}`,
            { ...prevSub, cancelAtPeriodEnd: true, cancelledAt: nowSec },
            ORDER_TTL_SEC,
          );
        }
        await kvPutJson(env.BILLING_KV, dedupKey, { type, at: nowSec }, WEBHOOK_DEDUP_TTL_SEC);
        return json({ received: true, cancelAtPeriodEnd: true });
      }

      // Revocation events take permanent precedence on this order/subscription
      const revokeTypes = new Set([
        'payment.refunded',
        'refund.succeeded',
        'dispute.opened',
        'dispute.lost',
        'subscription.failed',
        'subscription.expired',
      ]);

      if (revokeTypes.has(type)) {
        const prevOrd = paymentId ? await kvGetJson(env.BILLING_KV, `ord:${paymentId}`) : null;
        const linkedSubId = subscriptionId || (prevOrd && prevOrd.subscriptionId) || '';
        const prevSub = linkedSubId ? await kvGetJson(env.BILLING_KV, `sub:${linkedSubId}`) : null;
        const revokedState = evaluateWebhookRevoke({
          ordRec: prevOrd,
          subRec: prevSub,
          hasPaymentId: Boolean(paymentId),
          hasSubId: Boolean(linkedSubId),
          reason: type,
        });
        const linkedPaymentIds = new Set(
          [
            paymentId,
            prevSub && prevSub.paymentId,
            ...(prevSub && Array.isArray(prevSub.paymentIds) ? prevSub.paymentIds : []),
          ].filter(Boolean),
        );
        for (const pid of linkedPaymentIds) {
          const existing = pid === paymentId ? prevOrd : await kvGetJson(env.BILLING_KV, `ord:${pid}`);
          const nextOrd =
            pid === paymentId
              ? revokedState.ord
              : { ...(existing || {}), revoked: true, reason: type };
          await kvPutJson(env.BILLING_KV, `ord:${pid}`, nextOrd, ORDER_TTL_SEC);
        }
        if (linkedSubId) await kvPutJson(env.BILLING_KV, `sub:${linkedSubId}`, revokedState.sub, ORDER_TTL_SEC);
        await kvPutJson(env.BILLING_KV, dedupKey, { type, at: nowSec }, WEBHOOK_DEDUP_TTL_SEC);
        return json({ received: true, revoked: true });
      }

      const issueTypes = new Set(['payment.succeeded', 'subscription.active', 'subscription.renewed']);
      if (issueTypes.has(type)) {
        const expectedStatus = type === 'payment.succeeded' ? 'succeeded' : 'active';
        if (data.status && data.status !== expectedStatus) {
          await kvPutJson(env.BILLING_KV, dedupKey, { type, ignored: true }, WEBHOOK_DEDUP_TTL_SEC);
          return json({ received: true, ignored: 'status_mismatch' });
        }

        const productId = extractProductId(data);
        const plan = getPlan(productMap, productId);
        if (!plan) {
          await kvPutJson(env.BILLING_KV, dedupKey, { type, ignored: 'unknown_product' }, WEBHOOK_DEDUP_TTL_SEC);
          return json({ received: true, ignored: 'unknown_product' });
        }

        const email = normalizeEmail(data.customer && data.customer.email);
        const primaryId = paymentId || subscriptionId;
        if (!primaryId || !email) {
          return json({ error: 'Missing order identifier or email' }, 400);
        }

        // Preserve revocation across BOTH ord: and sub:, and mint fresh tokens on renewal
        const existingOrd = paymentId ? await kvGetJson(env.BILLING_KV, `ord:${paymentId}`) : null;
        const linkedSubId = subscriptionId || (existingOrd && existingOrd.subscriptionId) || '';
        const existingSub = linkedSubId ? await kvGetJson(env.BILLING_KV, `sub:${linkedSubId}`) : null;
        const exp = computeExp(plan, data.next_billing_date || data.current_period_end, nowMs);
        const decision = evaluateWebhookIssue({ existingOrd, existingSub, type, exp });

        if (decision.action === 'revoked') {
          if (paymentId && !(existingOrd && existingOrd.revoked)) {
            await kvPutJson(
              env.BILLING_KV,
              `ord:${paymentId}`,
              { ...(existingOrd || {}), revoked: true, subscriptionId: linkedSubId || undefined, reason: (existingSub && existingSub.reason) || 'revoked' },
              ORDER_TTL_SEC,
            );
          }
          await kvPutJson(env.BILLING_KV, dedupKey, { type, skipped: 'revoked' }, WEBHOOK_DEDUP_TTL_SEC);
          return json({ received: true, revoked: true });
        }

        const token = decision.reuseToken
          ? existingOrd.token
          : await signLicenseToken(
              { jti: primaryId, tier: plan.tier, seats: plan.seats, email, iat: nowMs, exp },
              env.TL_PRIV_KEY,
            );

        const paymentIds = Array.from(
          new Set(
            [
              ...(existingSub && Array.isArray(existingSub.paymentIds) ? existingSub.paymentIds : []),
              existingSub && existingSub.paymentId,
              paymentId,
            ].filter(Boolean),
          ),
        ).slice(-20);
        const alreadyEmailed = Boolean((existingOrd && existingOrd.emailSent) || (existingSub && existingSub.emailSent));
        const shouldEmail = !decision.reuseToken && (!alreadyEmailed || type === 'subscription.renewed');

        const record = {
          revoked: false,
          email,
          productId: plan.productId,
          tier: plan.tier,
          seats: plan.seats,
          exp,
          token,
          paymentId: paymentId || (existingSub && existingSub.paymentId) || '',
          subscriptionId: linkedSubId,
          paymentIds,
          emailSent: alreadyEmailed || shouldEmail,
          updatedAt: nowSec,
        };
        if (paymentId) await kvPutJson(env.BILLING_KV, `ord:${paymentId}`, record, ORDER_TTL_SEC);
        if (linkedSubId) await kvPutJson(env.BILLING_KV, `sub:${linkedSubId}`, record, ORDER_TTL_SEC);
        await kvPutJson(env.BILLING_KV, dedupKey, { type, issued: true }, WEBHOOK_DEDUP_TTL_SEC);

        if (shouldEmail) {
          await sendLicenseEmail(env, fetchImpl, email, token, plan.label);
        }
        return json({ received: true, issued: true });
      }

      await kvPutJson(env.BILLING_KV, dedupKey, { type, ignored: true }, WEBHOOK_DEDUP_TTL_SEC);
      return json({ received: true });
    }

    // 4. Verified License Claim page & API (requires BOTH verified order + matching buyer email)
    if (url.pathname === '/claim' && request.method === 'GET') {
      const orderId = url.searchParams.get('payment_id') || url.searchParams.get('subscription_id') || '';
      const preEmail = url.searchParams.get('email') || '';
      const statusParam = (url.searchParams.get('status') || '').trim().toLowerCase();

      if (FAILURE_STATUSES.has(statusParam)) {
        const ip = request.headers.get('cf-connecting-ip') || 'unknown';
        const rlGetKey = `rl_get:${ip}`;
        const rlGet = (await kvGetJson(env.BILLING_KV, rlGetKey)) || { count: 0 };
        let pid = '';
        let profile = null;
        if (orderId && isValidOrderId(orderId) && rlGet.count < MAX_CLAIM_FAILURES) {
          const remote = await fetchDodoOrder(env, fetchImpl, orderId).catch(() => null);
          const remoteStatus = String((remote && remote.status) || '').toLowerCase();
          if (remote && FAILURE_STATUSES.has(remoteStatus)) {
            pid = extractProductId(remote);
            profile = sanitizeProfile(remote);
          } else {
            await kvPutJson(env.BILLING_KV, rlGetKey, { count: rlGet.count + 1 }, RATE_WINDOW_SEC);
          }
        }
        const dest = `${url.origin}/?payment_status=${encodeURIComponent(statusParam)}${pid ? `&product_id=${encodeURIComponent(pid)}` : ''}`;
        const headers = { ...BASE_HEADERS, Location: dest };
        if (profile) {
          headers['Set-Cookie'] = buildPrefillCookie(encodeProfileCookie(profile), 600, url.protocol === 'https:');
        }
        return new Response(null, {
          status: 303,
          headers,
        });
      }

      let statusBanner = '';
      if (statusParam === 'processing' || statusParam === 'pending') {
        statusBanner = `<div class="ok">Payment is still processing. Wait a few seconds and click Verify below, or <a href="/">return to plans</a>.</div>`;
      } else if (statusParam === 'succeeded' || statusParam === 'active') {
        statusBanner = `<div class="ok">Payment confirmed! Confirm your checkout email below to reveal your offline license key.</div>`;
      }

      return html(
        layoutHtml(
          'Claim Tickerline License',
          `<h1>Activate Tickerline License</h1>
           <p class="muted">Enter your checkout email and Payment or Subscription ID. We verify your purchase with Dodo and show your offline key.</p>
           ${statusBanner}
           <div class="card">
             <form method="post" action="/claim">
               <label for="order_id">Payment or Subscription ID</label>
               <input id="order_id" name="order_id" value="${escHtml(orderId)}" placeholder="pay_... or sub_..." required />
               <label for="email">Checkout Email</label>
               <input id="email" type="email" name="email" value="${escHtml(preEmail)}" placeholder="you@company.com" required />
               <button type="submit">Verify &amp; Show License Key</button>
             </form>
           </div>
           <p class="muted" style="margin-top:16px"><a class="btn btn-sec" href="/">Back to plans &amp; checkout</a></p>`,
          env.SUPPORT_EMAIL,
        ),
      );
    }

    if (url.pathname === '/claim' && request.method === 'POST') {
      const ct = request.headers.get('content-type') || '';
      const wantsJson = ct.includes('application/json') || (request.headers.get('accept') || '').includes('application/json');
      const ip = request.headers.get('cf-connecting-ip') || 'unknown';
      const rlKey = `rl:${ip}`;
      const rl = (await kvGetJson(env.BILLING_KV, rlKey)) || { count: 0 };
      if (rl.count >= MAX_CLAIM_FAILURES) {
        const msg = 'Too many failed attempts. Please wait 10 minutes.';
        if (wantsJson) return json({ error: msg }, 429);
        return html(
          layoutHtml(
            'Too Many Attempts',
            `<h1>Too Many Attempts</h1>
             <div class="err">${escHtml(msg)}</div>
             <p><a class="btn" href="/">Back to Plans</a></p>`,
            env.SUPPORT_EMAIL,
          ),
          429,
        );
      }

      let orderId = '';
      let email = '';
      if (ct.includes('application/json')) {
        const body = await request.json().catch(() => null);
        orderId = String((body && (body.order_id || body.payment_id || body.subscription_id)) || '').trim();
        email = normalizeEmail(body && body.email);
      } else {
        const form = await request.formData().catch(() => null);
        orderId = String((form && (form.get('order_id') || form.get('payment_id') || form.get('subscription_id'))) || '').trim();
        email = normalizeEmail(form && form.get('email'));
      }

      const fail = async (statusCode, msg, retryProductId = '', retryProfile = null) => {
        await kvPutJson(env.BILLING_KV, rlKey, { count: rl.count + 1 }, RATE_WINDOW_SEC);
        if (wantsJson) return json({ error: msg }, statusCode);
        const retryPlan = getPlan(productMap, retryProductId);
        const prefillInput = retryProfile
          ? `<input type="hidden" name="prefill" value="${escHtml(JSON.stringify(retryProfile))}" />`
          : '';
        const cacheScript = retryProfile
          ? `<script>try{localStorage.setItem('tl_checkout_profile',${safeInlineJson(JSON.stringify(retryProfile))});}catch(e){}</script>`
          : '';
        const retryBtn = retryPlan
          ? `<form method="post" action="/buy" style="display:inline-block;margin-right:10px">
               <input type="hidden" name="product_id" value="${escHtml(retryPlan.productId)}" />
               ${prefillInput}
               <button type="submit">Retry ${escHtml(retryPlan.label)} Payment</button>
             </form>`
          : `<a class="btn btn-sec" href="/" style="margin-right:10px">Back to Payment</a>`;
        return html(
          layoutHtml(
            'Claim Failed',
            `<h1>Could Not Verify Purchase</h1>
             <div class="err">${escHtml(msg)}</div>
             <p>${retryBtn}<a class="btn btn-sec" href="/claim">Try Claim Again</a></p>
             ${cacheScript}`,
            env.SUPPORT_EMAIL,
          ),
          statusCode,
        );
      };

      if (!orderId || !email) return fail(400, 'Both Payment/Subscription ID and email are required.');
      if (!isValidOrderId(orderId)) return fail(400, 'Invalid Payment or Subscription ID format.');

      const kvPrefix = orderId.startsWith('sub_') ? 'sub:' : 'ord:';
      let record = await kvGetJson(env.BILLING_KV, `${kvPrefix}${orderId}`);

      if (record && (record.revoked || record.token)) {
        let linkedOrd = kvPrefix === 'ord:' ? record : null;
        let linkedSub = kvPrefix === 'sub:' ? record : null;
        if (kvPrefix === 'ord:' && record.subscriptionId) {
          linkedSub = await kvGetJson(env.BILLING_KV, `sub:${record.subscriptionId}`);
        } else if (kvPrefix === 'sub:') {
          const pids = Array.isArray(record.paymentIds) ? record.paymentIds : (record.paymentId ? [record.paymentId] : []);
          for (const pid of pids) {
            const ord = await kvGetJson(env.BILLING_KV, `ord:${pid}`);
            if (ord && ord.revoked) {
              linkedOrd = ord;
              break;
            }
          }
        }
        const kvClaimCheck = evaluateClaimState({ ordRec: linkedOrd || record, subRec: linkedSub, email });
        if (!kvClaimCheck.allowed) {
          if (kvClaimCheck.reason === 'revoked') {
            return fail(403, 'This order was refunded, disputed, or cancelled.');
          }
          return fail(403, 'Order not found, unpaid, or email does not match.');
        }
      } else {
        // Fallback: verify directly server-to-server against Dodo API
        const remote = await fetchDodoOrder(env, fetchImpl, orderId);
        const remoteSubId = (remote && typeof remote.subscription_id === 'string' && remote.subscription_id) || (kvPrefix === 'sub:' ? orderId : '');
        const linkedSub = remoteSubId ? await kvGetJson(env.BILLING_KV, `sub:${remoteSubId}`) : null;
        const remotePayId = (remote && typeof remote.payment_id === 'string' && remote.payment_id) || (kvPrefix === 'ord:' ? orderId : '');
        const linkedOrd = remotePayId ? await kvGetJson(env.BILLING_KV, `ord:${remotePayId}`) : null;
        const productId = extractProductId(remote);
        const plan = getPlan(productMap, productId);
        const remoteEmail = normalizeEmail(remote && remote.customer && remote.customer.email);
        const claimCheck = evaluateClaimState({
          ordRec: linkedOrd,
          subRec: linkedSub,
          email,
          remoteStatus: remote && remote.status,
          remoteEmail,
          hasPlan: Boolean(plan),
        });
        if (!claimCheck.allowed) {
          if (claimCheck.reason === 'revoked') {
            return fail(403, 'This order was refunded, disputed, or cancelled.');
          }
          if (claimCheck.reason === 'failed_payment') {
            return fail(
              403,
              'This payment failed or was cancelled. Please try your payment again.',
              productId,
              sanitizeProfile(remote),
            );
          }
          return fail(403, 'Order not found, unpaid, or email does not match.');
        }
        const exp = computeExp(plan, remote.next_billing_date || remote.current_period_end, nowMs);
        const token = await signLicenseToken(
          { jti: orderId, tier: plan.tier, seats: plan.seats, email: remoteEmail, iat: nowMs, exp },
          env.TL_PRIV_KEY,
        );
        const paymentIds = remotePayId ? [remotePayId] : [];
        record = {
          ...(record || {}),
          revoked: false,
          email: remoteEmail,
          productId: plan.productId,
          tier: plan.tier,
          seats: plan.seats,
          exp,
          token,
          paymentId: remotePayId,
          subscriptionId: remoteSubId,
          paymentIds,
          updatedAt: nowSec,
        };
        await kvPutJson(env.BILLING_KV, `${kvPrefix}${orderId}`, record, ORDER_TTL_SEC);
      }

      if (wantsJson) {
        return json({ token: record.token, tier: record.tier, seats: record.seats, exp: record.exp });
      }
      return html(
        layoutHtml(
          'Your Tickerline License Key',
          `<h1>Your License Key is Ready</h1>
           <div class="ok">Verified offline license key for <strong>${escHtml(record.email)}</strong> (${escHtml(record.tier.toUpperCase())}).</div>
           <div class="token-box" id="tok">${escHtml(record.token)}</div>
           <button type="button" id="copyBtn">Copy Key</button>
           <p class="muted" style="margin-top:16px">Open the Tickerline extension in Chrome &rarr; <strong>Kit &amp; License</strong> tab &rarr; paste your key &amp; click <strong>Activate</strong>.</p>
           <script>document.getElementById('copyBtn').onclick=()=>{navigator.clipboard.writeText(document.getElementById('tok').textContent);document.getElementById('copyBtn').textContent='Copied!';};</script>`,
          env.SUPPORT_EMAIL,
        ),
      );
    }

    // 5. Hybrid seat & revocation verification (POST /verify, POST /deactivate)
    if ((url.pathname === '/verify' || url.pathname === '/deactivate') && request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...BASE_HEADERS,
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        },
      });
    }

    if (url.pathname === '/verify' && request.method === 'POST') {
      if (!env.BILLING_KV) return corsJson({ valid: false, reason: 'server_unconfigured' }, 500);
      let body = null;
      try {
        body = await request.json();
      } catch (e) {
        return corsJson({ valid: false, reason: 'invalid_json' }, 400);
      }
      const token = String((body && body.token) || '').trim();
      const deviceId = String((body && body.deviceId) || '').trim();
      if (!isValidDeviceId(deviceId)) {
        return corsJson({ valid: false, reason: 'invalid_device' }, 400);
      }

      const pubKey = env.TL_PUB_KEY || DEFAULT_PUB_KEY_SPKI_B64;
      const ver = await verifySignedToken(token, pubKey, { expectedPrefix: 'TL1', nowMs });
      if (!ver.valid) {
        return corsJson({ valid: false, reason: ver.reason || 'invalid' }, ver.reason === 'expired' ? 403 : 401);
      }

      const payload = ver.payload;
      const tier = payload.tier === 'team' ? 'team' : 'pro';
      const seats = tier === 'team' ? Math.max(1, Math.min(1000, Math.floor(Number(payload.seats) || 1))) : 1;
      const seatLimit = tier === 'team' ? seats : 2;
      const jti = typeof payload.jti === 'string' ? payload.jti.trim() : '';

      let revoked = false;
      let refreshedToken = '';
      let seatGroupKey = jti;

      if (isValidOrderId(jti)) {
        const kvPrefix = jti.startsWith('sub_') ? 'sub:' : 'ord:';
        const rec = await kvGetJson(env.BILLING_KV, `${kvPrefix}${jti}`);
        let linkedSub = kvPrefix === 'sub:' ? rec : null;
        let linkedOrd = kvPrefix === 'ord:' ? rec : null;
        if (kvPrefix === 'ord:' && rec && rec.subscriptionId) {
          linkedSub = await kvGetJson(env.BILLING_KV, `sub:${rec.subscriptionId}`);
          if (linkedSub) seatGroupKey = rec.subscriptionId;
        } else if (kvPrefix === 'sub:' && rec) {
          const pids = Array.isArray(rec.paymentIds) ? rec.paymentIds : (rec.paymentId ? [rec.paymentId] : []);
          for (const pid of pids) {
            const ord = await kvGetJson(env.BILLING_KV, `ord:${pid}`);
            if (ord && ord.revoked) {
              linkedOrd = ord;
              break;
            }
          }
        }
        if ((rec && rec.revoked) || (linkedSub && linkedSub.revoked) || (linkedOrd && linkedOrd.revoked)) {
          revoked = true;
        } else {
          const latest = (linkedSub && linkedSub.token ? linkedSub : rec);
          if (latest && latest.token && latest.token !== token) {
            refreshedToken = latest.token;
          }
        }
      }

      if (revoked) {
        return corsJson({ valid: false, reason: 'revoked' }, 403);
      }

      const finalSeatKey = seatGroupKey ? `seats:${seatGroupKey}` : `seats:${await shortTokenKey(token)}`;
      const seatRec = await kvGetJson(env.BILLING_KV, finalSeatKey);
      const seatRes = evaluateSeatCheck({ seatRec, deviceId, seatLimit, nowSec });
      if (!seatRes.allowed) {
        return corsJson(
          { valid: false, reason: 'seat_limit', activeSeats: seatRes.activeSeats, seatLimit: seatRes.seatLimit },
          403,
        );
      }
      if (seatRes.changed) {
        await kvPutJson(env.BILLING_KV, finalSeatKey, { devices: seatRes.devices, updatedAt: nowSec }, ORDER_TTL_SEC);
      }

      const leaseUntil = nowMs + 7 * 86400 * 1000;
      const leaseToken = await signLeaseToken(
        { jti, deviceId, checkedAt: nowMs, leaseUntil, activeSeats: seatRes.activeSeats, seatLimit: seatRes.seatLimit },
        env.TL_PRIV_KEY,
      );

      return corsJson({
        valid: true,
        tier,
        seats,
        exp: payload.exp ?? null,
        activeSeats: seatRes.activeSeats,
        seatLimit: seatRes.seatLimit,
        leaseUntil,
        leaseToken,
        ...(refreshedToken ? { refreshedToken } : {}),
      });
    }

    if (url.pathname === '/deactivate' && request.method === 'POST') {
      if (!env.BILLING_KV) return corsJson({ error: 'Server misconfigured' }, 500);
      let body = null;
      try {
        body = await request.json();
      } catch (e) {
        return corsJson({ error: 'Invalid JSON' }, 400);
      }
      const token = String((body && body.token) || '').trim();
      const deviceId = String((body && body.deviceId) || '').trim();
      if (!isValidDeviceId(deviceId)) return corsJson({ error: 'Invalid device ID' }, 400);

      const pubKey = env.TL_PUB_KEY || DEFAULT_PUB_KEY_SPKI_B64;
      const ver = await verifySignedToken(token, pubKey, { expectedPrefix: 'TL1', nowMs });
      if (!ver.valid && ver.reason !== 'expired') {
        return corsJson({ error: 'Invalid license token' }, 401);
      }

      const payload = ver.payload || {};
      const tier = payload.tier === 'team' ? 'team' : 'pro';
      const seats = tier === 'team' ? Math.max(1, Math.min(1000, Math.floor(Number(payload.seats) || 1))) : 1;
      const seatLimit = tier === 'team' ? seats : 2;
      const jti = typeof payload.jti === 'string' ? payload.jti.trim() : '';

      let seatGroupKey = jti;
      if (isValidOrderId(jti) && !jti.startsWith('sub_')) {
        const rec = await kvGetJson(env.BILLING_KV, `ord:${jti}`);
        if (rec && rec.subscriptionId) seatGroupKey = rec.subscriptionId;
      }
      const finalSeatKey = seatGroupKey ? `seats:${seatGroupKey}` : `seats:${await shortTokenKey(token)}`;
      const seatRec = await kvGetJson(env.BILLING_KV, finalSeatKey);
      const seatRes = evaluateSeatCheck({ seatRec, deviceId, seatLimit, nowSec, remove: true });
      if (seatRes.changed) {
        await kvPutJson(env.BILLING_KV, finalSeatKey, { devices: seatRes.devices, updatedAt: nowSec }, ORDER_TTL_SEC);
      }
      return corsJson({ deactivated: true, activeSeats: seatRes.activeSeats, seatLimit: seatRes.seatLimit });
    }

    if (url.pathname === '/waitlist' && request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...BASE_HEADERS,
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Accept',
        },
      });
    }

    if (url.pathname === '/waitlist' && request.method === 'POST') {
      if (!env.BILLING_KV) return corsJson({ error: 'Server misconfigured' }, 500);
      const ct = request.headers.get('content-type') || '';
      const wantsJson = ct.includes('application/json') || (request.headers.get('accept') || '').includes('application/json');
      const ip = request.headers.get('cf-connecting-ip') || 'unknown';
      const wlRlKey = `wl_rl:${ip}`;
      const rl = (await kvGetJson(env.BILLING_KV, wlRlKey)) || { count: 0 };
      if (rl.count >= MAX_CLAIM_FAILURES) {
        const msg = 'Too many waitlist submissions. Please wait 10 minutes.';
        if (wantsJson) return corsJson({ error: msg }, 429);
        return html(
          layoutHtml('Too Many Requests', `<h1>Too Many Submissions</h1><div class="err">${escHtml(msg)}</div><p><a class="btn" href="/">Back</a></p>`, env.SUPPORT_EMAIL),
          429,
        );
      }

      let email = '';
      let plan = 'pro_annual';
      let source = wantsJson ? 'website' : 'billing';
      if (ct.includes('application/json')) {
        const body = await request.json().catch(() => null);
        email = normalizeEmail(body && body.email);
        const rawPlan = String((body && body.plan) || '').trim().toLowerCase();
        if (WAITLIST_PLANS.has(rawPlan)) plan = rawPlan;
        if (body && typeof body.source === 'string' && body.source.trim()) source = cleanStr(body.source, 32);
      } else {
        const form = await request.formData().catch(() => null);
        email = normalizeEmail(form && form.get('email'));
        const rawPlan = String((form && form.get('plan')) || '').trim().toLowerCase();
        if (WAITLIST_PLANS.has(rawPlan)) plan = rawPlan;
      }

      if (!isValidEmail(email)) {
        const msg = 'Please enter a valid email address.';
        if (wantsJson) return corsJson({ error: msg }, 400);
        return html(
          layoutHtml('Invalid Email', `<h1>Invalid Email</h1><div class="err">${escHtml(msg)}</div><p><a class="btn" href="/">Try Again</a></p>`, env.SUPPORT_EMAIL),
          400,
        );
      }

      await kvPutJson(env.BILLING_KV, wlRlKey, { count: rl.count + 1 }, RATE_WINDOW_SEC);
      const kvKey = `waitlist:${email}`;
      const existing = await kvGetJson(env.BILLING_KV, kvKey);
      const entry = {
        email,
        plan,
        source,
        createdAt: existing && existing.createdAt ? existing.createdAt : nowSec,
        updatedAt: nowSec,
      };
      await kvPutJson(env.BILLING_KV, kvKey, entry, ORDER_TTL_SEC);

      if (wantsJson) {
        return corsJson({ ok: true, email, plan, alreadyJoined: Boolean(existing) });
      }
      return html(
        layoutHtml(
          "You're on the Waitlist",
          `<h1>You're on the Founders Waitlist</h1>
           <div class="ok">Saved <strong>${escHtml(email)}</strong> for <strong>${escHtml(WAITLIST_LABELS[plan] || plan)}</strong>. All Pro features are unlocked free in Chrome right now while live card checkout finishes approval.</div>
           <p><a class="btn" href="https://harsh-vavaiya.github.io/tickerline/#install" style="margin-right:10px">Install Free Beta</a><a class="btn btn-sec" href="https://harsh-vavaiya.github.io/tickerline/">Back to Website</a></p>`,
          env.SUPPORT_EMAIL,
        ),
      );
    }

    if (url.pathname === '/waitlist/export' && request.method === 'GET') {
      if (!env.BILLING_KV) return json({ error: 'Server misconfigured' }, 500);
      const adminSecret = String(env.ADMIN_KEY || env.DODO_API_KEY || '').trim();
      const auth = String(request.headers.get('authorization') || '');
      const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
      if (
        !adminSecret ||
        adminSecret.length < 20 ||
        !constantTimeEqualBytes(textEncoder.encode(token), textEncoder.encode(adminSecret))
      ) {
        return json({ error: 'Unauthorized' }, 401);
      }
      const rows = [];
      if (typeof env.BILLING_KV.list === 'function') {
        let cursor;
        do {
          const page = await env.BILLING_KV.list({ prefix: 'waitlist:', cursor });
          for (const k of page.keys || []) {
            const val = await kvGetJson(env.BILLING_KV, k.name);
            if (val) rows.push(val);
          }
          cursor = page.list_complete ? undefined : page.cursor;
        } while (cursor);
      }
      rows.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      return json({ count: rows.length, entries: rows });
    }

    return json({ error: 'Not found' }, 404);
  };
}

export default {
  fetch: createHandler(),
};
