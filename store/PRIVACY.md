# Tickerline — Privacy Policy

Last updated: 8 December 2026

Tickerline is a Chrome extension that draws a text and logo strip over your own
camera video in Google Meet.

## The short version

Nothing you type or show on camera leaves your computer. Free usage makes zero
network requests. Only active Pro or Team license keys contact our billing
endpoint to check seat limits and subscription status.

## What is stored, and where

Tickerline stores your strip settings on your own computer (`chrome.storage.local`):
text on each bar, colors, layout, template, logo image, optional QR link, saved
profiles, optional license key (`TL1...`), cached 7-day device lease (`TL2...`),
and a random anonymous install ID for seat counting.

They stay in Chrome until you change them, deactivate your device seat, or remove
the extension.

## What is sent during license verification

- Free users: zero network requests.
- Paid Pro or Team key holders: when you click **Activate** (and periodically in
  the background every 24 hours with a 7-day offline grace lease), the extension
  sends only your license key and a random anonymous install ID to
  `tickerline-billing.tickerline.workers.dev` to confirm active subscription status
  and seat count.
- **No PII or strip data:** Your strip text, logos, QR links, camera video, and
  browsing history are never sent anywhere.

## What is not collected

- No analytics, telemetry, crash reporting, or ad trackers.
- No account login required.
- No video or audio is recorded, stored, or transmitted. The extension draws onto
  camera frames as they pass through your browser and keeps no copy of them.
- No browsing history or data from any other site. The extension runs only on
  `meet.google.com`.

## Camera video

Tickerline modifies your outgoing camera frames inside your own browser so the
strip appears on them. Those frames go to Google Meet exactly as they otherwise
would. The extension never sends video anywhere itself and never retains frames.

## Permissions, and why

- **`storage`** — to keep your settings, profiles, and cached license lease.
- **`alarms`** — to periodically refresh an active paid license lease in the background.
- **`https://meet.google.com/*`** — to run on Google Meet and draw the strip.
- **`https://tickerline-billing.tickerline.workers.dev/*`** — only to verify paid
  license status and release device seats when activated.

## Removing your data

Click **Deactivate device** in the extension to free your license seat on the
server, then remove the extension from `chrome://extensions` to delete local data.

## Changes

If this policy changes, the updated version will be published at this address
with a new date at the top.

## Contact

Questions or problems: email <harshvavaiya+tickerline@gmail.com>, or open an issue at
<https://github.com/Harsh-Vavaiya/tickerline/issues>.
