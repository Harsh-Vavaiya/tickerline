import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeChromeMock } from './helpers/chromeMock.js';

const KEY = 'meetStripCfg';

async function loadBackground(chrome) {
  vi.stubGlobal('chrome', chrome);
  vi.resetModules();
  await import('../extension/background.js');
}

describe('background.js toggle-strip command', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('turns the strip off when it was on (default/unset = on)', async () => {
    const chrome = makeChromeMock({});
    await loadBackground(chrome);
    chrome.__fireCommand('toggle-strip');
    await Promise.resolve();
    await Promise.resolve();
    expect(chrome.__store[KEY].enabled).toBe(false);
  });

  it('turns the strip back on when it was off', async () => {
    const chrome = makeChromeMock({ [KEY]: { enabled: false, color: '#111111' } });
    await loadBackground(chrome);
    chrome.__fireCommand('toggle-strip');
    await Promise.resolve();
    await Promise.resolve();
    expect(chrome.__store[KEY].enabled).toBe(true);
    expect(chrome.__store[KEY].color).toBe('#111111'); // other fields preserved
  });

  it('ignores commands other than toggle-strip', async () => {
    const chrome = makeChromeMock({});
    await loadBackground(chrome);
    chrome.__fireCommand('some-other-command');
    await Promise.resolve();
    expect(chrome.__store[KEY]).toBeUndefined();
  });

  it('registers daily license sync alarm and updates lease/revocation via tickerline:syncLicense', async () => {
    const mockVerify = vi.fn().mockResolvedValue({ valid: true, jti: 'pay_1', tier: 'pro' });
    const mockLease = vi.fn().mockResolvedValue({ valid: false, reason: 'empty' });
    const mockOnline = vi.fn().mockResolvedValue({
      ok: true,
      valid: true,
      leaseToken: 'TL2.lease.sig',
      refreshedToken: 'TL1.newer.sig',
      activeSeats: 1,
      seatLimit: 2,
    });
    vi.stubGlobal('MeetStripLicense', {
      STORAGE_KEY: 'meetStripLicense',
      LEASE_KEY: 'meetStripLicenseLease',
      DEVICE_ID_KEY: 'meetStripDeviceId',
      ONLINE_STATUS_KEY: 'meetStripLicenseOnline',
      VERIFY_URL: 'https://tickerline-billing.tickerline.workers.dev',
      LEASE_RECHECK_MS: 86400_000,
      verifyToken: mockVerify,
      verifyLease: mockLease,
      verifyOnline: mockOnline,
      getOrCreateDeviceId: vi.fn().mockResolvedValue('tl_dev_bg_1'),
    });

    const msgListeners = [];
    const alarmsCreated = [];
    const chrome = makeChromeMock({ meetStripLicense: 'TL1.old.sig' });
    chrome.alarms = {
      create: (name, opts) => alarmsCreated.push({ name, opts }),
      onAlarm: { addListener: vi.fn() },
    };
    chrome.runtime = {
      onInstalled: { addListener: (fn) => fn() },
      onStartup: { addListener: vi.fn() },
      onMessage: { addListener: (fn) => msgListeners.push(fn) },
    };

    await loadBackground(chrome);
    await new Promise((r) => setTimeout(r, 15));

    expect(alarmsCreated[0]).toEqual({ name: 'tickerline-license-sync', opts: { periodInMinutes: 1440 } });
    expect(mockOnline).toHaveBeenCalledWith(expect.objectContaining({ token: 'TL1.old.sig', deviceId: 'tl_dev_bg_1' }));
    expect(chrome.__store.meetStripLicenseLease).toBe('TL2.lease.sig');
    expect(chrome.__store.meetStripLicense).toBe('TL1.newer.sig');
    expect(chrome.__store.meetStripLicenseOnline.status).toBe('active');
    expect(msgListeners).toHaveLength(1);
  });
});
