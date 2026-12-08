import { describe, expect, it } from 'vitest';
import '../extension/qr.js';
import '../extension/strip.js';

const QR = globalThis.MeetStripQR;
const R = globalThis.MeetStrip;

describe('MeetStripQR', () => {
  it('returns null for empty or oversized strings', () => {
    expect(QR.encode('')).toBeNull();
    expect(QR.encode('   ')).toBeNull();
    expect(QR.encode('a'.repeat(200))).toBeNull();
  });

  it('encodes URLs with valid QR finder and timing patterns', () => {
    const qr = QR.encode('https://cal.com/alex');
    expect(qr).not.toBeNull();
    expect(qr.size).toBe(25); // 20 bytes -> Version 2 (25x25) at ECL M
    const at = (r, c) => qr.modules[r * qr.size + c];

    // Top-left finder outer border + center 3x3
    for (let i = 0; i < 7; i++) {
      expect(at(0, i)).toBe(1);
      expect(at(6, i)).toBe(1);
      expect(at(i, 0)).toBe(1);
      expect(at(i, 6)).toBe(1);
    }
    expect(at(3, 3)).toBe(1);
    // Separator around top-left finder
    for (let i = 0; i < 8; i++) {
      expect(at(7, i)).toBe(0);
      expect(at(i, 7)).toBe(0);
    }
    // Dark module at (size - 8, 8)
    expect(at(qr.size - 8, 8)).toBe(1);
    // Timing pattern alternating along row 6
    expect(at(6, 8)).toBe(1);
    expect(at(6, 9)).toBe(0);
    expect(at(6, 10)).toBe(1);
  });

  it('renders a QR badge inside the bottom bar when qrUrl is set', () => {
    const rects = [];
    const ctx = makeCtx(rects);
    const cfg = R.normalize({
      top: { enabled: false },
      bottom: { enabled: true, items: ['Alex'], mode: 'static', heightPct: 12 },
      qrUrl: 'https://cal.com/alex',
    });
    R.draw(ctx, 1280, 720, cfg, null, 0);
    expect(rects.length).toBeGreaterThan(50);
  });

  it('validates qrPos and falls back to bottom-right for unknown values', () => {
    for (const p of R.QR_POSITIONS) {
      expect(R.normalize({ qrPos: p }).qrPos).toBe(p);
    }
    expect(R.normalize({ qrPos: 'nowhere' }).qrPos).toBe('bottom-right');
  });

  it('places QR right beside centered text in bottom-text mode', () => {
    const rects = [];
    const texts = [];
    const ctx = makeCtx(rects, texts);
    const cfg = R.normalize({
      top: { enabled: false },
      bottom: { enabled: true, items: ['Alex'], mode: 'static', heightPct: 12, shape: 'full' },
      qrUrl: 'https://cal.com/alex',
      qrPos: 'bottom-text',
    });
    R.draw(ctx, 1280, 720, cfg, null, 0);
    // Find the white QR pad fillRect (first fillRect after drawPanel's fill) or module rects
    const textCall = texts[0]; // ['Alex', x, cy]
    const firstQrMod = rects.find((r) => r[2] < 20 && r[3] < 20);
    // QR sits immediately to the right of the centered text, not pinned near x=1280
    expect(firstQrMod[0]).toBeGreaterThan(textCall[1]);
    expect(firstQrMod[0]).toBeLessThan(900);
  });

  it('renders a larger floating QR card beside the strip in float-bottom-right mode', () => {
    const rects = [];
    const fills = [];
    const ctx = makeCtx(rects, [], fills);
    const cfg = R.normalize({
      top: { enabled: false },
      bottom: { enabled: true, items: ['Alex Rivera'], mode: 'scroll', heightPct: 11, shape: 'pill' },
      qrUrl: 'https://cal.com/alex',
      qrPos: 'float-bottom-right',
    });
    R.draw(ctx, 1280, 720, cfg, null, 0);
    // Two panels drawn: the shrunk bottom pill and the floating QR card
    expect(fills.length).toBeGreaterThanOrEqual(2);
    // Module size inside the larger floating card (>100px) is bigger than inside the 79px bar
    const firstQrMod = rects.find((r) => r[2] < 20 && r[3] < 20);
    expect(firstQrMod[0]).toBeGreaterThan(1050);
  });

  it('places QR on the top bar when qrPos targets top', () => {
    const rects = [];
    const ctx = makeCtx(rects);
    const cfg = R.normalize({
      top: { enabled: true, items: ['Acme'], mode: 'static', heightPct: 12 },
      bottom: { enabled: false },
      qrUrl: 'https://cal.com/alex',
      qrPos: 'top-left',
    });
    expect(R.hasContent(cfg, null)).toBe(true);
    R.draw(ctx, 1280, 720, cfg, null, 0);
    const firstQrMod = rects.find((r) => r[2] < 20 && r[3] < 20);
    expect(firstQrMod[0]).toBeLessThan(150);
    expect(firstQrMod[1]).toBeLessThan(150);
  });

  it('keeps edge and floating QR codes inside the 3:2 Meet crop zone on wide bars', () => {
    const rects = [];
    const cfg = R.normalize({
      enabled: true,
      top: { enabled: false },
      bottom: { enabled: true, items: ['Alex'], widthPct: 100, shape: 'pill', mode: 'static' },
      qrUrl: 'https://cal.com/alex',
      qrPos: 'bottom-right',
    });
    R.draw(makeCtx(rects), 1280, 720, cfg, null, 0);
    const qrMods = rects.filter((r) => r[2] < 20 && r[3] < 20);
    expect(qrMods.length).toBeGreaterThan(20);
    const minX = Math.min(...qrMods.map((r) => r[0]));
    const maxX = Math.max(...qrMods.map((r) => r[0] + r[2]));
    expect(minX).toBeGreaterThanOrEqual(100);
    expect(maxX).toBeLessThanOrEqual(1180);
  });
});

function makeCtx(rects, texts = [], fills = []) {
  return {
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    rect: () => {},
    clip: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arcTo: () => {},
    arc: () => {},
    closePath: () => {},
    stroke: () => {},
    setLineDash: () => {},
    createLinearGradient: () => ({ addColorStop: () => {} }),
    fill: () => fills.push('fill'),
    fillRect: (...a) => rects.push(a),
    fillText: (...a) => texts.push(a),
    drawImage: () => {},
    measureText: (t) => ({ width: t.length * 8 }),
    set fillStyle(_) {},
    set strokeStyle(_) {},
    set lineWidth(_) {},
    set globalAlpha(_) {},
    set font(_) {},
    set textBaseline(_) {},
    set textAlign(_) {},
    set shadowColor(_) {},
    set shadowBlur(_) {},
    set shadowOffsetY(_) {},
  };
}
