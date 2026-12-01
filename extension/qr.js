/*
 * Minimal zero-dependency QR Code generator (ISO/IEC 18004, Byte mode, ECL M,
 * Versions 1..8, up to 152 UTF-8 bytes) for rendering scannable booking/site
 * QR badges directly onto the video strip with zero network requests.
 */
(function (root) {
  'use strict';

  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (() => {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  })();

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGenerator(ecCount) {
    let poly = [1];
    for (let i = 0; i < ecCount; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsCompute(data, ecCount) {
    const gen = rsGenerator(ecCount);
    const out = new Uint8Array(ecCount);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ out[0];
      out.copyWithin(0, 1);
      out[ecCount - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecCount; j++) out[j] ^= gfMul(gen[j + 1], factor);
      }
    }
    return out;
  }

  // Version 1..8 tables at Error Correction Level M:
  // [version, size, totalDataBytes, ecPerBlock, [[count, dataBytesPerBlock], ...], alignmentCenters]
  const VERSIONS_M = [
    [1, 21, 16, 10, [[1, 16]], []],
    [2, 25, 28, 16, [[1, 28]], [6, 18]],
    [3, 29, 44, 26, [[1, 44]], [6, 22]],
    [4, 33, 64, 18, [[2, 32]], [6, 26]],
    [5, 37, 86, 24, [[2, 43]], [6, 30]],
    [6, 41, 108, 16, [[4, 27]], [6, 34]],
    [7, 45, 124, 18, [[4, 31]], [6, 22, 38]],
    [8, 49, 154, 22, [[2, 38], [2, 39]], [6, 24, 42]],
  ];

  function encodeBytes(text) {
    if (typeof TextEncoder === 'function') return new TextEncoder().encode(text);
    const arr = [];
    for (let i = 0; i < text.length; i++) arr.push(text.charCodeAt(i) & 0xff);
    return new Uint8Array(arr);
  }

  function buildCodewords(bytes, spec) {
    const totalData = spec[2];
    const ecPerBlock = spec[3];
    const groups = spec[4];

    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };

    pushBits(0b0100, 4); // Byte mode
    pushBits(bytes.length, 8); // Char count (8 bits for V1..V9)
    for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);
    const capBits = totalData * 8;
    const term = Math.min(4, capBits - bits.length);
    for (let i = 0; i < term; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const data = new Uint8Array(totalData);
    let bi = 0;
    for (; bi < bits.length / 8; bi++) {
      let b = 0;
      for (let k = 0; k < 8; k++) b = (b << 1) | bits[bi * 8 + k];
      data[bi] = b;
    }
    const pads = [0xec, 0x11];
    for (let p = 0; bi < totalData; bi++, p ^= 1) data[bi] = pads[p];

    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (const [count, len] of groups) {
      for (let c = 0; c < count; c++) {
        const blk = data.subarray(offset, offset + len);
        dataBlocks.push(blk);
        ecBlocks.push(rsCompute(blk, ecPerBlock));
        offset += len;
      }
    }

    const out = [];
    const maxDataLen = dataBlocks.reduce((m, b) => Math.max(m, b.length), 0);
    for (let i = 0; i < maxDataLen; i++) {
      for (const b of dataBlocks) if (i < b.length) out.push(b[i]);
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (const b of ecBlocks) out.push(b[i]);
    }
    return new Uint8Array(out);
  }

  function formatBits(mask) {
    // ECL M = 00; 5-bit data = (00 << 3) | mask
    let d = mask & 7;
    let rem = d << 10;
    const gen = 0b10100110111;
    for (let i = 14; i >= 10; i--) {
      if ((rem >>> i) & 1) rem ^= gen << (i - 10);
    }
    return ((d << 10) | rem) ^ 0b101010000010010;
  }

  function versionBits(version) {
    let rem = version << 12;
    const gen = 0b1111100100101;
    for (let i = 17; i >= 12; i--) {
      if ((rem >>> i) & 1) rem ^= gen << (i - 12);
    }
    return (version << 12) | rem;
  }

  function makeMatrix(spec) {
    const version = spec[0];
    const size = spec[1];
    const centers = spec[5];
    // 0/1 = module value, -1 = unset; reserved tracks functional modules
    const grid = new Int8Array(size * size).fill(-1);
    const reserved = new Uint8Array(size * size);
    const set = (r, c, v, isRes) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      const idx = r * size + c;
      grid[idx] = v ? 1 : 0;
      if (isRes) reserved[idx] = 1;
    };

    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = r0 + dr, c = c0 + dc;
          if (r < 0 || c < 0 || r >= size || c >= size) continue;
          const on =
            dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 &&
            (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          set(r, c, on, true);
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Alignment patterns
    for (const r of centers) {
      for (const c of centers) {
        if (reserved[r * size + c]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const on = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
            set(r + dr, c + dc, on, true);
          }
        }
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      if (!reserved[6 * size + i]) set(6, i, i % 2 === 0, true);
      if (!reserved[i * size + 6]) set(i, 6, i % 2 === 0, true);
    }

    // Dark module + reserve format areas
    set(size - 8, 8, 1, true);
    for (let i = 0; i < 9; i++) {
      if (i !== 6) {
        reserved[8 * size + i] = 1;
        reserved[i * size + 8] = 1;
      }
    }
    for (let i = 0; i < 8; i++) {
      reserved[8 * size + (size - 1 - i)] = 1;
      reserved[(size - 1 - i) * size + 8] = 1;
    }

    // Version info for V7+
    if (version >= 7) {
      const vb = versionBits(version);
      for (let i = 0; i < 18; i++) {
        const bit = (vb >>> i) & 1;
        const a = Math.floor(i / 3);
        const b = size - 11 + (i % 3);
        set(a, b, bit, true);
        set(b, a, bit, true);
      }
    }

    return { size, grid, reserved };
  }

  function placeData(mat, codewords) {
    const { size, grid, reserved } = mat;
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let up = true;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < size; step++) {
        const r = up ? size - 1 - step : step;
        for (let k = 0; k < 2; k++) {
          const c = right - k;
          const idx = r * size + c;
          if (reserved[idx]) continue;
          let bit = 0;
          if (bitIdx < totalBits) {
            bit = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
          grid[idx] = bit;
        }
      }
      up = !up;
    }
  }

  const MASKS = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (_r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ];

  function applyMaskAndFormat(mat, maskIdx) {
    const { size, grid, reserved } = mat;
    const out = new Uint8Array(grid);
    const fn = MASKS[maskIdx];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const idx = r * size + c;
        if (!reserved[idx] && fn(r, c)) out[idx] ^= 1;
      }
    }
    const fmt = formatBits(maskIdx);
    for (let i = 0; i <= 5; i++) out[8 * size + i] = (fmt >>> (14 - i)) & 1;
    out[8 * size + 7] = (fmt >>> 8) & 1;
    out[8 * size + 8] = (fmt >>> 7) & 1;
    out[7 * size + 8] = (fmt >>> 6) & 1;
    for (let i = 0; i <= 5; i++) out[(5 - i) * size + 8] = (fmt >>> (5 - i)) & 1;
    for (let i = 0; i < 8; i++) out[8 * size + (size - 1 - i)] = (fmt >>> i) & 1;
    for (let i = 0; i < 7; i++) out[(size - 1 - i) * size + 8] = (fmt >>> (14 - i)) & 1;
    return out;
  }

  function penalty(grid, size) {
    let score = 0;
    // Rule 1: runs of 5+ same modules
    for (let r = 0; r < size; r++) {
      let run = 1, last = grid[r * size];
      for (let c = 1; c < size; c++) {
        const v = grid[r * size + c];
        if (v === last) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score += 1;
        } else {
          last = v;
          run = 1;
        }
      }
    }
    for (let c = 0; c < size; c++) {
      let run = 1, last = grid[c];
      for (let r = 1; r < size; r++) {
        const v = grid[r * size + c];
        if (v === last) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score += 1;
        } else {
          last = v;
          run = 1;
        }
      }
    }
    // Rule 2: 2x2 blocks
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = grid[r * size + c];
        if (v === grid[r * size + c + 1] && v === grid[(r + 1) * size + c] && v === grid[(r + 1) * size + c + 1]) {
          score += 3;
        }
      }
    }
    return score;
  }

  const cache = new Map();
  function encode(text) {
    const str = String(text || '').trim();
    if (!str) return null;
    const hit = cache.get(str);
    if (hit !== undefined) return hit;

    const bytes = encodeBytes(str);
    // 2 bytes header overhead (4-bit mode + 8-bit length + 4-bit terminator)
    const spec = VERSIONS_M.find((v) => v[2] >= bytes.length + 2);
    if (!spec) {
      cache.set(str, null);
      return null;
    }

    const codewords = buildCodewords(bytes, spec);
    const mat = makeMatrix(spec);
    placeData(mat, codewords);

    let bestGrid = null;
    let bestScore = Infinity;
    for (let m = 0; m < 8; m++) {
      const candidate = applyMaskAndFormat(mat, m);
      const s = penalty(candidate, spec[1]);
      if (s < bestScore) {
        bestScore = s;
        bestGrid = candidate;
      }
    }

    const res = { size: spec[1], modules: bestGrid };
    if (cache.size >= 64) cache.delete(cache.keys().next().value);
    cache.set(str, res);
    return res;
  }

  const api = { encode };
  try {
    Object.defineProperty(root, 'MeetStripQR', { value: api, configurable: true });
  } catch (e) {
    root.MeetStripQR = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
