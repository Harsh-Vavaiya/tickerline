# Daily \$0 User Acquisition Playbook

Instead of waiting for passive directory traffic, this workflow goes straight to **active Google Meet users who already share booking links publicly**.

---

## 1. Today's 30-Minute Daily Target (20 Conversations/Day)

### Where to find people already using Google Meet + booking links:
Run these exact searches in Google, X, or LinkedIn:
1. `site:x.com "cal.com/" ("demo" OR "consulting" OR "call")`
2. `site:linkedin.com/in ("fractional CMO" OR "fractional CFO" OR "agency founder" OR "technical recruiter") "calendly.com"`
3. `"meet.google.com" ("sales call" OR "discovery call" OR "virtual camera" OR "background blur") site:reddit.com`
4. Recent comments on YouTube videos about *"Google Meet background blur"* or *"OBS virtual camera Google Meet"*

---

## 2. Three Short Peer Outreach Templates (\$0, No Spam)

Send **15–20 personalized notes/day**. Mention **their actual company or booking URL** so it takes 10 seconds to tell you aren't a bot.

### Template A — For Consultants / Founders with `cal.com` or `calendly.com`
> Hey {FirstName} — noticed your `cal.com/{handle}` booking link on {Platform}.
>
> Quick question: do you run intro calls on Google Meet? I built a lightweight Chrome extension (Tickerline) that pins your name, title, and a scannable `cal.com/{handle}` QR badge directly onto your Meet camera tile—*after* Meet's blur, so text stays sharp without running OBS.
>
> Free tier is live on Chrome Web Store (`https://chromewebstore.google.com/detail/iljpgfihcofepmkegecejpolpmknoiha`). Happy to export a ready-made JSON preset for {Company} if you want to test it on your next call?

### Template B — For Technical Recruiters & Career Coaches
> Hey {FirstName} — saw you host candidate/client screens on Google Meet.
>
> Built a small Chrome tool so candidates can scan your role/portfolio link right from your Meet tile even when background blur is on (and self-view isn't mirrored backwards): `https://harsh-vavaiya.github.io/tickerline/`
>
> Curious if you'd try it free on one screen this week and tell me what feels clunky?

### Template C — Short Numbered Follow-Up (Day 3, No Reply)
> Quick nudge so I don't spam your inbox — easiest to reply with `1`, `2`, or `3`:
> 1. Send me a preset JSON for {Company} to try on Meet
> 2. Already clicked the Chrome link (`https://chromewebstore.google.com/detail/iljpgfihcofepmkegecejpolpmknoiha`)
> 3. We mostly use Zoom/Teams desktop, not Meet

---

## 3. 10-Second Sample Brand Kit JSON (Customize per Lead)

When a prospect replies `1`, paste their name/URL/color into this template, save as `{company}-tickerline-kit.json`, and send it so they see Tickerline working in 1 click (**Kit & License → Import Kit**):

```json
{
  "version": 1,
  "config": {
    "enabled": true,
    "color": "#0B0B0D",
    "textColor": "#FFFFFF",
    "accent": "#0A84FF",
    "opacity": 0.62,
    "unmirror": true,
    "qrUrl": "https://cal.com/PROSPECT_HANDLE",
    "qrPos": "bottom-right",
    "top": {
      "enabled": true,
      "mode": "static",
      "shape": "pill",
      "fill": "glass",
      "items": ["PROSPECT COMPANY"]
    },
    "bottom": {
      "enabled": true,
      "mode": "scroll",
      "shape": "pill",
      "fill": "glass",
      "items": [
        "PROSPECT NAME · ROLE",
        "cal.com/PROSPECT_HANDLE",
        "PROSPECT WEBSITE"
      ]
    }
  }
}
```

---

## 4. Native Short Video Drops (Don't Just Post Links)

Algorithms suppress link posts. Upload the raw MP4 directly with your link in the **first comment** or bio:
- **LinkedIn / `r/sales` / `r/consulting`:** Upload `store/promo-landscape-voiceover-1080p.mp4` (`24s`), headline: *"How to put your Calendly/Cal.com QR code on your Google Meet camera without OBS blurring it."*
- **YouTube Shorts / Instagram Reels / TikTok:** Upload `store/promo-vertical-voiceover-1080x1920.mp4` (`promo-vertical` + `store/thumb-shorts-1080x1920.png`), pin top comment with Chrome Web Store link: `https://chromewebstore.google.com/detail/iljpgfihcofepmkegecejpolpmknoiha`.
