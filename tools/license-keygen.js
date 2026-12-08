/*
 * Offline Ed25519 keypair & license token generator for Tickerline Pro/Teams.
 *
 * Usage:
 *   node tools/license-keygen.js --init
 *   TL_PRIV_KEY="<base64 pkcs8>" node tools/license-keygen.js --issue --email buyer@acme.com --tier pro --days 365
 */
import crypto from 'node:crypto';

function arg(name) {
  const idx = process.argv.indexOf(name);
  return idx >= 0 && idx + 1 < process.argv.length ? process.argv[idx + 1] : null;
}

const b64Url = (buf) =>
  Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

if (process.argv.includes('--init')) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const spki = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const pkcs8 = privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');
  console.log('PUBLIC_KEY_SPKI_B64 (paste into extension/license.js):');
  console.log(spki);
  console.log('\nTL_PRIV_KEY (keep secret — store in LemonSqueezy/Gumroad webhook env):');
  console.log(pkcs8);
} else if (process.argv.includes('--issue')) {
  const privB64 = process.env.TL_PRIV_KEY;
  if (!privB64) {
    console.error('Set TL_PRIV_KEY env var (PKCS8 base64 from --init).');
    process.exit(1);
  }
  const email = (arg('--email') || '').trim();
  const tier = arg('--tier') || 'pro';
  if (tier !== 'pro' && tier !== 'team') {
    console.error('--tier must be "pro" or "team".');
    process.exit(1);
  }
  const seatsRaw = arg('--seats');
  const seats = seatsRaw == null ? 1 : Number(seatsRaw);
  if (!Number.isInteger(seats) || seats < 1 || seats > 1000) {
    console.error('--seats must be an integer between 1 and 1000.');
    process.exit(1);
  }
  const daysRaw = arg('--days');
  let exp = null;
  if (daysRaw !== null) {
    const days = Number(daysRaw);
    if (!Number.isFinite(days) || days <= 0) {
      console.error('--days must be a positive number (omit --days for a lifetime token).');
      process.exit(1);
    }
    exp = Math.round(Date.now() + days * 86400 * 1000);
  }
  const payload = Buffer.from(JSON.stringify({ tier, email, seats, exp }), 'utf8');
  const key = crypto.createPrivateKey({
    key: Buffer.from(privB64, 'base64'),
    format: 'der',
    type: 'pkcs8',
  });
  const sig = crypto.sign(null, payload, key);
  console.log(`TL1.${b64Url(payload)}.${b64Url(sig)}`);
} else {
  console.log('Usage:\n  node tools/license-keygen.js --init\n  TL_PRIV_KEY=... node tools/license-keygen.js --issue --email a@b.com --tier pro [--days 365] [--seats 5]');
}
