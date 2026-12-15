import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import '../extension/config.js';
import '../extension/license.js';

const L = globalThis.MeetStripLicense;
const C = globalThis.MeetStripConfig;

const b64Url = (buf) =>
  Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

describe('MeetStripLicense (offline Ed25519)', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubB64 = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');

  function sign(payloadObj) {
    const payload = Buffer.from(JSON.stringify(payloadObj), 'utf8');
    const sig = crypto.sign(null, payload, privateKey);
    return `TL1.${b64Url(payload)}.${b64Url(sig)}`;
  }

  it('verifies a valid Ed25519 license token offline', async () => {
    const token = sign({ tier: 'pro', email: 'alex@acme.com', seats: 1, exp: null });
    const res = await L.verifyToken(token, Date.now(), pubB64);
    expect(res).toEqual({
      valid: true,
      tier: 'pro',
      email: 'alex@acme.com',
      seats: 1,
      exp: null,
    });
  });

  it('rejects a tampered payload or signature', async () => {
    const token = sign({ tier: 'pro', email: 'alex@acme.com', seats: 1, exp: null });
    const parts = token.split('.');
    const tamperedPayload = b64Url(Buffer.from(JSON.stringify({ tier: 'team', seats: 99 })));
    const res = await L.verifyToken(`TL1.${tamperedPayload}.${parts[2]}`, Date.now(), pubB64);
    expect(res.valid).toBe(false);
    expect(res.reason).toBe('signature');
  });

  it('rejects an expired token', async () => {
    const now = 1_700_000_000_000;
    const token = sign({ tier: 'pro', exp: now - 1000 });
    const res = await L.verifyToken(token, now, pubB64);
    expect(res.valid).toBe(false);
    expect(res.reason).toBe('expired');
  });

  it('rejects malformed tokens cleanly', async () => {
    expect((await L.verifyToken('', Date.now(), pubB64)).reason).toBe('empty');
    expect((await L.verifyToken('bad-token', Date.now(), pubB64)).reason).toBe('format');
  });

  it('enforces Pro gating by default when PRO_ENFORCED is true and unlocks only with explicit enforce=false', () => {
    expect(L.PRO_ENFORCED).toBe(true);
    expect(L.CHECKOUT_URL).toBe('https://tickerline-billing.tickerline.workers.dev/');
    expect(L.isProActive({ valid: false })).toBe(false);
    expect(L.tierFor(null)).toBe('free');
    expect(L.canUse('qr', null)).toBe(false);
    expect(L.canUseTemplate('liquid', null)).toBe(false);

    expect(L.isProActive({ valid: false }, false)).toBe(true);
    expect(L.tierFor(null, false)).toBe('team');
    expect(L.canUse('qr', null, false)).toBe(true);
    expect(L.canUseTemplate('liquid', null, false)).toBe(true);
  });

  it('maps Free template ids to real templates in config.js', () => {
    for (const id of L.FREE_TEMPLATES) {
      expect(C.templateById(id), id).not.toBeNull();
    }
  });

  it('freezes MeetStripLicense API and embeds production SPKI public key', () => {
    expect(Object.isFrozen(L)).toBe(true);
    expect(typeof L.PUBLIC_KEY_SPKI_B64).toBe('string');
    expect(L.PUBLIC_KEY_SPKI_B64.length).toBeGreaterThan(20);
  });

  it('rejects tampered tier, negative/NaN exp, and oversized tokens', async () => {
    const badTier = sign({ tier: 'enterprise', email: 'a@b.com', seats: 99, exp: null });
    expect((await L.verifyToken(badTier, Date.now(), pubB64)).reason).toBe('invalid');

    const badExp = sign({ tier: 'pro', exp: -5 });
    expect((await L.verifyToken(badExp, Date.now(), pubB64)).reason).toBe('invalid');
    const boolExp = sign({ tier: 'pro', exp: false });
    expect((await L.verifyToken(boolExp, Date.now(), pubB64)).reason).toBe('invalid');
    const emptyExp = sign({ tier: 'pro', exp: '' });
    expect((await L.verifyToken(emptyExp, Date.now(), pubB64)).reason).toBe('invalid');

    const huge = `TL1.${'a'.repeat(5000)}.${'b'.repeat(90)}`;
    expect((await L.verifyToken(huge, Date.now(), pubB64)).reason).toBe('format');
  });

  it('enforces tier locks and sanitizeForTier when enforce=true', () => {
    expect(L.isProActive(null, true)).toBe(false);
    expect(L.tierFor(null, true)).toBe('free');
    expect(L.canUse('qr', null, true)).toBe(false);
    expect(L.canUseTemplate('liquid', null, true)).toBe(false);
    expect(L.canUseTemplate('keynote', null, true)).toBe(true);

    const proRes = { valid: true, tier: 'pro', seats: 1 };
    expect(L.canUse('qr', proRes, true)).toBe(true);
    expect(L.canUse('team_seats', proRes, true)).toBe(false);
    expect(L.canUse('team_seats', { valid: true, tier: 'team', seats: 5 }, true)).toBe(true);

    const tampered = {
      enabled: true,
      qrUrl: 'https://cal.com/hacker',
      logo: 'data:image/png;base64,AAAA',
      top: { fill: 'liquid', items: ['Hi'] },
      bottom: { fill: 'solid', items: ['Sub'] },
    };
    const sanitized = L.sanitizeForTier(tampered, null, true);
    expect(sanitized.qrUrl).toBe('');
    expect(sanitized.logo).toBeNull();
    expect(sanitized.watermark).toBe(true);
    expect(sanitized.top.fill).toBe('glass');
    expect(sanitized.bottom.fill).toBe('solid');
    expect(L.sanitizeForTier(tampered, proRes, true)).toBe(tampered);
    expect(L.sanitizeForTier({ ...sanitized }, proRes, true).watermark).toBe(false);
  });

  it('verifies signed TL2 leases and resolves hybrid online/offline grace states safely', async () => {
    const now = 1_750_000_000_000;
    const tok = sign({ jti: 'pay_h1', tier: 'pro', email: 'h@acme.com', seats: 1, exp: null });
    const tokRes = await L.verifyToken(tok, now, pubB64);

    function signLease(obj) {
      const payload = Buffer.from(JSON.stringify(obj), 'utf8');
      const sig = crypto.sign(null, payload, privateKey);
      return `TL2.${b64Url(payload)}.${b64Url(sig)}`;
    }

    const leaseTok = signLease({
      v: 2,
      kind: 'lease',
      jti: 'pay_h1',
      deviceId: 'tl_dev_123456',
      checkedAt: now,
      leaseUntil: now + 7 * 86400 * 1000,
      activeSeats: 1,
      seatLimit: 2,
    });
    const leaseRes = await L.verifyLease(leaseTok, 'pay_h1', 'tl_dev_123456', now + 86400_000, pubB64);
    expect(leaseRes.valid).toBe(true);

    // Valid lease grants Pro within 7d offline window
    const active = L.resolveEffectiveLicense({ tokenResult: tokRes, leaseResult: leaseRes, deviceId: 'tl_dev_123456', enforce: true });
    expect(active.valid).toBe(true);
    expect(active.tier).toBe('pro');

    // Different deviceId or missing lease rejects when enforce=true
    const wrongDev = await L.verifyLease(leaseTok, 'pay_h1', 'tl_dev_other', now, pubB64);
    expect(wrongDev.valid).toBe(false);
    expect(L.resolveEffectiveLicense({ tokenResult: tokRes, leaseResult: wrongDev, deviceId: 'tl_dev_other', enforce: true }).reason).toBe('verify_required');

    // Expired lease (>7d offline) triggers lease_expired
    const expiredLease = await L.verifyLease(leaseTok, 'pay_h1', 'tl_dev_123456', now + 8 * 86400 * 1000, pubB64);
    expect(L.resolveEffectiveLicense({ tokenResult: tokRes, leaseResult: expiredLease, deviceId: 'tl_dev_123456', enforce: true }).reason).toBe('lease_expired');

    // Server revocation status immediately locks out even within lease window
    const revoked = L.resolveEffectiveLicense({
      tokenResult: tokRes,
      leaseResult: leaseRes,
      onlineState: { status: 'revoked', checkedAt: now },
      deviceId: 'tl_dev_123456',
      enforce: true,
    });
    expect(revoked.valid).toBe(false);
    expect(revoked.reason).toBe('revoked');
  });
});
