import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import '../extension/license.js';
import { createHandler } from '../billing/src/worker.js';

const L = globalThis.MeetStripLicense;

function makeKvMock() {
  const store = new Map();
  return {
    async get(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async put(key, val) {
      store.set(key, val);
    },
    async list({ prefix = '' } = {}) {
      const keys = [];
      for (const k of store.keys()) {
        if (k.startsWith(prefix)) keys.push({ name: k });
      }
      return { keys, list_complete: true };
    },
  };
}

function makeSignedWebhookHeaders(rawBody, secret, id = 'msg_1', tsSec = 1_750_000_000) {
  const rawSecret = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  const key = Buffer.from(rawSecret, 'base64');
  const sig = crypto.createHmac('sha256', key).update(`${id}.${tsSec}.${rawBody}`).digest('base64');
  return {
    'content-type': 'application/json',
    'webhook-id': id,
    'webhook-timestamp': String(tsSec),
    'webhook-signature': `v1,${sig}`,
  };
}

describe('billing worker (Dodo Payments + Ed25519)', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubB64 = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const privB64 = privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');
  const webhookSecret = `whsec_${crypto.randomBytes(32).toString('base64')}`;
  const nowSec = 1_750_000_000;
  const nowMs = nowSec * 1000;

  const productMap = {
    pdt_pro_yr: { tier: 'pro', seats: 1, days: 365, label: 'Pro Annual', priceLabel: '$39/yr' },
    pdt_team: { tier: 'team', seats: 10, days: 32, label: 'Team (10 seats)', priceLabel: '$39/mo' },
  };

  function makeEnv(kv = makeKvMock()) {
    return {
      BILLING_KV: kv,
      TL_PRIV_KEY: privB64,
      TL_PUB_KEY: pubB64,
      DODO_WEBHOOK_SECRET: webhookSecret,
      DODO_API_KEY: 'dodo_secret_test',
      DODO_ENV: 'test',
      PRODUCT_MAP_JSON: JSON.stringify(productMap),
      RESEND_API_KEY: 'resend_test',
      EMAIL_FROM: 'keys@tickerline.app',
    };
  }

  it('rejects forged signatures, missing headers, and stale replay timestamps', async () => {
    const handle = createHandler({ nowMs: () => nowMs });
    const env = makeEnv();
    const body = JSON.stringify({ type: 'payment.succeeded', data: { payment_id: 'pay_1' } });

    // Forged signature
    const badRes = await handle(
      new Request('https://pay.test/webhooks/dodo', {
        method: 'POST',
        headers: {
          'webhook-id': 'msg_bad',
          'webhook-timestamp': String(nowSec),
          'webhook-signature': 'v1,ZmFrZXNpZw==',
        },
        body,
      }),
      env,
    );
    expect(badRes.status).toBe(401);

    // Expired timestamp (> 300s old)
    const staleTs = nowSec - 600;
    const staleRes = await handle(
      new Request('https://pay.test/webhooks/dodo', {
        method: 'POST',
        headers: makeSignedWebhookHeaders(body, webhookSecret, 'msg_stale', staleTs),
        body,
      }),
      env,
    );
    expect(staleRes.status).toBe(401);
  });

  it('issues offline verifiable Ed25519 token on payment.succeeded and deduplicates replays', async () => {
    const emailCalls = [];
    const fetchMock = async (url, init) => {
      emailCalls.push({ url, init });
      return new Response('{}', { status: 200 });
    };
    const handle = createHandler({ fetchImpl: fetchMock, nowMs: () => nowMs });
    const env = makeEnv();

    const body = JSON.stringify({
      type: 'payment.succeeded',
      data: {
        payment_id: 'pay_123',
        status: 'succeeded',
        customer: { email: 'Alex@Acme.com' },
        product_cart: [{ product_id: 'pdt_pro_yr', quantity: 1 }],
        // Attempted client metadata privilege escalation must be ignored:
        metadata: { tier: 'team', seats: 999 },
      },
    });
    const headers = makeSignedWebhookHeaders(body, webhookSecret, 'msg_ok', nowSec);

    const res1 = await handle(new Request('https://pay.test/webhooks/dodo', { method: 'POST', headers, body }), env);
    expect(res1.status).toBe(200);
    expect(await res1.json()).toEqual({ received: true, issued: true });
    expect(emailCalls).toHaveLength(1);

    // Replay same webhook-id should be idempotent without re-sending email
    const res2 = await handle(new Request('https://pay.test/webhooks/dodo', { method: 'POST', headers, body }), env);
    expect(await res2.json()).toEqual({ received: true, duplicate: true });
    expect(emailCalls).toHaveLength(1);

    // Claiming with wrong email fails; matching email returns offline-verifiable TL1 token
    const badClaim = await handle(
      new Request('https://pay.test/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '1.2.3.4' },
        body: JSON.stringify({ order_id: 'pay_123', email: 'attacker@evil.com' }),
      }),
      env,
    );
    expect(badClaim.status).toBe(403);

    const goodClaim = await handle(
      new Request('https://pay.test/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '1.2.3.5' },
        body: JSON.stringify({ order_id: 'pay_123', email: 'alex@acme.com' }),
      }),
      env,
    );
    expect(goodClaim.status).toBe(200);
    const claimed = await goodClaim.json();
    const verified = await L.verifyToken(claimed.token, nowMs, pubB64);
    expect(verified.valid).toBe(true);
    expect(verified.tier).toBe('pro');
    expect(verified.seats).toBe(1);
    expect(verified.email).toBe('alex@acme.com');
  });

  it('revokes claims after refund or dispute webhooks and ignores spoofed GET /claim URLs', async () => {
    const handle = createHandler({ nowMs: () => nowMs });
    const env = makeEnv();

    // GET /claim?status=succeeded must NEVER return a key
    const spoofGet = await handle(
      new Request('https://pay.test/claim?status=succeeded&payment_id=pay_fake&email=hacker@x.com'),
      env,
    );
    expect(spoofGet.status).toBe(200);
    const spoofHtml = await spoofGet.text();
    expect(spoofHtml).not.toContain('TL1.');

    const payBody = JSON.stringify({
      type: 'payment.succeeded',
      data: {
        payment_id: 'pay_refund_me',
        status: 'succeeded',
        customer: { email: 'buyer@example.com' },
        product_cart: [{ product_id: 'pdt_team', quantity: 1 }],
      },
    });
    await handle(
      new Request('https://pay.test/webhooks/dodo', {
        method: 'POST',
        headers: makeSignedWebhookHeaders(payBody, webhookSecret, 'msg_pay', nowSec),
        body: payBody,
      }),
      env,
    );

    const refundBody = JSON.stringify({
      type: 'payment.refunded',
      data: { payment_id: 'pay_refund_me' },
    });
    const refRes = await handle(
      new Request('https://pay.test/webhooks/dodo', {
        method: 'POST',
        headers: makeSignedWebhookHeaders(refundBody, webhookSecret, 'msg_ref', nowSec),
        body: refundBody,
      }),
      env,
    );
    expect(await refRes.json()).toEqual({ received: true, revoked: true });

    const claimAfterRefund = await handle(
      new Request('https://pay.test/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '2.2.2.2' },
        body: JSON.stringify({ order_id: 'pay_refund_me', email: 'buyer@example.com' }),
      }),
      env,
    );
    expect(claimAfterRefund.status).toBe(403);
  });

  it('verifies directly with Dodo API fallback and rate-limits brute force claims', async () => {
    const fetchMock = async (url) => {
      if (url.endsWith('/payments/pay_live_999')) {
        return new Response(
          JSON.stringify({
            payment_id: 'pay_live_999',
            status: 'succeeded',
            customer: { email: 'fast@buyer.io' },
            product_cart: [{ product_id: 'pdt_pro_yr', quantity: 1 }],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    };
    const handle = createHandler({ fetchImpl: fetchMock, nowMs: () => nowMs });
    const env = makeEnv();

    // Direct API fallback works when webhook hasn't populated KV yet
    const okClaim = await handle(
      new Request('https://pay.test/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '3.3.3.3' },
        body: JSON.stringify({ order_id: 'pay_live_999', email: 'fast@buyer.io' }),
      }),
      env,
    );
    expect(okClaim.status).toBe(200);
    const { token } = await okClaim.json();
    expect((await L.verifyToken(token, nowMs, pubB64)).valid).toBe(true);

    // Rate limit kicks in after 10 failed claim attempts from one IP
    for (let i = 0; i < 10; i++) {
      const r = await handle(
        new Request('https://pay.test/claim', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': '9.9.9.9' },
          body: JSON.stringify({ order_id: `pay_guess_${i}`, email: 'attacker@evil.com' }),
        }),
        env,
      );
      expect(r.status).toBe(403);
    }
    const blocked = await handle(
      new Request('https://pay.test/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '9.9.9.9' },
        body: JSON.stringify({ order_id: 'pay_live_999', email: 'fast@buyer.io' }),
      }),
      env,
    );
    expect(blocked.status).toBe(429);
  });

  it('rejects unknown product IDs on /buy and creates Dodo sessions with server return_url', async () => {
    let seenCheckoutBody = null;
    const fetchMock = async (url, init) => {
      if (url.endsWith('/checkouts')) {
        seenCheckoutBody = JSON.parse(init.body);
        return new Response(JSON.stringify({ checkout_url: 'https://checkout.dodopayments.com/sess_1' }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    };
    const handle = createHandler({ fetchImpl: fetchMock, nowMs: () => nowMs });
    const env = makeEnv();

    const badBuy = await handle(
      new Request('https://pay.test/buy', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ product_id: 'pdt_hacked_free' }),
      }),
      env,
    );
    expect(badBuy.status).toBe(400);

    const goodBuy = await handle(
      new Request('https://pay.test/buy', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ product_id: 'pdt_pro_yr' }),
      }),
      env,
    );
    expect(goodBuy.status).toBe(200);
    expect(await goodBuy.json()).toEqual({ checkout_url: 'https://checkout.dodopayments.com/sess_1' });
    expect(seenCheckoutBody).toEqual({
      product_cart: [{ product_id: 'pdt_pro_yr', quantity: 1 }],
      return_url: 'https://pay.test/claim',
    });

    // Storefront CSP must permit form POST -> 303 redirect to Dodo checkout origins
    const home = await handle(new Request('https://pay.test/', { method: 'GET' }), env);
    expect(home.status).toBe(200);
    const csp = home.headers.get('Content-Security-Policy') || '';
    expect(csp).toContain('form-action');
    expect(csp).toContain('https://checkout.dodopayments.com');
    expect(csp).toContain('https://test.checkout.dodopayments.com');

    // Plan slugs used by docs/index.html resolve in both Test and Live maps via GET /buy?plan=...
    const slugBuy = await handle(new Request('https://pay.test/buy?plan=team', { method: 'GET' }), env);
    expect(slugBuy.status).toBe(303);
    expect(slugBuy.headers.get('location')).toBe('https://checkout.dodopayments.com/sess_1');
    expect(seenCheckoutBody.product_cart).toEqual([{ product_id: 'pdt_team', quantity: 1 }]);
  });

  it('redirects failed or cancelled Dodo returns from /claim back to payment with cached address retry', async () => {
    const checkoutBodies = [];
    const fetchMock = async (url, init) => {
      if (url.endsWith('/payments/pay_declined_1')) {
        return new Response(
          JSON.stringify({
            payment_id: 'pay_declined_1',
            status: 'failed',
            customer: { email: 'buyer@acme.com', name: 'Alex Rivera' },
            billing: {
              street: '123 Market St',
              city: 'San Francisco',
              state: 'CA',
              zipcode: '94105',
              country: 'US',
            },
            product_cart: [{ product_id: 'pdt_pro_yr', quantity: 1 }],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/checkouts')) {
        checkoutBodies.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ checkout_url: 'https://test.checkout.dodopayments.com/sess_retry' }), {
          status: 200,
        });
      }
      return new Response('{}', { status: 404 });
    };
    const handle = createHandler({ fetchImpl: fetchMock, nowMs: () => nowMs });
    const env = makeEnv();

    const failedReturn = await handle(
      new Request('https://pay.test/claim?payment_id=pay_declined_1&status=failed', { method: 'GET' }),
      env,
    );
    expect(failedReturn.status).toBe(303);
    expect(failedReturn.headers.get('Location')).toBe('https://pay.test/?payment_status=failed&product_id=pdt_pro_yr');
    const setCookie = failedReturn.headers.get('Set-Cookie') || '';
    expect(setCookie).toContain('tl_prefill=');

    const cookiePair = setCookie.split(';')[0];
    const retryHome = await handle(
      new Request('https://pay.test/?payment_status=failed&product_id=pdt_pro_yr', {
        method: 'GET',
        headers: { cookie: cookiePair },
      }),
      env,
    );
    expect(retryHome.status).toBe(200);
    expect(retryHome.headers.get('Set-Cookie')).toContain('Max-Age=0');
    const retryHtml = await retryHome.text();
    expect(retryHtml).toContain('Payment failed or was declined.');
    expect(retryHtml).toContain('Retry Pro Annual');
    expect(retryHtml).toContain('tl_checkout_profile');
    expect(retryHtml).toContain('123 Market St');

    const prefillPayload = {
      customer: { email: 'buyer@acme.com', name: 'Alex Rivera' },
      billing_address: {
        street: '123 Market St',
        city: 'San Francisco',
        state: 'CA',
        zipcode: '94105',
        country: 'US',
      },
    };
    const retryBuy = await handle(
      new Request('https://pay.test/buy', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          product_id: 'pdt_pro_yr',
          prefill: JSON.stringify(prefillPayload),
        }).toString(),
      }),
      env,
    );
    expect(retryBuy.status).toBe(303);
    expect(retryBuy.headers.get('Location')).toBe('https://test.checkout.dodopayments.com/sess_retry');
    expect(checkoutBodies[0]).toEqual({
      product_cart: [{ product_id: 'pdt_pro_yr', quantity: 1 }],
      return_url: 'https://pay.test/claim',
      customer: prefillPayload.customer,
      billing_address: prefillPayload.billing_address,
    });

    const claimFailedForm = await handle(
      new Request('https://pay.test/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '4.4.4.4' },
        body: new URLSearchParams({ order_id: 'pay_declined_1', email: 'buyer@acme.com' }).toString(),
      }),
      env,
    );
    expect(claimFailedForm.status).toBe(403);
    const claimFailedHtml = await claimFailedForm.text();
    expect(claimFailedHtml).toContain('Retry Pro Annual Payment');
    expect(claimFailedHtml).toContain('123 Market St');
  });

  it('prevents un-revoking cancelled subscriptions, mints fresh renewal tokens, and rejects malformed claim IDs', async () => {
    const fetchMock = async (url) => {
      if (url.endsWith('/payments/pay_late_1')) {
        return new Response(
          JSON.stringify({
            payment_id: 'pay_late_1',
            subscription_id: 'sub_rev_1',
            status: 'succeeded',
            customer: { email: 'sub@acme.com' },
            product_cart: [{ product_id: 'pdt_pro_yr', quantity: 1 }],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    };
    const handle = createHandler({ fetchImpl: fetchMock, nowMs: () => nowMs });
    const env = makeEnv();

    // 1. Expired subscription must stay revoked even if a late payment.succeeded arrives
    const expireBody = JSON.stringify({
      type: 'subscription.expired',
      data: { subscription_id: 'sub_rev_1' },
    });
    await handle(
      new Request('https://pay.test/webhooks/dodo', {
        method: 'POST',
        headers: makeSignedWebhookHeaders(expireBody, webhookSecret, 'msg_sub_expire', nowSec),
        body: expireBody,
      }),
      env,
    );

    const latePayBody = JSON.stringify({
      type: 'payment.succeeded',
      data: {
        payment_id: 'pay_late_1',
        subscription_id: 'sub_rev_1',
        status: 'succeeded',
        customer: { email: 'sub@acme.com' },
        product_cart: [{ product_id: 'pdt_pro_yr', quantity: 1 }],
      },
    });
    const lateRes = await handle(
      new Request('https://pay.test/webhooks/dodo', {
        method: 'POST',
        headers: makeSignedWebhookHeaders(latePayBody, webhookSecret, 'msg_sub_late', nowSec),
        body: latePayBody,
      }),
      env,
    );
    expect(await lateRes.json()).toEqual({ received: true, revoked: true });

    const blockedClaim = await handle(
      new Request('https://pay.test/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '5.5.5.5' },
        body: JSON.stringify({ order_id: 'pay_late_1', email: 'sub@acme.com' }),
      }),
      env,
    );
    expect(blockedClaim.status).toBe(403);

    // 2. Active subscription renewal must issue a fresh token with updated expiry
    const period1 = new Date((nowSec + 86400 * 30) * 1000).toISOString();
    const period2 = new Date((nowSec + 86400 * 60) * 1000).toISOString();
    const actBody = JSON.stringify({
      type: 'subscription.active',
      data: {
        payment_id: 'pay_sub_ok',
        subscription_id: 'sub_ok_1',
        status: 'active',
        current_period_end: period1,
        customer: { email: 'renew@acme.com' },
        product_cart: [{ product_id: 'pdt_pro_yr', quantity: 1 }],
      },
    });
    await handle(
      new Request('https://pay.test/webhooks/dodo', {
        method: 'POST',
        headers: makeSignedWebhookHeaders(actBody, webhookSecret, 'msg_sub_act', nowSec),
        body: actBody,
      }),
      env,
    );
    const firstClaim = await (
      await handle(
        new Request('https://pay.test/claim', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': '6.6.6.6' },
          body: JSON.stringify({ order_id: 'sub_ok_1', email: 'renew@acme.com' }),
        }),
        env,
      )
    ).json();

    const renewBody = JSON.stringify({
      type: 'subscription.renewed',
      data: {
        payment_id: 'pay_sub_ok',
        subscription_id: 'sub_ok_1',
        status: 'active',
        current_period_end: period2,
        customer: { email: 'renew@acme.com' },
        product_cart: [{ product_id: 'pdt_pro_yr', quantity: 1 }],
      },
    });
    await handle(
      new Request('https://pay.test/webhooks/dodo', {
        method: 'POST',
        headers: makeSignedWebhookHeaders(renewBody, webhookSecret, 'msg_sub_ren', nowSec),
        body: renewBody,
      }),
      env,
    );
    const secondClaim = await (
      await handle(
        new Request('https://pay.test/claim', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': '6.6.6.6' },
          body: JSON.stringify({ order_id: 'sub_ok_1', email: 'renew@acme.com' }),
        }),
        env,
      )
    ).json();
    expect(secondClaim.exp).toBeGreaterThan(firstClaim.exp);
    expect(secondClaim.token).not.toBe(firstClaim.token);

    // 3. Reject malformed order IDs before KV/API calls
    const badIdRes = await handle(
      new Request('https://pay.test/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '7.7.7.7' },
        body: JSON.stringify({ order_id: '../etc/passwd', email: 'a@b.com' }),
      }),
      env,
    );
    expect(badIdRes.status).toBe(400);
  });

  it('cross-revokes linked ord:/sub: records, reads next_billing_date without double-email, blocks PII leak on GET /claim, and renders HTML 429', async () => {
    const emailCalls = [];
    const fetchMock = async (url, init) => {
      if (url === 'https://api.resend.com/emails') {
        emailCalls.push({ url, body: JSON.parse(init.body) });
        return new Response('{}', { status: 200 });
      }
      if (url.endsWith('/subscriptions/sub_ooo_1')) {
        return new Response(
          JSON.stringify({
            subscription_id: 'sub_ooo_1',
            status: 'active',
            customer: { email: 'ooo@acme.com' },
            product_id: 'pdt_pro_yr',
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/payments/pay_victim_ok')) {
        return new Response(
          JSON.stringify({
            payment_id: 'pay_victim_ok',
            status: 'succeeded',
            customer: { email: 'victim@acme.com', name: 'Victim' },
            billing: { street: '742 Evergreen', city: 'Springfield', state: 'OR', zipcode: '97477', country: 'US' },
            product_cart: [{ product_id: 'pdt_pro_yr', quantity: 1 }],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    };
    const handle = createHandler({ fetchImpl: fetchMock, nowMs: () => nowMs });
    const env = makeEnv();

    // F1: payment.succeeded links pay_1 <-> sub_1; revoking ONLY sub_1 blocks POST /claim for pay_1 (and vice versa)
    const p1 = JSON.stringify({
      type: 'payment.succeeded',
      data: { payment_id: 'pay_x1', subscription_id: 'sub_x1', status: 'succeeded', customer: { email: 'a@b.com' }, product_id: 'pdt_pro_yr' },
    });
    await handle(new Request('https://pay.test/webhooks/dodo', { method: 'POST', headers: makeSignedWebhookHeaders(p1, webhookSecret, 'fx1', nowSec), body: p1 }), env);
    // F3: subscription.active immediately follows with next_billing_date 100d out -> updates exp WITHOUT duplicate welcome email
    const nextBilling = new Date((nowSec + 86400 * 100) * 1000).toISOString();
    const s1 = JSON.stringify({
      type: 'subscription.active',
      data: { payment_id: 'pay_x1', subscription_id: 'sub_x1', status: 'active', next_billing_date: nextBilling, customer: { email: 'a@b.com' }, product_id: 'pdt_pro_yr' },
    });
    await handle(new Request('https://pay.test/webhooks/dodo', { method: 'POST', headers: makeSignedWebhookHeaders(s1, webhookSecret, 'fx2', nowSec), body: s1 }), env);
    expect(emailCalls).toHaveLength(1);
    expect(emailCalls[0].body.text).toContain('Kit & License tab');

    // Early subscription.cancelled before claim still falls back to Dodo API and preserves cancelAtPeriodEnd
    const earlyCanc = JSON.stringify({ type: 'subscription.cancelled', data: { subscription_id: 'sub_ooo_1' } });
    await handle(new Request('https://pay.test/webhooks/dodo', { method: 'POST', headers: makeSignedWebhookHeaders(earlyCanc, webhookSecret, 'fx_ooo', nowSec), body: earlyCanc }), env);
    const oooClaim = await handle(
      new Request('https://pay.test/claim', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '8.8.8.9' }, body: JSON.stringify({ order_id: 'sub_ooo_1', email: 'ooo@acme.com' }) }),
      env,
    );
    expect(oooClaim.status).toBe(200);
    const oooStored = JSON.parse(await env.BILLING_KV.get('sub:sub_ooo_1'));
    expect(oooStored.cancelAtPeriodEnd).toBe(true);

    const claimedExp = await (await handle(
      new Request('https://pay.test/claim', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '8.8.8.1' }, body: JSON.stringify({ order_id: 'sub_x1', email: 'a@b.com' }) }),
      env,
    )).json();
    expect(claimedExp.exp).toBe(Date.parse(nextBilling) + 3 * 86400 * 1000);

    // F8: subscription.cancelled keeps paid period claimable until subscription.expired
    const canc = JSON.stringify({ type: 'subscription.cancelled', data: { subscription_id: 'sub_x1' } });
    await handle(new Request('https://pay.test/webhooks/dodo', { method: 'POST', headers: makeSignedWebhookHeaders(canc, webhookSecret, 'fx3', nowSec), body: canc }), env);
    const stillClaimable = await handle(
      new Request('https://pay.test/claim', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '8.8.8.2' }, body: JSON.stringify({ order_id: 'pay_x1', email: 'a@b.com' }) }),
      env,
    );
    expect(stillClaimable.status).toBe(200);

    // Expire sub_x1 WITHOUT payment_id -> must also block pay_x1 on POST /claim!
    const exp1 = JSON.stringify({ type: 'subscription.expired', data: { subscription_id: 'sub_x1' } });
    await handle(new Request('https://pay.test/webhooks/dodo', { method: 'POST', headers: makeSignedWebhookHeaders(exp1, webhookSecret, 'fx4', nowSec), body: exp1 }), env);
    const blockedPay1 = await handle(
      new Request('https://pay.test/claim', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '8.8.8.3' }, body: JSON.stringify({ order_id: 'pay_x1', email: 'a@b.com' }) }),
      env,
    );
    expect(blockedPay1.status).toBe(403);

    // F1 direction 2: refund ONLY pay_x2 -> must block sub_x2 on POST /claim
    const p2 = JSON.stringify({
      type: 'payment.succeeded',
      data: { payment_id: 'pay_x2', subscription_id: 'sub_x2', status: 'succeeded', customer: { email: 'b@b.com' }, product_id: 'pdt_pro_yr' },
    });
    await handle(new Request('https://pay.test/webhooks/dodo', { method: 'POST', headers: makeSignedWebhookHeaders(p2, webhookSecret, 'fx5', nowSec), body: p2 }), env);
    const ref2 = JSON.stringify({ type: 'refund.succeeded', data: { payment_id: 'pay_x2' } });
    await handle(new Request('https://pay.test/webhooks/dodo', { method: 'POST', headers: makeSignedWebhookHeaders(ref2, webhookSecret, 'fx6', nowSec), body: ref2 }), env);
    const blockedSub2 = await handle(
      new Request('https://pay.test/claim', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '8.8.8.4' }, body: JSON.stringify({ order_id: 'sub_x2', email: 'b@b.com' }) }),
      env,
    );
    expect(blockedSub2.status).toBe(403);

    // F2: GET /claim?status=failed&payment_id=<succeeded payment> must NOT emit tl_prefill cookie
    const leakTry = await handle(
      new Request('https://pay.test/claim?status=failed&payment_id=pay_victim_ok', { method: 'GET', headers: { 'cf-connecting-ip': '8.8.8.5' } }),
      env,
    );
    expect(leakTry.status).toBe(303);
    expect(leakTry.headers.get('Set-Cookie')).toBeNull();

    // F7: Browser HTML form submission hitting rate limit returns styled HTML 429, not raw JSON
    for (let i = 0; i < 10; i++) {
      await handle(
        new Request('https://pay.test/claim', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '8.8.8.6' },
          body: 'order_id=pay_missing&email=x@y.com',
        }),
        env,
      );
    }
    const html429 = await handle(
      new Request('https://pay.test/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '8.8.8.6' },
        body: 'order_id=pay_missing&email=x@y.com',
      }),
      env,
    );
    expect(html429.status).toBe(429);
    expect(html429.headers.get('content-type')).toContain('text/html');
    expect(await html429.text()).toContain('Back to Plans');
  });

  it('enforces hybrid seat limits, releases seats on /deactivate, blocks post-claim refunds on /verify, and pushes renewal tokens', async () => {
    const productMapWithLife = {
      ...productMap,
      pdt_pro_life: { tier: 'pro', seats: 1, days: null, label: 'Pro Lifetime', priceLabel: '$49 once' },
    };
    const handle = createHandler({ nowMs: () => nowMs });
    const env = { ...makeEnv(), PRODUCT_MAP_JSON: JSON.stringify(productMapWithLife) };

    // 1. Purchase & claim Pro Lifetime (exp: null)
    const buyBody = JSON.stringify({
      type: 'payment.succeeded',
      data: { payment_id: 'pay_life_1', status: 'succeeded', customer: { email: 'life@acme.com' }, product_id: 'pdt_pro_life' },
    });
    await handle(new Request('https://pay.test/webhooks/dodo', { method: 'POST', headers: makeSignedWebhookHeaders(buyBody, webhookSecret, 'hyb_1', nowSec), body: buyBody }), env);
    const { token: lifeTok } = await (await handle(
      new Request('https://pay.test/claim', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '9.9.9.1' }, body: JSON.stringify({ order_id: 'pay_life_1', email: 'life@acme.com' }) }),
      env,
    )).json();

    // 2. Pro allows up to 2 device seats and signs TL2 lease verifiable by extension/license.js
    const v1 = await handle(new Request('https://pay.test/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: lifeTok, deviceId: 'tl_dev_alpha_1' }) }), env);
    expect(v1.status).toBe(200);
    const j1 = await v1.json();
    expect(j1.valid).toBe(true);
    expect(j1.activeSeats).toBe(1);
    expect(j1.seatLimit).toBe(2);
    const lease1 = await L.verifyLease(j1.leaseToken, 'pay_life_1', 'tl_dev_alpha_1', nowMs, pubB64);
    expect(lease1.valid).toBe(true);
    expect(lease1.seatLimit).toBe(2);

    const v2 = await handle(new Request('https://pay.test/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: lifeTok, deviceId: 'tl_dev_beta_2' }) }), env);
    expect(v2.status).toBe(200);
    expect((await v2.json()).activeSeats).toBe(2);

    // 3rd device must hit 403 seat_limit
    const v3 = await handle(new Request('https://pay.test/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: lifeTok, deviceId: 'tl_dev_gamma_3' }) }), env);
    expect(v3.status).toBe(403);
    expect(await v3.json()).toEqual({ valid: false, reason: 'seat_limit', activeSeats: 2, seatLimit: 2 });

    // Deactivate device 1 -> device 3 can now claim the freed seat
    const deact = await handle(new Request('https://pay.test/deactivate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: lifeTok, deviceId: 'tl_dev_alpha_1' }) }), env);
    expect(deact.status).toBe(200);
    expect((await deact.json()).activeSeats).toBe(1);

    const v3Retry = await handle(new Request('https://pay.test/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: lifeTok, deviceId: 'tl_dev_gamma_3' }) }), env);
    expect(v3Retry.status).toBe(200);
    expect((await v3Retry.json()).activeSeats).toBe(2);

    // 3. Refunding Lifetime AFTER claim blocks future /verify calls immediately even though token exp is null
    const refBody = JSON.stringify({ type: 'refund.succeeded', data: { payment_id: 'pay_life_1' } });
    await handle(new Request('https://pay.test/webhooks/dodo', { method: 'POST', headers: makeSignedWebhookHeaders(refBody, webhookSecret, 'hyb_2', nowSec), body: refBody }), env);
    const vPostRefund = await handle(new Request('https://pay.test/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: lifeTok, deviceId: 'tl_dev_gamma_3' }) }), env);
    expect(vPostRefund.status).toBe(403);
    expect(await vPostRefund.json()).toEqual({ valid: false, reason: 'revoked' });

    // 4. Subscription renewal pushes refreshedToken on /verify + Team allows 10 devices and blocks 11th
    const teamSub = JSON.stringify({ type: 'payment.succeeded', data: { payment_id: 'pay_tm_1', subscription_id: 'sub_tm_1', status: 'succeeded', customer: { email: 'team@acme.com' }, product_id: 'pdt_team' } });
    await handle(new Request('https://pay.test/webhooks/dodo', { method: 'POST', headers: makeSignedWebhookHeaders(teamSub, webhookSecret, 'hyb_3', nowSec), body: teamSub }), env);
    const { token: teamTok1 } = await (await handle(
      new Request('https://pay.test/claim', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '9.9.9.2' }, body: JSON.stringify({ order_id: 'sub_tm_1', email: 'team@acme.com' }) }),
      env,
    )).json();

    for (let i = 1; i <= 10; i++) {
      const vr = await handle(new Request('https://pay.test/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: teamTok1, deviceId: `tl_team_dev_${i}` }) }), env);
      expect(vr.status).toBe(200);
    }
    const v11 = await handle(new Request('https://pay.test/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: teamTok1, deviceId: 'tl_team_dev_11' }) }), env);
    expect(v11.status).toBe(403);
    expect((await v11.json()).reason).toBe('seat_limit');

    // Renewal updates sub:sub_tm_1 token -> /verify on team_dev_1 returns refreshedToken automatically
    const renNext = new Date((nowSec + 86400 * 65) * 1000).toISOString();
    const renBody = JSON.stringify({ type: 'subscription.renewed', data: { payment_id: 'pay_tm_2', subscription_id: 'sub_tm_1', status: 'active', next_billing_date: renNext, customer: { email: 'team@acme.com' }, product_id: 'pdt_team' } });
    await handle(new Request('https://pay.test/webhooks/dodo', { method: 'POST', headers: makeSignedWebhookHeaders(renBody, webhookSecret, 'hyb_4', nowSec), body: renBody }), env);
    const vrRen = await handle(new Request('https://pay.test/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: teamTok1, deviceId: 'tl_team_dev_1' }) }), env);
    const renJson = await vrRen.json();
    expect(vrRen.status).toBe(200);
    expect(renJson.refreshedToken).toBeTruthy();
    expect(renJson.refreshedToken).not.toBe(teamTok1);
  });

  it('serves waitlist page when WAITLIST_MODE=true, validates & rate-limits /waitlist, and protects /waitlist/export', async () => {
    const handle = createHandler({ nowMs: () => nowMs });
    const env = { ...makeEnv(), WAITLIST_MODE: 'true' };

    const home = await handle(new Request('https://pay.test/?plan=pro_lifetime', { method: 'GET' }), env);
    expect(home.status).toBe(200);
    const homeBody = await home.text();
    expect(homeBody).toContain('Join Tickerline Pro Waitlist');

    const buyRedirect = await handle(new Request('https://pay.test/buy?plan=team', { method: 'GET' }), env);
    expect(buyRedirect.status).toBe(303);
    expect(buyRedirect.headers.get('location')).toBe('https://pay.test/?plan=team#waitlist');

    const badEmail = await handle(
      new Request('https://pay.test/waitlist', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.0.0.1' },
        body: JSON.stringify({ email: 'not-an-email', plan: 'pro_annual' }),
      }),
      env,
    );
    expect(badEmail.status).toBe(400);

    const join1 = await handle(
      new Request('https://pay.test/waitlist', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.0.0.1' },
        body: JSON.stringify({ email: 'Founder@Acme.io', plan: 'pro_lifetime', source: 'website' }),
      }),
      env,
    );
    expect(join1.status).toBe(200);
    expect(await join1.json()).toEqual({ ok: true, email: 'founder@acme.io', plan: 'pro_lifetime', alreadyJoined: false });

    const joinDup = await handle(
      new Request('https://pay.test/waitlist', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.0.0.1' },
        body: JSON.stringify({ email: 'founder@acme.io', plan: 'pro_annual' }),
      }),
      env,
    );
    expect(joinDup.status).toBe(200);
    expect((await joinDup.json()).alreadyJoined).toBe(true);

    // Rate limit waitlist submissions after 10 requests
    for (let i = 0; i < 8; i++) {
      await handle(
        new Request('https://pay.test/waitlist', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.0.0.1' },
          body: JSON.stringify({ email: `u${i}@acme.io`, plan: 'pro_annual' }),
        }),
        env,
      );
    }
    const rlBlocked = await handle(
      new Request('https://pay.test/waitlist', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.0.0.1' },
        body: JSON.stringify({ email: 'u99@acme.io', plan: 'pro_annual' }),
      }),
      env,
    );
    expect(rlBlocked.status).toBe(429);

    // Admin export requires matching secret
    const unauth = await handle(new Request('https://pay.test/waitlist/export', { method: 'GET' }), env);
    expect(unauth.status).toBe(401);

    const authEnv = { ...env, ADMIN_KEY: 'super_secret_admin_token_12345' };
    const exported = await handle(
      new Request('https://pay.test/waitlist/export', {
        method: 'GET',
        headers: { authorization: 'Bearer super_secret_admin_token_12345' },
      }),
      authEnv,
    );
    expect(exported.status).toBe(200);
    const expJson = await exported.json();
    expect(expJson.count).toBeGreaterThanOrEqual(1);
    expect(expJson.entries.some((r) => r.email === 'founder@acme.io')).toBe(true);
  });

  it('forwards valid discount codes on /buy and falls back cleanly when Dodo rejects an expired code', async () => {
    const sent = [];
    let attempt = 0;
    const handle = createHandler({
      nowMs: () => nowMs,
      fetchImpl: async (_url, init) => {
        attempt += 1;
        sent.push(JSON.parse(init.body));
        if (attempt === 2) {
          return new Response(JSON.stringify({ message: 'discount usage limit exceeded' }), { status: 422 });
        }
        return new Response(JSON.stringify({ checkout_url: 'https://checkout.dodopayments.com/sess_disc' }), { status: 200 });
      },
    });
    const env = makeEnv();

    const ok = await handle(new Request('https://pay.test/buy?plan=pro_annual&discount=founder50', { method: 'GET' }), env);
    expect(ok.status).toBe(303);
    expect(sent[0].discount_code).toBe('FOUNDER50');

    const fallback = await handle(new Request('https://pay.test/buy?plan=pro_annual&discount=FOUNDER50', { method: 'GET' }), env);
    expect(fallback.status).toBe(303);
    expect(sent[1].discount_code).toBe('FOUNDER50');
    expect(sent[2].discount_code).toBeUndefined();
  });
});
