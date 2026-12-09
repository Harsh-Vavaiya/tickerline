# Chrome Web Store listing — Tickerline

Everything the Developer Dashboard asks for, written out. Field limits are noted
from the store's own guidance; confirm them in the dashboard, which is the only
place that enforces them.

---

## Name (max 75 characters)

```
Tickerline — Name & Contact Overlay for Google Meet
```

51 characters. The brand is on the left and the words people actually search are
on the right. Store search reads this field, so the keywords belong here rather
than in the brand itself.

**This is not typed into the dashboard.** The store title is the `name` field in
`extension/manifest.json`, and the dashboard cannot change it after upload; a new
title means a new version. It is already set. `short_name` keeps it to
"Tickerline" where space is tight.

## Summary / short description (max 132 characters)

```
Put your name, role and contact details on your camera in Google Meet. A clean broadcast strip that survives background blur.
```

124 characters. It leads with the outcome, then names the one thing competitors
cannot do.

## Category

`Communication`

The dashboard offers one flat list. Tickerline only does anything on a video
call, which is what Communication covers; `Workflow & Planning` is the fallback
if it ever needs moving. The category can be changed later without a new upload.

## Language

English (add others only with real translations; a machine-translated listing
reads worse than an English one).

---

## Detailed description

```
Your name, your role, your booking link — on your Google Meet camera, where people actually look.

Tickerline draws a crisp broadcast lower-third and ticker strip over your own camera tile in Google Meet. Add your company or logo in the top bar, and your name, role, phone number, website, or scannable QR code underneath.

No one has to squint at a tiny participant label or ask you to paste your calendar link in the chat again.


WHY IT STAYS SHARP WHEN OTHER OVERLAYS SMEAR

Google Meet runs your camera through its own background blur before sending video. Anything drawn earlier onto getUserMedia gets blurred along with your room, which is why most overlays smear.

Tickerline draws after Meet's effects, directly onto outgoing WebRTC camera frames. Your name, logo, and QR code stay razor-sharp over background blur or virtual backgrounds—with no AI model and under 1 ms per frame.


QUICK START (30 SECONDS)

1. Join any Google Meet call in Chrome or Microsoft Edge.
2. Click the Tickerline toolbar icon to pick a look, type your details, or add a logo/QR link (preview updates live).
3. Press Alt+Shift+S anytime to toggle your strip mid-call without restarting your camera.


WHAT YOU GET

• Scrolling ticker, static lower-third, or rotating multi-line bar
• Two independent bars, each movable and resizable
• Liquid Glass optical surface + 15 studio & global looks: Liquid Glass, Liquid Frost, Keynote, Studio, Minimal, Editorial, Terminal, Broadcast, Newsdesk · London, Swiss Grid · Zurich, Market Wire · NYC, Tokyo · Shibuya, Left Bank · Paris, Nordic · Stockholm, Matchday · Global
• Your logo, solo or beside your text
• Scannable QR code badge (10 placements: inside either bar, beside text, or as a floating card)
• Saved profiles & 1-click Brand Kit JSON export/import for teams
• Live preview with optional grid-crop safe-zone guides


BUILT FOR

• Sales reps, founders & consultants — keep your booking QR code and title visible on every discovery call
• Recruiters & coaches — share role details, contact handles, or portfolio links effortlessly
• Agency & customer-success teams — share a 1-click Brand Kit JSON preset across all reps
• Webinar, workshop & podcast guests — get broadcast-grade lower-thirds in Chrome with no OBS setup


YOUR OWN VIEW MATCHES THE CALL

Meet mirrors your self-view, which makes text overlays look backwards to you. Tickerline paints your own tile separately and un-mirrored, so what you see is what callers receive—not a mirrored, blurred approximation.


PRIVACY

Tickerline runs only on meet.google.com. Your settings, logos, QR URLs, and camera frames stay on your own computer. Free usage makes no network requests at all. If you activate a Pro or Team license key, the extension checks only your key and an anonymous install ID to enforce seat limits and refunds (with a 7-day offline device lease).

No account to create and nothing to sign into.


KNOWN LIMITS, UP FRONT

• Chrome and Microsoft Edge only (relies on Insertable Streams).
• Google Meet only for now.
• The "glass" and "liquid glass" surfaces use optical highlights and translucency rather than sampling live background pixels behind the bar.

Tickerline is not affiliated with or endorsed by Google. Google Meet is a trademark of Google LLC.

Free tier includes the blur-proof strip and 4 classic looks forever. Optional Pro and Team plans (unlocked free to try during Early Access) add Liquid Glass, all 15 looks, custom logos, QR badges, saved profiles, and Brand Kits.
Waitlist & pricing: https://harsh-vavaiya.github.io/tickerline/
Support the project: https://buymeacoffee.com/hrpatelishd
Questions or problems: harshvavaiya+tickerline@gmail.com
Source & issue tracker: https://github.com/Harsh-Vavaiya/tickerline
```

### Contact fields in the dashboard

- **Contact email** (Account page, not the listing): `harshvavaiya+tickerline@gmail.com`. The store
  requires it to be verified, and shows it publicly in the listing's contact
  section.
- **Homepage URL**: `https://harsh-vavaiya.github.io/tickerline/`
- **Support URL**: `https://github.com/Harsh-Vavaiya/tickerline/issues`
- **Privacy policy URL**: `https://harsh-vavaiya.github.io/tickerline/privacy.html`

---

## Privacy tab

### Single purpose

```
Tickerline adds a configurable text and logo overlay to the user's own outgoing
camera video on Google Meet, so other participants can see their name, role and
contact details during a call.
```

### Permission justifications

**`storage`**

```
Stores the user's own strip settings — text, colours, position, size, chosen
template and logo — on their device, so the strip is still configured the next
time they join a call. Everything is written to chrome.storage.local on the
user's own device and is never transmitted anywhere.
```

**Host permission `https://meet.google.com/*`**

```
The extension only does anything on Google Meet. It needs to run on meet.google.com
in order to draw the overlay onto the user's outgoing camera frames and to show
the same overlay on the user's own tile. No other site is accessed.
```

### Data usage disclosures

Tick **nothing** under "collected data" — and that is a factual claim worth
keeping true. For reference, when asked:

- Does your item collect personally identifiable information? **No.** The user
  may type their own name or phone number into the strip, but it is stored on
  their device and never transmitted to the developer.
- Health, financial, authentication, personal communications, location, web
  history, user activity, website content? **No** to all.
- Certify: not sold to third parties, not used or transferred for purposes
  unrelated to the single purpose, not used to determine creditworthiness. **Yes.**

### Privacy policy URL

`https://harsh-vavaiya.github.io/tickerline/privacy.html`

Served by GitHub Pages from `docs/`, generated from `store/PRIVACY.md` so the
hosted policy and the repository copy cannot drift apart.

---

## Screenshots (1280×800, full bleed, square corners, 1 to 5)

Order is the whole game: most people see the first one and nothing else.

**1 — The result.** The remote participant's view: your tile, blurred background,
the strip crisp across it. This is the product in one image.
Caption: `Your name and details, on every call.`

**2 — The reason to install.** Split frame: blur on, strip smeared (what happens
without this) on the left, Tickerline crisp on the right.
Caption: `Survives Meet's background blur.`

**3 — Control.** The popup open beside a live call, preview showing the same
strip.
Caption: `Set it once. Change it live, mid-call.`

**4 — Range.** Liquid Glass and the global templates grid (`lab/templates.html`).
Caption: `15 global looks, from Liquid Glass to newsroom.`

**5 — Reach.** A grid call with three or four tiles, yours the one carrying the
strip, so the benefit is obvious in context.
Caption: `The one they remember after the call.`

Use `store/screenshot-frame.html` to compose each one: drop in a raw capture, it
scales to exactly 1280×800 and burns in the caption.

**`store/SCREENSHOTS.md` is the full capture guide**, including how to shoot
without putting your own face in the listing.

### Shooting notes

- Use real content, not "Your Company". A real name and a real-looking number
  sells it; placeholder text reads as unfinished.
- Turn background blur **on** for shots 1 and 2. The blur is the proof.
- Shoot at a decent window light. The strip looks best over a background with
  some tone to it rather than a flat white wall.

## Small promotional tile (440×280) — required

`store/promo-small-440x280.png`. No text, per the store's own guidance, and it
still reads at half size. Extensions without one are ranked below those with one.

## Marquee tile (1400×560) — optional

Skip for launch. It only appears if the store editorially features you.
