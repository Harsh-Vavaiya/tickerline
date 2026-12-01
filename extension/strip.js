/*
 * Tickerline renderer (shared by the extension, its popup, the self-view overlay and the lab).
 *
 * Draws up to two news-style bars over a video frame. Each bar has:
 *   - its own position and size, as percentages of the frame
 *   - a motion mode: static, rotate (swap every `seconds`) or scroll (marquee)
 *   - a look: panel shape and fill, typeface, weight, tracking, case, shadow
 *
 * Geometry is percentage based so the same config renders identically on a
 * 1280x720 camera frame, a popup preview and a self-view overlay.
 *
 * Note on "glass": the bar is translucent and softly graded, but nothing is
 * actually blurred. A real frosted effect would mean sampling the pixels behind
 * the bar, and the self-view overlay is a transparent canvas sitting above the
 * video with no pixels to sample. Faking it the same way in both paths keeps
 * your own tile and the outgoing frame identical, which matters more.
 */
(function (root) {
  'use strict';

  // Width of the safe zone relative to frame height. 3:4 = narrowest tile we plan for.
  const SAFE_ASPECT = 3 / 4;
  const SEP = '   ·   ';
  const MODES = ['static', 'rotate', 'scroll'];
  const SHAPES = ['full', 'pill'];
  const FILLS = ['solid', 'gradient', 'glass', 'liquid', 'none'];

  // System faces first, so this picks up SF on macOS and Segoe UI Variable on
  // Windows 11 rather than falling back to something generic.
  const FONTS = {
    display:
      '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI Variable Display", "Segoe UI", Inter, system-ui, sans-serif',
    text: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI Variable Text", "Segoe UI", Inter, system-ui, sans-serif',
    mono: 'ui-monospace, "SF Mono", "JetBrains Mono", "Cascadia Code", Consolas, monospace',
    serif: '"New York", "Iowan Old Style", "Palatino Linotype", Georgia, serif',
  };
  const FAMILIES = Object.keys(FONTS);

  const BAR_STYLE = Object.freeze({
    shape: 'pill',
    fill: 'glass',
    font: 'display',
    weight: 600,
    tracking: 0,
    uppercase: false,
    shadow: true,
    divider: false,
  });

  const DEFAULT_TOP = Object.freeze(
    Object.assign({}, BAR_STYLE, {
      enabled: true,
      mode: 'static',
      items: Object.freeze(['Your Company']),
      xPct: 0,
      yPct: 4,
      widthPct: 100,
      heightPct: 11,
      speed: 70,
      seconds: 4,
    })
  );

  const DEFAULT_BOTTOM = Object.freeze(
    Object.assign({}, BAR_STYLE, {
      enabled: true,
      mode: 'scroll',
      items: Object.freeze(['Your Name · Your Role', '+91 00000 00000', 'yourcompany.com']),
      xPct: 0,
      yPct: 84,
      widthPct: 100,
      heightPct: 11,
      speed: 70,
      seconds: 4,
      weight: 500,
    })
  );

  const DEFAULTS = Object.freeze({
    enabled: true,
    color: '#0B0B0D',
    textColor: '#FFFFFF',
    accent: '#0A84FF',
    opacity: 0.58,
    unmirror: true,
    qrUrl: '',
    top: DEFAULT_TOP,
    bottom: DEFAULT_BOTTOM,
  });

  function clamp(v, lo, hi) {
    v = Number(v);
    if (!Number.isFinite(v)) return lo;
    return Math.min(hi, Math.max(lo, v));
  }

  function isHex(c) {
    return typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c);
  }

  function rgba(hex, alpha) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function pick(value, list, fallback) {
    return list.indexOf(value) >= 0 ? value : fallback;
  }

  /*
   * An explicitly empty list stays empty: clearing the text is how you say
   * "logo only". The fallback is only for a config that never mentioned items.
   */
  function cleanItems(list, fallback) {
    if (!Array.isArray(list)) return fallback.slice();
    return list.map((s) => String(s).trim().slice(0, 120)).filter(Boolean).slice(0, 8);
  }

  /**
   * Accepts both the current shape and the older one (top.text + bottom.segments
   * + a single global heightPct), so saved settings survive an upgrade.
   */
  function normalizeBar(raw, defaults, legacyHeightPct) {
    const b = raw && typeof raw === 'object' ? raw : {};
    let items = b.items;
    if (!Array.isArray(items)) {
      if (Array.isArray(b.segments)) items = b.segments;
      // an empty legacy text field also means "nothing here", not "use the default"
      else if (typeof b.text === 'string') items = b.text.trim() ? [b.text] : [];
    }
    return {
      enabled: b.enabled !== undefined ? !!b.enabled : defaults.enabled,
      mode: pick(b.mode, MODES, defaults.mode),
      items: cleanItems(items, defaults.items),
      xPct: clamp(b.xPct ?? defaults.xPct, 0, 100),
      yPct: clamp(b.yPct ?? defaults.yPct, 0, 100),
      widthPct: clamp(b.widthPct ?? defaults.widthPct, 10, 100),
      heightPct: clamp(b.heightPct ?? legacyHeightPct ?? defaults.heightPct, 4, 40),
      speed: clamp(b.speed ?? defaults.speed, 10, 400),
      seconds: clamp(b.seconds ?? defaults.seconds, 1.5, 30),
      shape: pick(b.shape, SHAPES, defaults.shape),
      fill: pick(b.fill, FILLS, defaults.fill),
      font: pick(b.font, FAMILIES, defaults.font),
      weight: clamp(b.weight ?? defaults.weight, 100, 900),
      tracking: clamp(b.tracking ?? defaults.tracking, -0.05, 0.4),
      uppercase: b.uppercase !== undefined ? !!b.uppercase : defaults.uppercase,
      shadow: b.shadow !== undefined ? !!b.shadow : defaults.shadow,
      divider: b.divider !== undefined ? !!b.divider : defaults.divider,
    };
  }

  /** Fill in missing fields and sanitise values so drawing never throws. */
  function normalize(cfg) {
    const c = cfg && typeof cfg === 'object' ? cfg : {};
    return {
      enabled: c.enabled !== undefined ? !!c.enabled : DEFAULTS.enabled,
      color: isHex(c.color) ? c.color : DEFAULTS.color,
      textColor: isHex(c.textColor) ? c.textColor : DEFAULTS.textColor,
      accent: isHex(c.accent) ? c.accent : DEFAULTS.accent,
      opacity: clamp(c.opacity ?? DEFAULTS.opacity, 0.1, 1),
      unmirror: c.unmirror !== undefined ? !!c.unmirror : DEFAULTS.unmirror,
      qrUrl: typeof c.qrUrl === 'string' ? c.qrUrl.trim().slice(0, 150) : DEFAULTS.qrUrl,
      top: normalizeBar(c.top, DEFAULT_TOP, c.heightPct),
      bottom: normalizeBar(c.bottom, DEFAULT_BOTTOM, c.heightPct),
    };
  }

  function fontFor(bar, px) {
    return `${bar.weight} ${px}px ${FONTS[bar.font]}`;
  }

  function label(bar, text) {
    return bar.uppercase ? String(text).toUpperCase() : String(text);
  }

  // Letter spacing is a recent canvas feature; ignore it where unsupported
  // rather than letting a template silently fail to apply.
  function applyType(ctx, bar, px) {
    ctx.font = fontFor(bar, px);
    if ('letterSpacing' in ctx) ctx.letterSpacing = (bar.tracking * px).toFixed(2) + 'px';
  }

  function clearType(ctx) {
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  }

  function cacheSet(map, key, val, limit) {
    if (map.size >= limit) map.delete(map.keys().next().value);
    map.set(key, val);
  }

  const measureCache = new Map();
  function measure(ctx, bar, text, px) {
    const key = `${bar.font}|${bar.weight}|${bar.tracking}|${px}|${text}`;
    const hit = measureCache.get(key);
    if (hit !== undefined) {
      // refresh recency for LRU eviction
      measureCache.delete(key);
      measureCache.set(key, hit);
      return hit;
    }
    applyType(ctx, bar, px);
    const w = ctx.measureText(text).width;
    cacheSet(measureCache, key, w, 300);
    return w;
  }

  const fitCache = new Map();
  function fitFont(ctx, bar, text, maxW, startPx, minPx) {
    const key = `${bar.font}|${bar.weight}|${bar.tracking}|${Math.round(maxW)}|${startPx}|${text}`;
    const hit = fitCache.get(key);
    if (hit) {
      fitCache.delete(key);
      fitCache.set(key, hit);
      return hit;
    }
    let px = startPx;
    let w = measure(ctx, bar, text, px);
    while (w > maxW && px > minPx) {
      px = Math.max(minPx, Math.floor(px * 0.92));
      w = measure(ctx, bar, text, px);
    }
    const res = { px: px, width: Math.min(w, maxW) };
    cacheSet(fitCache, key, res, 300);
    return res;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(x, y, w, h, r);
      return;
    }
    r = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function panelPath(ctx, bar, r) {
    if (bar.shape === 'pill') roundRect(ctx, r.x, r.y, r.w, r.h, r.h / 2);
    else roundRect(ctx, r.x, r.y, r.w, r.h, 0);
  }

  function drawPanel(ctx, bar, c, r, edge) {
    if (bar.fill === 'none') return;
    ctx.save();
    panelPath(ctx, bar, r);

    if (bar.fill === 'solid') {
      ctx.globalAlpha = c.opacity;
      ctx.fillStyle = c.color;
      ctx.fill();
    } else if (bar.fill === 'liquid') {
      // Optical glass body: brighter top & bottom edges with a clearer centre.
      const g = ctx.createLinearGradient(r.x, r.y, r.x + r.w * 0.25, r.y + r.h);
      g.addColorStop(0, rgba(c.color, Math.min(1, c.opacity * 0.88)));
      g.addColorStop(0.5, rgba(c.color, Math.max(0.08, c.opacity * 0.56)));
      g.addColorStop(1, rgba(c.color, Math.min(1, c.opacity * 0.78)));
      ctx.fillStyle = g;
      ctx.fill();

      // Clipped specular caustics + Fresnel lens rim inside the capsule.
      ctx.save();
      ctx.clip();

      const sheen = ctx.createLinearGradient(0, r.y, 0, r.y + r.h * 0.54);
      sheen.addColorStop(0, 'rgba(255, 255, 255, 0.26)');
      sheen.addColorStop(0.35, 'rgba(255, 255, 255, 0.08)');
      sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = sheen;
      ctx.fillRect(r.x, r.y, r.w, r.h * 0.54);

      const bounce = ctx.createLinearGradient(0, r.y + r.h * 0.62, 0, r.y + r.h);
      bounce.addColorStop(0, rgba(c.accent, 0));
      bounce.addColorStop(1, rgba(c.accent, 0.14));
      ctx.fillStyle = bounce;
      ctx.fillRect(r.x, r.y + r.h * 0.62, r.w, r.h * 0.38);

      // Top meniscus catchlight.
      ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
      ctx.fillRect(r.x, r.y, r.w, Math.max(1, Math.round(r.h * 0.024)));

      // Diagonal Fresnel rim around the clipped perimeter.
      const rim = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
      rim.addColorStop(0, 'rgba(255, 255, 255, 0.62)');
      rim.addColorStop(0.3, 'rgba(255, 255, 255, 0.16)');
      rim.addColorStop(0.68, rgba(c.accent, 0.28));
      rim.addColorStop(1, 'rgba(255, 255, 255, 0.46)');
      panelPath(ctx, bar, r);
      ctx.lineWidth = Math.max(1.5, Math.round(r.h * 0.05));
      ctx.strokeStyle = rim;
      ctx.stroke();
      ctx.restore();
    } else {
      // gradient and glass both grade top-to-bottom; glass just sits lighter
      const top = bar.fill === 'glass' ? c.opacity * 0.96 : c.opacity;
      const bottom = bar.fill === 'glass' ? c.opacity * 0.76 : c.opacity * 0.86;
      const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
      g.addColorStop(0, rgba(c.color, top));
      g.addColorStop(1, rgba(c.color, bottom));
      ctx.fillStyle = g;
      ctx.fill();
    }

    if (bar.fill === 'glass') {
      // hairline along the top edge, the way a translucent surface catches light
      ctx.save();
      ctx.clip();
      ctx.fillStyle = rgba(c.textColor, 0.16);
      ctx.fillRect(r.x, r.y, r.w, Math.max(1, Math.round(r.h * 0.022)));
      ctx.restore();
    }

    if (bar.divider) {
      ctx.save();
      ctx.clip();
      ctx.fillStyle = rgba(c.accent, 0.95);
      const lineH = Math.max(1, Math.round(r.h * 0.05));
      ctx.fillRect(r.x, edge === 'bottom' ? r.y + r.h - lineH : r.y, r.w, lineH);
      ctx.restore();
    }
    ctx.restore();
  }

  function drawText(ctx, bar, c, text, x, cy, px) {
    ctx.save();
    applyType(ctx, bar, px);
    ctx.fillStyle = c.textColor;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    if (bar.shadow) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = Math.max(1, px * 0.18);
      ctx.shadowOffsetY = Math.max(1, px * 0.045);
    }
    ctx.fillText(text, x, cy);
    clearType(ctx);
    ctx.restore();
  }

  function drawGuides(ctx, w, h) {
    ctx.save();
    ctx.lineWidth = Math.max(1, Math.round(h / 240));
    const lines = [];
    if (w / h > 1.5) lines.push({ cw: h * 1.5, color: '#D85A30', dash: [10, 7] }); // 3:2 grid tile
    lines.push({ cw: Math.min(w, h * SAFE_ASPECT), color: '#7F77DD', dash: [3, 5] }); // portrait tile
    for (const l of lines) {
      const x0 = (w - l.cw) / 2;
      ctx.strokeStyle = l.color;
      ctx.setLineDash(l.dash);
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      ctx.lineTo(x0, h);
      ctx.moveTo(x0 + l.cw, 0);
      ctx.lineTo(x0 + l.cw, h);
      ctx.stroke();
    }
    ctx.restore();
  }

  function barRect(bar, w, h) {
    const bw = (bar.widthPct / 100) * w;
    const bh = (bar.heightPct / 100) * h;
    // keep the bar inside the frame even if the saved position would push it out
    const bx = Math.min((bar.xPct / 100) * w, Math.max(0, w - bw));
    const by = Math.min((bar.yPct / 100) * h, Math.max(0, h - bh));
    const r = { x: bx, y: by, w: bw, h: bh };
    if (bar.shape === 'pill') {
      // inset a touch so a pill reads as a floating object, not a cropped bar
      const inset = Math.min(r.h * 0.18, r.w * 0.04);
      r.x += inset;
      r.w -= inset * 2;
    }
    return r;
  }

  function logoSize(logo, r, pad) {
    if (!logo || !logo.width || !logo.height) return null;
    const maxH = r.h - pad * 2;
    const maxW = (r.w - pad * 2) * 0.45;
    if (maxH <= 0 || maxW <= 0) return null;
    const lw = Math.min((logo.width * maxH) / logo.height, maxW);
    return { w: lw, h: (logo.height * lw) / logo.width };
  }

  function qrBox(bar, r, qrUrl) {
    if (!qrUrl || !root.MeetStripQR || r.h < 18) return null;
    const qr = root.MeetStripQR.encode(qrUrl);
    if (!qr) return null;
    const pad = Math.max(2, Math.round(r.h * 0.09));
    const size = r.h - pad * 2;
    if (size < 14 || size > r.w * 0.35) return null;
    const rightInset = bar.shape === 'pill' ? Math.max(pad, Math.round(r.h * 0.22)) : pad;
    return {
      qr,
      size,
      pad,
      x: r.x + r.w - rightInset - size,
      y: r.y + pad,
      usedRight: rightInset + size + pad,
    };
  }

  function drawQR(ctx, box) {
    if (!box) return;
    ctx.save();
    roundRect(ctx, box.x, box.y, box.size, box.size, Math.max(2, Math.round(box.size * 0.12)));
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    const { size: n, modules } = box.qr;
    const inner = box.size * 0.84;
    const cell = inner / n;
    const x0 = box.x + (box.size - inner) / 2;
    const y0 = box.y + (box.size - inner) / 2;
    ctx.fillStyle = '#0B0B0D';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (modules[r * n + c]) {
          ctx.fillRect(x0 + c * cell, y0 + r * cell, Math.ceil(cell), Math.ceil(cell));
        }
      }
    }
    ctx.restore();
  }

  function drawMarquee(ctx, bar, c, r, nowMs) {
    if (!bar.items.length) return; // nothing to scroll; don't chase bare separators
    const px = Math.max(9, Math.round(r.h * 0.44));
    const text = label(bar, bar.items.join(SEP) + SEP);
    const tw = measure(ctx, bar, text, px);
    if (tw < 1) return;

    // Scroll inside an inset box rather than the panel itself: clipping against a
    // pill's curve slices glyphs mid-stroke. On a straight edge, with a little
    // room to spare, the cut reads as deliberate.
    const edgeInset = bar.shape === 'pill' ? r.h * 0.42 : r.h * 0.14;
    const box = { x: r.x + edgeInset, y: r.y, w: r.w - edgeInset * 2, h: r.h };
    if (box.w < 1) return;

    const offset = ((nowMs / 1000) * bar.speed) % tw;
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    // start one full copy to the left of the box, then tile across it
    let first = box.x + box.w - offset;
    first -= Math.ceil((first - box.x) / tw) * tw;
    const cy = box.y + box.h / 2;
    for (let x = first; x < box.x + box.w; x += tw) drawText(ctx, bar, c, text, x, cy, px);
    ctx.restore();
  }

  function drawFixed(ctx, bar, c, r, nowMs, logo, qbox) {
    const pad = Math.max(2, Math.round(r.h * 0.22));
    const rightReserved = qbox ? qbox.usedRight : 0;
    const availW = r.w - rightReserved;
    const innerW = availW - pad * 2;
    if (innerW <= 0) return;
    const startPx = Math.round(r.h * 0.42);
    const minPx = Math.max(9, Math.round(r.h * 0.22));
    const idx =
      bar.mode === 'rotate' && bar.items.length > 1
        ? Math.floor(nowMs / (bar.seconds * 1000)) % bar.items.length
        : 0;
    const text = bar.items.length ? label(bar, bar.items[idx] || '') : '';

    const box = logoSize(logo, r, pad);
    const lw = box ? box.w : 0;
    const lh = box ? box.h : 0;
    // only reserve the gap when the logo and text are actually side by side,
    // otherwise a logo on its own would sit off centre
    const gap = lw && text ? Math.round(pad * 0.9) : 0;
    let tw = 0;
    let px = startPx;
    if (text) {
      const fit = fitFont(ctx, bar, text, innerW - lw - gap, startPx, minPx);
      tw = fit.width;
      px = fit.px;
    }

    ctx.save();
    panelPath(ctx, bar, r);
    ctx.clip();
    let x = r.x + (availW - (lw + gap + tw)) / 2;
    const cy = r.y + r.h / 2;
    if (lw) {
      ctx.drawImage(logo, x, cy - lh / 2, lw, lh);
      x += lw + gap;
    }
    if (text) drawText(ctx, bar, c, text, x, cy, px);
    ctx.restore();
  }

  function drawOneBar(ctx, bar, c, w, h, nowMs, logo, edge, qrUrl) {
    if (!bar.enabled) return;
    const hasLogo = !!(logo && logo.width && logo.height);
    const r = barRect(bar, w, h);
    if (r.w < 1 || r.h < 1) return;
    const qbox = qrBox(bar, r, qrUrl);
    // a bar with only a logo or QR is valid; a bar with none is not
    if (!bar.items.length && !hasLogo && !qbox) return;
    drawPanel(ctx, bar, c, r, edge);
    if (qbox) drawQR(ctx, qbox);

    if (bar.mode !== 'scroll') {
      drawFixed(ctx, bar, c, r, nowMs, logo, qbox);
      return;
    }

    // A marquee can't centre a logo with the text, so pin it to the left of the
    // bar and scroll the items through whatever width is left.
    const pad = Math.max(2, Math.round(r.h * 0.22));
    const box = logoSize(logo, r, pad);
    const usedLeft = box ? pad + box.w + pad : 0;
    const usedRight = qbox ? qbox.usedRight : 0;
    if (box) {
      ctx.save();
      panelPath(ctx, bar, r);
      ctx.clip();
      ctx.drawImage(logo, r.x + pad, r.y + (r.h - box.h) / 2, box.w, box.h);
      ctx.restore();
    }
    const remW = r.w - usedLeft - usedRight;
    if (remW > 1) drawMarquee(ctx, bar, c, { x: r.x + usedLeft, y: r.y, w: remW, h: r.h }, nowMs);
  }

  function barHasContent(bar, logo, qrUrl) {
    if (!bar || !bar.enabled) return false;
    const hasLogo = !!(logo && logo.width && logo.height);
    const hasQr = !!(qrUrl && root.MeetStripQR && root.MeetStripQR.encode(qrUrl));
    return bar.items.length > 0 || hasLogo || hasQr;
  }

  /** Whether a normalized config + logo will draw anything visible. */
  function hasContent(cfg, logo) {
    return !!(
      cfg &&
      cfg.enabled &&
      (barHasContent(cfg.top, logo, '') || barHasContent(cfg.bottom, null, cfg.qrUrl))
    );
  }

  function rotateIndex(bar, nowMs) {
    return bar.mode === 'rotate' && bar.items.length > 1
      ? Math.floor(nowMs / (bar.seconds * 1000)) % bar.items.length
      : 0;
  }

  /**
   * Draw the strip onto a 2D context. The context may already hold a camera
   * frame (extension, lab) or be transparent (self-view overlay).
   * @param {CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D} ctx
   * @param {number} w frame width
   * @param {number} h frame height
   * @param {object} cfg normalised config (see normalize)
   * @param {ImageBitmap|HTMLImageElement|null} logo drawn in the top bar
   * @param {number} nowMs clock for rotation and scrolling
   * @param {{guides?: boolean}} [opts]
   */
  function draw(ctx, w, h, cfg, logo, nowMs, opts) {
    const c = cfg;
    if (!c || !c.enabled) {
      if (opts && opts.guides) drawGuides(ctx, w, h);
      return;
    }
    ctx.save();
    drawOneBar(ctx, c.top, c, w, h, nowMs, logo, 'bottom', '');
    drawOneBar(ctx, c.bottom, c, w, h, nowMs, null, 'top', c.qrUrl);
    ctx.restore();
    if (opts && opts.guides) drawGuides(ctx, w, h);
  }

  function canUseOffscreen() {
    return (
      typeof OffscreenCanvas === 'function' &&
      typeof OffscreenCanvas.prototype.getContext === 'function'
    );
  }

  function ensureSurface(slot, w, h) {
    const cw = Math.max(1, Math.ceil(w));
    const ch = Math.max(1, Math.ceil(h));
    if (!slot.canvas || slot.canvas.width !== cw || slot.canvas.height !== ch) {
      slot.canvas = new OffscreenCanvas(cw, ch);
      slot.ctx = slot.canvas.getContext('2d');
      slot.key = '';
    }
    return slot;
  }

  function barStyleKey(bar, c, w, h, logoKey, idx, qrUrl) {
    return [
      w, h,
      c.color, c.textColor, c.accent, c.opacity,
      bar.mode, bar.shape, bar.fill, bar.font, bar.weight,
      bar.tracking, bar.uppercase ? 1 : 0, bar.shadow ? 1 : 0, bar.divider ? 1 : 0,
      bar.xPct, bar.yPct, bar.widthPct, bar.heightPct,
      idx, logoKey, qrUrl || '',
      bar.items.join('\u0001'),
    ].join('|');
  }

  /**
   * Stateful offscreen-cached compositor for per-frame rendering loops
   * (outgoing VideoFrame pipeline, self-view overlay, popup preview, lab).
   * Pre-renders static/rotate bars and scrolling marquee text sprites so
   * per-frame work reduces to a few GPU-to-GPU drawImage blits.
   */
  function createCompositor() {
    const logoIds = new WeakMap();
    let nextLogoId = 1;
    const slots = {
      top: { panel: {}, sprite: {} },
      bottom: { panel: {}, sprite: {} },
    };

    function idForLogo(logo) {
      if (!logo || !logo.width || !logo.height) return 0;
      let id = logoIds.get(logo);
      if (!id) {
        id = nextLogoId++;
        logoIds.set(logo, id);
      }
      return id;
    }

    function drawBarCached(ctx, slot, bar, c, w, h, nowMs, logo, edge, qrUrl) {
      if (!barHasContent(bar, logo, qrUrl)) return;
      const r = barRect(bar, w, h);
      if (r.w < 1 || r.h < 1) return;

      const ox = Math.floor(r.x);
      const oy = Math.floor(r.y);
      const sw = Math.max(1, Math.ceil(r.x + r.w) - ox);
      const sh = Math.max(1, Math.ceil(r.y + r.h) - oy);
      const lKey = idForLogo(logo);

      if (bar.mode !== 'scroll') {
        const idx = rotateIndex(bar, nowMs);
        const key = barStyleKey(bar, c, w, h, lKey, idx, qrUrl);
        const panel = ensureSurface(slot.panel, sw, sh);
        if (panel.key !== key) {
          panel.ctx.setTransform(1, 0, 0, 1, 0, 0);
          panel.ctx.clearRect(0, 0, sw, sh);
          panel.ctx.translate(-ox, -oy);
          drawOneBar(panel.ctx, bar, c, w, h, nowMs, logo, edge, qrUrl);
          panel.key = key;
        }
        ctx.drawImage(panel.canvas, ox, oy);
        return;
      }

      // Scroll mode: cache panel + pinned logo + QR separately from the scrolling text sprite.
      const panelKey = barStyleKey(bar, c, w, h, lKey, 'scroll-panel', qrUrl);
      const panel = ensureSurface(slot.panel, sw, sh);
      const pad = Math.max(2, Math.round(r.h * 0.22));
      const box = lKey ? logoSize(logo, r, pad) : null;
      const qbox = qrBox(bar, r, qrUrl);
      if (panel.key !== panelKey) {
        panel.ctx.setTransform(1, 0, 0, 1, 0, 0);
        panel.ctx.clearRect(0, 0, sw, sh);
        panel.ctx.translate(-ox, -oy);
        drawPanel(panel.ctx, bar, c, r, edge);
        if (box) {
          panel.ctx.save();
          panelPath(panel.ctx, bar, r);
          panel.ctx.clip();
          panel.ctx.drawImage(logo, r.x + pad, r.y + (r.h - box.h) / 2, box.w, box.h);
          panel.ctx.restore();
        }
        if (qbox) drawQR(panel.ctx, qbox);
        panel.key = panelKey;
      }
      ctx.drawImage(panel.canvas, ox, oy);

      if (!bar.items.length) return;
      const usedLeft = box ? pad + box.w + pad : 0;
      const usedRight = qbox ? qbox.usedRight : 0;
      const mr = (usedLeft || usedRight)
        ? { x: r.x + usedLeft, y: r.y, w: r.w - usedLeft - usedRight, h: r.h }
        : r;
      if (mr.w <= 1) return;

      const px = Math.max(9, Math.round(mr.h * 0.44));
      const text = label(bar, bar.items.join(SEP) + SEP);
      const tw = measure(panel.ctx, bar, text, px);
      if (tw < 1) return;

      const edgeInset = bar.shape === 'pill' ? mr.h * 0.42 : mr.h * 0.14;
      const clipBox = { x: mr.x + edgeInset, y: mr.y, w: mr.w - edgeInset * 2, h: mr.h };
      if (clipBox.w < 1) return;

      // Guard against huge GPU textures on extreme item lengths at 4K.
      if (tw > 4096) {
        drawMarquee(ctx, bar, c, mr, nowMs);
        return;
      }

      const spriteKey = [
        sh, px, (r.y - oy).toFixed(2), mr.h.toFixed(2), c.textColor,
        bar.font, bar.weight, bar.tracking, bar.uppercase ? 1 : 0, bar.shadow ? 1 : 0,
        text,
      ].join('|');
      const spriteW = Math.ceil(tw);
      const sprite = ensureSurface(slot.sprite, spriteW, sh);
      if (sprite.key !== spriteKey) {
        sprite.ctx.setTransform(1, 0, 0, 1, 0, 0);
        sprite.ctx.clearRect(0, 0, spriteW, sh);
        const cy = (r.y - oy) + mr.h / 2;
        // Draw at -tw and 0 so shadowBlur/overhangs at the wrap seam stay continuous.
        drawText(sprite.ctx, bar, c, text, -tw, cy, px);
        drawText(sprite.ctx, bar, c, text, 0, cy, px);
        drawText(sprite.ctx, bar, c, text, tw, cy, px);
        sprite.key = spriteKey;
      }

      const offset = ((nowMs / 1000) * bar.speed) % tw;
      ctx.save();
      ctx.beginPath();
      ctx.rect(clipBox.x, clipBox.y, clipBox.w, clipBox.h);
      ctx.clip();
      let first = clipBox.x + clipBox.w - offset;
      first -= Math.ceil((first - clipBox.x) / tw) * tw;
      for (let x = first; x < clipBox.x + clipBox.w; x += tw) {
        ctx.drawImage(sprite.canvas, 0, 0, tw, sh, x, oy, tw, sh);
      }
      ctx.restore();
    }

    return {
      draw(ctx, w, h, cfg, logo, nowMs, opts) {
        if (!canUseOffscreen()) {
          draw(ctx, w, h, cfg, logo, nowMs, opts);
          return;
        }
        const c = cfg;
        if (!c || !c.enabled) {
          if (opts && opts.guides) drawGuides(ctx, w, h);
          return;
        }
        ctx.save();
        drawBarCached(ctx, slots.top, c.top, c, w, h, nowMs, logo, 'bottom', '');
        drawBarCached(ctx, slots.bottom, c.bottom, c, w, h, nowMs, null, 'top', c.qrUrl);
        ctx.restore();
        if (opts && opts.guides) drawGuides(ctx, w, h);
      },
      reset() {
        slots.top.panel.key = '';
        slots.top.sprite.key = '';
        slots.bottom.panel.key = '';
        slots.bottom.sprite.key = '';
      },
    };
  }

  const api = {
    DEFAULTS: DEFAULTS,
    MODES: MODES,
    SHAPES: SHAPES,
    FILLS: FILLS,
    FAMILIES: FAMILIES,
    normalize: normalize,
    hasContent: hasContent,
    rotateIndex: rotateIndex,
    draw: draw,
    createCompositor: createCompositor,
    drawGuides: drawGuides,
    barRect: barRect,
    SAFE_ASPECT: SAFE_ASPECT,
  };
  try {
    Object.defineProperty(root, 'MeetStrip', { value: api, configurable: true });
  } catch (e) {
    root.MeetStrip = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
