# Product Marketing Context — Tickerline

**Document version:** 1.0  
**Last updated:** 2026-12-09  

## Changelog
- **1.0 (2026-12-09):** Initial V1 auto-drafted from `README.md`, `docs/index.html`, `store/LISTING.md`, `store/UPLOAD.md`, and `billing/src/worker.js`.

---

## 1. Product Overview
- **One-line description:** Put your name, role, and contact details on your Google Meet camera tile with a crisp broadcast strip that survives background blur.
- **What it does:** Tickerline is a Chromium browser extension (`extension/`) that draws a customizable broadcast-style lower-third/upper-third overlay directly onto your outgoing Google Meet camera stream (`RTCPeerConnection` after Meet's background blur) and renders an un-mirrored mirror on your own local tile so what you see matches what everyone else sees. Users can display two independent movable/resizable bars (scrolling ticker, static text, or rotating lines), their logo, and a scannable QR code badge across 15 presets including Liquid Glass. Includes a browser comparison benchmark (`lab/`).
- **Product category:** Google Meet camera overlay / Virtual lower-thirds Chrome Extension (`Communication` in Chrome Web Store).
- **Product type:** Chrome/Edge Extension + Cloudflare Workers licensing/waitlist backend (`https://tickerline-billing.tickerline.workers.dev/`).
- **Website & Store:** [harsh-vavaiya.github.io/tickerline](https://harsh-vavaiya.github.io/tickerline/) · [Chrome Web Store (`iljpgfihcofepmkegecejpolpmknoiha`)](https://chromewebstore.google.com/detail/iljpgfihcofepmkegecejpolpmknoiha) · [GitHub](https://github.com/Harsh-Vavaiya/tickerline)
- **Business model & current status:**
  - **Free tier ($0):** Blur-proof camera strip, text bars, and 4 classic looks (`PRO_ENFORCED` currently off during Early Access Beta so Pro features are unlocked free today while live card billing completes Dodo Payments KYC review).
  - **Waitlist live (`WAITLIST_MODE = "true"`):** Users can join the Founders Pro Waitlist inline on the site or at `https://tickerline-billing.tickerline.workers.dev/`.
  - **Planned paid tiers:** Pro Monthly (`$6/mo`), Pro Annual (`$39/yr`), Pro Lifetime (`$49 once`, 1 seat), Team (`$39/mo`, up to 10 seats with Brand Kit export/import). Online activation once + 7-day offline device lease; 14-day refund policy.

## 2. Target Audience
- **Primary users / ICPs:**
  1. **Client-facing consultants, founders, B2B sales reps, and recruiters** on daily Google Meet calls who want prospects to see their name, role, website, phone number, or booking QR code without repeating it in chat.
  2. **Agency & customer-success teams** (Team tier) who want unified branded camera lower-thirds across client calls via 1-click Brand Kit JSON export/import.
  3. **Webinar speakers, podcasters, teachers, and creators** recording Google Meet calls on Chrome/Edge who want TV-broadcast polish with zero OBS setup.
- **Primary use case:** Turning an ordinary Google Meet tile into a readable, branded business card on every call.
- **Jobs to be done:**
  - Help call participants remember my name, title, company, and booking link at a glance.
  - Share a phone number, URL, or scannable QR code on screen without pasting links repeatedly in meeting chat.
  - Keep overlays razor-sharp even when Google Meet background blur or virtual backgrounds are turned on.

## 3. Stakeholders (B2B / Team)
- **End user (rep / consultant / founder):** Wants 10-second setup in the Chrome popup, `Alt+Shift+S` mid-call toggle, and un-mirrored self-view accuracy.
- **Team admin / agency lead:** Wants consistent company branding shared via Brand Kit export/import without managing per-user accounts or cloud logins.
- **Privacy / IT reviewer:** Cares that Tickerline runs strictly on `meet.google.com`, stores settings locally in `chrome.storage.local`, sends zero camera frames anywhere, and only checks license seats on activation/weekly lease renewal when Pro/Team keys are used.

## 4. Problems & Pain Points
- Google Meet participant name labels are tiny and omit role, company, booking link, or phone number.
- Virtual camera / pre-camera overlays (like OBS/Snap/many overlay extensions) draw onto `getUserMedia` *before* Google Meet runs background blur, smearing text and logos whenever blur is enabled.
- Google Meet mirrors your self-preview, causing pre-rendered text overlays to look backwards to the presenter.
- Heavy AI segmentation/virtual camera apps drain CPU/battery and require extra desktop software installs.

## 5. Competitive Landscape
- **Direct / Secondary alternatives:**
  - **Google Meet built-in name label:** Tiny, static, name-only, no role/contact/QR/branding.
  - **OBS Studio + Virtual Camera:** Powerful, but requires desktop installation, virtual camera permissions, higher CPU load, and gets smeared if you use Meet's built-in blur on top of it (or loses Meet's built-in blur pipeline).
  - **Other browser overlay extensions (e.g., Visual Effects for Google Meet):** Often hook `getUserMedia` upstream of Meet's blur/effects pipeline or add heavier canvas/ML overhead.
- **Indirect competitors:** Dropping LinkedIn/Calendly links manually in Meet chat; static custom background images with text (mirrored to self, cropped awkwardly by aspect ratio/grid view, blurred when background blur is used).

## 6. Differentiation
- **Survives Google Meet background blur:** Injects after Meet's effects onto outgoing `RTCPeerConnection` tracks rather than `getUserMedia`, keeping text crisp under `< 1 ms` per frame with no AI model required.
- **Un-mirrored self-view:** Paints a separate local overlay over your own tile so what you see matches what remote participants receive.
- **15 Studio & Global Looks + QR Badges:** Liquid Glass, Liquid Frost, Keynote, Studio, Minimal, Editorial, Terminal, Broadcast, Newsdesk · London, Swiss Grid · Zurich, Market Wire · NYC, Tokyo · Shibuya, Left Bank · Paris, Nordic · Stockholm, Matchday · Global, plus scannable QR badges (10 placements).
- **Local-first privacy & zero accounts:** Runs only on `meet.google.com`; settings & Brand Kits stay in `chrome.storage.local` (or exported JSON).

## 7. Objections & Anti-Personas
- **Top objections (from codebase limits & buyer expectations):**
  1. *"Does it work on Zoom/Teams or Safari/Firefox?"* -> **No:** Chrome and Edge only (relies on Insertable Streams) and Google Meet only for now (`docs/index.html` Known limits).
  2. *"Will Chrome extension permissions read my meetings or video?"* -> **No:** Runs only on `meet.google.com`, transmits zero video frames or strip settings; Free tier makes zero network requests.
  3. *"Can I install directly from the Chrome Web Store?"* -> **Yes:** Live at `https://chromewebstore.google.com/detail/iljpgfihcofepmkegecejpolpmknoiha` (with GitHub zip available too).
- **Anti-personas:** Users primarily hosting on Zoom desktop app, Safari/Firefox, or mobile Meet apps.

## 8. Switching Dynamics (JTBD Four Forces)
- **Push:** Embarrassing smeared text under Meet blur, repeating booking URLs in chat every call, messy OBS virtual camera crashes.
- **Pull:** Crisp broadcast strip under 1 ms/frame, scannable QR card right on your camera tile, 15 presets ready in seconds.
- **Habit:** Just using Meet's default tile or dropping links in chat.
- **Anxiety:** "Load unpacked" / Developer Mode setup friction before Chrome Web Store listing goes live; privacy worry around extension camera access.

## 9. Customer Language
- **Phrases used in product copy (`docs/index.html`, `store/LISTING.md`):**
  - *"Your name on your camera, where people actually look."*
  - *"Survives Meet's background blur."*
  - *"Set it once. Change it live, mid-call."*
  - *"No one has to squint at a tiny participant label or ask you to drop your details in the chat again."*
  - *"Liquid Glass optical surface"* / *"scannable QR code badge"*
- **Phrases to avoid:** Overclaiming AI features ("AI-powered overlay" — Tickerline explicitly highlights *no AI model, < 1 ms/frame*), claiming live background pixel refraction blur on Liquid Glass (disclosed upfront as optical highlights/translucency), or claiming Zoom/Firefox support.

## 10. Brand Voice
- **Voice attributes:**
  - **Direct & Plain-spoken:** States the benefit concretely without fluff (*"Put your name, role and contact details on your camera in Google Meet."*).
  - **Transparent & Technical-honest:** Discloses known limits upfront (`Known limits, up front` in `LISTING.md` and `docs/index.html`).
  - **Craft-focused:** Broadcast / typography / studio aesthetic (*Newsdesk · London*, *Swiss Grid · Zurich*, *Liquid Glass*).

## 11. Proof Points & Existing Marketing Assets
- **Verified technical proof:** Renders under `< 1 ms` per frame (`docs/index.html`, `store/LISTING.md`); exhaustive `64`-state entitlement model check; automated headless browser visual & test verification.
- **Existing visual/media assets in `store/`:**
  - Store listing & upload playbook: `store/LISTING.md`, `store/UPLOAD.md`, `store/SCREENSHOTS.md`
  - Store screenshots: `store/1-result.png` – `store/5-context.png`
  - Store graphics: `store/icon-store-128.png`, `store/promo-small-440x280.png`
  - Promo videos & thumbnails: `store/promo-invideo-launch-1080p.mp4`, `store/promo-landscape-voiceover-1080p.mp4`, `store/promo-vertical-voiceover-1080x1920.mp4`, `store/thumb-youtube-1280x720.png`, `store/thumb-shorts-1080x1920.png`
