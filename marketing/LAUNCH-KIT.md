# Tickerline Launch, Distribution & Outreach Kit

Grounded in [.agents/product-marketing.md](../.agents/product-marketing.md), [docs/index.html](../docs/index.html), and [store/LISTING.md](../store/LISTING.md).

---

## 1. Status & Pre-Launch Order

- **Live Landing Page & Waitlist:** `https://harsh-vavaiya.github.io/tickerline/` (now includes `og:image`, Twitter Card, `canonical`, `robots.txt`, `sitemap.xml`, `SoftwareApplication` + `FAQPage` JSON-LD, and inline `#wlForm`)
- **Live Billing/Waitlist API:** `https://tickerline-billing.tickerline.workers.dev/` (`WAITLIST_MODE = "true"`, `GET /waitlist/export` authenticated with `Bearer <DODO_API_KEY>`)
- **Recommended launch sequence:**
  1. Submit Chrome Web Store listing as **Free** using [store/UPLOAD.md](../store/UPLOAD.md) and [store/LISTING.md](../store/LISTING.md) (`store/1-result.png`–`5-context.png`, `store/promo-small-440x280.png`, `store/icon-store-128.png`).
  2. Replace the `#install` Developer-mode zip steps in [docs/index.html](../docs/index.html) with the 1-click Chrome Web Store link once approved (usually 1–3 days).
  3. Launch Week: ship Product Hunt, Show HN, Reddit, X, LinkedIn, YouTube/Shorts, and directory submissions while collecting Founders Pro Waitlist signups (`PRO_ENFORCED = false` gives early users Pro looks & QR badges free right now).

---

## 2. Ready-to-Upload Media Assets (`store/`)

- **Product Hunt / LinkedIn / X Demo Video:** `store/promo-invideo-launch-1080p.mp4` or `store/promo-landscape-voiceover-1080p.mp4`
- **YouTube Full Video Thumbnail (1280×720):** `store/thumb-youtube-1280x720.png` (also deployed as `docs/og-preview.png`)
- **YouTube Shorts / Reels / TikTok (1080×1920):** `store/promo-vertical-voiceover-1080x1920.mp4` + cover `store/thumb-shorts-1080x1920.png`
- **Store / Directory Screenshots:** `store/1-result.png` through `store/5-context.png`

---

## 3. Product Hunt Launch Kit

- **Name:** `Tickerline`
- **Tagline (57 / 60 chars):** `Blur-proof name, role & QR broadcast strip on Google Meet`
- **Topics:** `Chrome Extensions`, `Remote Work`, `Video Conferencing`, `Productivity`
- **Short Description (247 / 260 chars):**
  > Put your name, title, website, or scannable booking QR code right on your Google Meet camera tile. Draws after Meet applies background blur (< 1 ms/frame, no AI model) and renders un-mirrored on your self-view.
- **Gallery Order:**
  1. Video: `store/promo-invideo-launch-1080p.mp4`
  2. `store/1-result.png` (Crisp blurred background + strip)
  3. `store/2-blur.png` (Split smeared vs crisp comparison)
  4. `store/3-controls.png` (Live popup controls & preview)
  5. `store/4-templates.png` (15 studio & global looks)
  6. `store/5-context.png` (Multi-participant Meet grid view)
- **Maker First Comment:**
  > Hey Product Hunt! I'm Harsh, maker of Tickerline.
  >
  > On client and intro calls in Google Meet, nobody sees your role, booking link, or company name on the tiny default participant label. And if you try drawing an overlay via virtual cameras or `getUserMedia` extensions, Meet blurs your text along with your background—and mirrors it backwards in your preview.
  >
  > Tickerline draws *after* Meet's blur pipeline, onto outgoing WebRTC frames (`VideoFrame` -> `OffscreenCanvas` -> `MediaStreamTrackGenerator`, under 1 ms per frame with no AI model), and paints a separate un-mirrored canvas on your own self-view tile.
  >
  > **What's inside today:**
  > - Two movable bars (scrolling ticker, static, or rotating lines)
  > - Liquid Glass + 15 studio & global looks
  > - Company logo + scannable QR code badge (10 placements)
  > - 1-click Brand Kit JSON export/import + `Alt+Shift+S` mid-call toggle
  > - Zero accounts and zero video leaves Chrome
  >
  > All 15 looks and QR badges are unlocked free right now during Early Access Beta while Dodo Payments reviews live billing. Would love your honest feedback on presets, readability in grid view, and what you'd display on your tile!

---

## 4. Organic Social & Community Launch Posts

### X (Twitter) — Launch Thread / Post (attach `store/promo-landscape-voiceover-1080p.mp4`)
> Most Google Meet overlays blur with your background because they draw onto `getUserMedia` *before* Meet blurs your room.
>
> I built **Tickerline** to draw your name, role, website & booking QR code *after* Meet's effects—onto outgoing WebRTC frames (< 1 ms/frame, zero AI model, un-mirrored in self-view).
>
> All 15 looks (including Liquid Glass) + QR badges are unlocked free during Early Access Beta:
> https://harsh-vavaiya.github.io/tickerline/

### LinkedIn — B2B / Sales / Consulting Post (attach `store/promo-invideo-launch-1080p.mp4`)
> Every day on Google Meet calls, prospects squint at a tiny name badge or ask you to drop your booking link and title in chat again.
>
> Standard overlays fail in Meet for two reasons: Meet blurs text drawn onto `getUserMedia` along with your room, and mirrors self-view so you can't verify what callers see.
>
> **Tickerline** runs directly inside Chrome & Edge with no OBS install:
> - Draws two crisp broadcast strips (logo/company + contact ticker or booking QR code) *after* Meet applies blur
> - Paints your own tile separately and un-mirrored
> - Switches profiles or shares team Brand Kits in one click (`Alt+Shift+S` toggles mid-call)
>
> Pro looks & QR badges are open free in Early Access Beta right now. Try it or grab a Founding Waitlist spot:
> https://harsh-vavaiya.github.io/tickerline/

### Hacker News (`Show HN`)
- **Title:** `Show HN: Tickerline – Blur-proof lower-third & QR strip for Google Meet (WebRTC)`
- **Comment:**
  > Hey HN — I built Tickerline, a Chrome/Edge extension that adds a broadcast strip (name, role, URL/phone, optional QR code) to Google Meet camera feeds.
  >
  > Most extensions hook `getUserMedia`, which Meet processes through background blur before sending—smearing overlay text and mirroring self-view. Tickerline hooks outgoing tracks handed to `RTCPeerConnection` (`addTrack` / `replaceTrack`) *after* Meet's effects pipeline, draws via `OffscreenCanvas` (< 1 ms/frame, no ML runtime) into `MediaStreamTrackGenerator`, and overlays an un-mirrored self-view separately.
  >
  > Known limits up front: Chrome/Edge only (Insertable Streams), Google Meet only, free tier makes zero network requests. Pro features (15 looks, logos, QR codes, Brand Kits) are unlocked free in Early Access while billing KYC finishes. I also included a `/lab` page comparing 0-model post-effects vs MediaPipe vs Depth Anything V2 in the repo: https://github.com/Harsh-Vavaiya/tickerline · Landing page: https://harsh-vavaiya.github.io/tickerline/

### Reddit (`r/chrome_extensions`, `r/SideProject`, `r/remotework`)
- **Title:** `I built a free Chrome extension that adds a crisp name, role & QR card to your Google Meet camera (survives background blur)`
- **Body:**
  > If you have ever put your name or title on a virtual background or OBS camera in Google Meet, turning on background blur smears the text—and self-view flips it backwards.
  >
  > Tickerline (`https://harsh-vavaiya.github.io/tickerline/`) draws *after* Meet's blur pipeline onto outgoing frames (< 1 ms/frame) and keeps your own preview un-mirrored.
  >
  > Includes two movable bars, Liquid Glass + 15 presets, scannable booking QR codes, `Alt+Shift+S` live toggle, and local-only `chrome.storage.local` settings (`meet.google.com` only). Pro looks & QR badges are free during Early Access Beta while the Chrome Web Store review completes. Would appreciate feedback on any laptops or multi-person Meet calls!

---

## 5. Tailored Directory Submissions (Avoid Duplicate Copy)

Submit in waves after Chrome Web Store link & OG tags are live:

| Directory | Framing Angle | Tailored Pitch |
|---|---|---|
| **Product Hunt / BetaList / Fazier** | Outcome + Differentiator | Blur-proof broadcast lower-third & scannable QR card on your Google Meet camera tile—sharp over background blur, un-mirrored in self-view. |
| **AlternativeTo / SaaSHub** | OBS / Snap Cam / Visual Effects Alternative | Lightweight Chromium extension replacing heavy OBS Virtual Camera setups for Google Meet name tags, booking links, and branded strips without smearing under Meet blur. |
| **DevHunt / GitHub Awesome Lists** | Technical WebRTC Depth | Open-source Chromium extension injecting `OffscreenCanvas` lower-thirds post-effects on `RTCPeerConnection` tracks (`< 1 ms`/frame) with `MediaStreamTrackGenerator` and zero cloud video processing. |

---

## 6. Cold Outbound Campaigns (Email / LinkedIn DM)

Send from a secondary domain (`outreach@...` or clean Workspace sender, open tracking off, stop on reply). Test an **Interest/Sample CTA** alongside a **Numbered Menu** in Wave 1:

### Campaign A: B2B Founders, Sales Consultants & Agencies (`Team` / `Pro` angle)
- **Subject ideas:** `your Google Meet tile` · `blurry text on client Meet calls`
- **Body (Peer + Done-For-You Sample):**
  > Hey {FirstName} — noticed your agency runs discovery demos on Google Meet links.
  >
  > Most reps paste their booking URL in chat every call (or end up with blurry OBS text when Meet blur is on). I built a lightweight Chrome extension called Tickerline that pins a sharp logo, name, and scannable booking QR card onto your Meet video *after* blur (`< 1 ms`/frame, no desktop app).
  >
  > Want me to export a 1-click **Brand Kit JSON** preset mocked up with {Company}'s colors + booking QR so you can test it on a call in 30 seconds?
  >
  > Harsh

### Campaign B: Technical Recruiters & Executive Coaches (Numbered Menu Follow-up — Day 3)
- **Subject:** `Re: {Company} Meet calls`
- **Body:**
  > Quick follow-up so I don't clutter your inbox — since you host back-to-back candidate/client Meets, easiest to reply with a number:
  >
  > 1. Send me the Brand Kit JSON for {Company} to try free
  > 2. Send the link to share with our team (`https://harsh-vavaiya.github.io/tickerline/`)
  > 3. Not on Google Meet right now
  >
  > Best, Harsh

---

## 7. 7-Day Launch Week Execution Plan

| Day | Primary Action | Asset Used | Target Outcome |
|---|---|---|---|
| **Day 1** | Submit Chrome Web Store item as Free + verify OG preview (`og:image`) on X Card / LinkedIn Post Inspector | `store/UPLOAD.md`, `docs/og-preview.png` | Store listing in review + clean link previews |
| **Day 2** | Publish demo video on YouTube + post X build breakdown & Loom/MP4 clip | `store/promo-landscape-voiceover-1080p.mp4`, `thumb-youtube-1280x720.png` | First organic installs & waitlist emails |
| **Day 3** | LinkedIn B2B post + vertical teaser to YouTube Shorts / Reels | `store/promo-invideo-launch-1080p.mp4`, `promo-vertical-voiceover-1080x1920.mp4` | Consultant/agency signups |
| **Day 4** | Show HN + `r/SideProject` + `r/chrome_extensions` (reply to every comment) | `Show HN` WebRTC architecture post | Developer feedback & GitHub stars |
| **Day 5** | Launch on Product Hunt + Fazier + BetaList once Chrome Web Store URL is live | `store/1-result.png`–`5-context.png`, `promo-invideo-launch-1080p.mp4` | Traffic spike -> `#install` + `#waitlist` |
| **Day 6** | Submit Tier-2 directories (`AlternativeTo`, `SaaSHub`, Chrome extension hubs) | Tailored descriptions from §5 | Compounding backlinks + comparison search |
| **Day 7** | Send 25–30 personalized cold notes (Campaign A + Brand Kit sample offer) & export waitlist via `GET /waitlist/export` | Campaign A templates, `/waitlist/export` | Direct B2B user interviews & Team waitlist demand |
