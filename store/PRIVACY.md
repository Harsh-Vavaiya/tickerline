# Tickerline — Privacy Policy

Last updated: 19 October 2026

Tickerline is a Chrome extension that draws a text and logo strip over your own
camera video in Google Meet.

## The short version

Tickerline has no server. It makes no network requests. Nothing you type into it
leaves your computer, at all.

## What is stored, and where

Tickerline stores the settings you configure: the text on each bar, colours,
position and size, the chosen template, logo image, optional QR link, saved
profiles, and any optional offline license token.

These are written to Chrome's extension storage **on your own computer**
(`chrome.storage.local`). They stay there until you change them or remove the
extension. Any license token is verified locally in your browser using public-key
cryptography with zero network requests.

## What is not collected

- No analytics, telemetry, crash reporting or usage statistics.
- No account, no sign-in, no identifiers.
- No video or audio is recorded, stored, or transmitted. The extension draws onto
  camera frames as they pass through your browser and keeps no copy of them.
- No browsing history or data from any other site. The extension runs only on
  `meet.google.com`.
- Nothing is sold or shared with third parties, because nothing is collected.

## Camera video

Tickerline modifies your outgoing camera frames inside your own browser so the
strip appears on them. Those frames go to Google Meet exactly as they otherwise
would. The extension never sends video anywhere itself and never retains frames.

## Permissions, and why

- **`storage`** — to keep your settings between calls.
- **`https://meet.google.com/*`** — to run on Google Meet and draw the strip.
  The extension has no access to any other site.

## Removing your data

Removing the extension from `chrome://extensions` deletes its settings. There is
nothing stored anywhere else to remove.

## Changes

If this policy changes, the updated version will be published at this address
with a new date at the top.

## Contact

Questions or problems: email <harshvavaiya+tickerline@gmail.com>, or open an issue at
<https://github.com/Harsh-Vavaiya/tickerline/issues>.
