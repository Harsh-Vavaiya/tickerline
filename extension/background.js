// Keyboard shortcut (Alt+Shift+S) and hybrid daily license lease sync.
if (typeof importScripts === 'function' && typeof MeetStripLicense === 'undefined') {
  try {
    importScripts('license.js');
  } catch (e) {}
}

const KEY = 'meetStripCfg';
const SYNC_ALARM = 'tickerline-license-sync';

async function syncLicenseLease(force = false) {
  const L = typeof MeetStripLicense !== 'undefined' ? MeetStripLicense : null;
  if (!L || !L.VERIFY_URL || !chrome.storage || !chrome.storage.local) return null;
  const keys = [L.STORAGE_KEY, L.LEASE_KEY, L.DEVICE_ID_KEY, L.ONLINE_STATUS_KEY];
  const stored = (await chrome.storage.local.get(keys)) || {};
  const token = typeof stored[L.STORAGE_KEY] === 'string' ? stored[L.STORAGE_KEY].trim() : '';
  if (!token) return null;

  const nowMs = Date.now();
  const tokRes = await L.verifyToken(token, nowMs);
  if (!tokRes.valid) return null;

  const deviceId = stored[L.DEVICE_ID_KEY] || (await L.getOrCreateDeviceId(chrome.storage.local));
  const leaseRes = await L.verifyLease(stored[L.LEASE_KEY], tokRes.jti || '', deviceId, nowMs);
  if (!force && leaseRes.valid && nowMs - leaseRes.checkedAt < L.LEASE_RECHECK_MS) {
    return { skipped: true, leaseRes };
  }

  const out = await L.verifyOnline({ token, deviceId, nowMs });
  if (!out || out.networkError) return out;

  if (out.valid) {
    const updates = {
      [L.LEASE_KEY]: out.leaseToken,
      [L.ONLINE_STATUS_KEY]: {
        status: 'active',
        checkedAt: nowMs,
        activeSeats: out.activeSeats,
        seatLimit: out.seatLimit,
      },
    };
    if (out.refreshedToken && out.refreshedToken !== token) {
      updates[L.STORAGE_KEY] = out.refreshedToken;
    }
    await chrome.storage.local.set(updates);
  } else {
    await chrome.storage.local.set({
      [L.LEASE_KEY]: '',
      [L.ONLINE_STATUS_KEY]: {
        status: out.reason || 'revoked',
        checkedAt: nowMs,
        activeSeats: out.activeSeats,
        seatLimit: out.seatLimit,
      },
    });
  }
  return out;
}

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-strip') return;
  const saved = (await chrome.storage.local.get(KEY))[KEY] || {};
  const enabled = saved.enabled === undefined ? true : !!saved.enabled;
  await chrome.storage.local.set({ [KEY]: { ...saved, enabled: !enabled } });
});

if (chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm && alarm.name === SYNC_ALARM) syncLicenseLease(false);
  });
}

if (chrome.runtime && chrome.runtime.onInstalled) {
  chrome.runtime.onInstalled.addListener(() => {
    if (chrome.alarms && chrome.alarms.create) chrome.alarms.create(SYNC_ALARM, { periodInMinutes: 1440 });
    syncLicenseLease(false);
  });
}

if (chrome.runtime && chrome.runtime.onStartup) {
  chrome.runtime.onStartup.addListener(() => {
    if (chrome.alarms && chrome.alarms.create) chrome.alarms.create(SYNC_ALARM, { periodInMinutes: 1440 });
    syncLicenseLease(false);
  });
}

if (chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === 'tickerline:syncLicense') {
      syncLicenseLease(!!msg.force).then((res) => sendResponse(res)).catch(() => sendResponse(null));
      return true;
    }
    return false;
  });
}
