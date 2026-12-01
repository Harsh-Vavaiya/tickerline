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
    const ctx = {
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
      fill: () => {},
      fillRect: (...a) => rects.push(a),
      fillText: () => {},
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
    const cfg = R.normalize({
      top: { enabled: false },
      bottom: { enabled: true, items: ['Alex'], mode: 'static', heightPct: 12 },
      qrUrl: 'https://cal.com/alex',
    });
    R.draw(ctx, 1280, 720, cfg, null, 0);
    expect(rects.length).toBeGreaterThan(50);
  });
});
