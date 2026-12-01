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

  it('keeps beta unlocked while PRO_ENFORCED is false', () => {
    expect(L.PRO_ENFORCED).toBe(false);
    expect(L.isProActive({ valid: false })).toBe(true);
    expect(L.tierFor(null)).toBe('team');
    expect(L.canUse('qr', null)).toBe(true);
    expect(L.canUseTemplate('liquid', null)).toBe(true);
  });

  it('maps Free template ids to real templates in config.js', () => {
    for (const id of L.FREE_TEMPLATES) {
      expect(C.templateById(id), id).not.toBeNull();
    }
  });
});
