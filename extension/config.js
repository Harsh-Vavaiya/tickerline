/*
 * Look templates for the strip.
 *
 * Kept separate from strip.js (the renderer) and free of chrome.* calls, so the
 * rules about what a template may change can be tested directly.
 */
(function (root) {
  'use strict';

  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function withoutLogo(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    const { logo, ...rest } = obj;
    return rest;
  }

  /*
   * Look templates. These set styling and geometry only - applying one keeps
   * your own text and logo, since a template is a look, not content.
   */
  const TEMPLATES = [
    {
      id: 'liquid',
      name: 'Liquid Glass',
      note: 'Optical glass capsules with specular Fresnel rim and soft glow.',
      cfg: {
        color: '#10141C',
        textColor: '#FFFFFF',
        accent: '#38BDF8',
        opacity: 0.56,
        top: {
          shape: 'pill', fill: 'liquid', font: 'display', weight: 600, tracking: -0.01,
          uppercase: false, shadow: true, divider: false,
          xPct: 0, yPct: 4, widthPct: 100, heightPct: 11, mode: 'static',
        },
        bottom: {
          shape: 'pill', fill: 'liquid', font: 'display', weight: 500, tracking: 0,
          uppercase: false, shadow: true, divider: false,
          xPct: 0, yPct: 84, widthPct: 100, heightPct: 11, mode: 'scroll',
        },
      },
    },
    {
      id: 'liquid-frost',
      name: 'Liquid Frost',
      note: 'Bright crystal glass pills with dark ink and crisp bevel.',
      cfg: {
        color: '#EEF2F7',
        textColor: '#111318',
        accent: '#0A84FF',
        opacity: 0.72,
        top: {
          shape: 'pill', fill: 'liquid', font: 'display', weight: 600, tracking: -0.01,
          uppercase: false, shadow: false, divider: false,
          xPct: 0, yPct: 4, widthPct: 100, heightPct: 11, mode: 'static',
        },
        bottom: {
          shape: 'pill', fill: 'liquid', font: 'text', weight: 500, tracking: 0,
          uppercase: false, shadow: false, divider: false,
          xPct: 0, yPct: 84, widthPct: 100, heightPct: 11, mode: 'scroll',
        },
      },
    },
    {
      id: 'keynote',
      name: 'Keynote',
      note: 'Dark glass pills, tight type. The default.',
      cfg: {
        color: '#0B0B0D',
        textColor: '#FFFFFF',
        accent: '#0A84FF',
        opacity: 0.58,
        top: {
          shape: 'pill', fill: 'glass', font: 'display', weight: 600, tracking: -0.01,
          uppercase: false, shadow: true, divider: false,
          xPct: 0, yPct: 4, widthPct: 100, heightPct: 11, mode: 'static',
        },
        bottom: {
          shape: 'pill', fill: 'glass', font: 'display', weight: 500, tracking: 0,
          uppercase: false, shadow: true, divider: false,
          xPct: 0, yPct: 84, widthPct: 100, heightPct: 11, mode: 'scroll',
        },
      },
    },
    {
      id: 'studio',
      name: 'Studio',
      note: 'Light frosted pills, near-black text.',
      cfg: {
        color: '#F5F5F7',
        textColor: '#1D1D1F',
        accent: '#0071E3',
        opacity: 0.82,
        top: {
          shape: 'pill', fill: 'glass', font: 'display', weight: 600, tracking: -0.01,
          uppercase: false, shadow: false, divider: false,
          xPct: 0, yPct: 4, widthPct: 100, heightPct: 11, mode: 'static',
        },
        bottom: {
          shape: 'pill', fill: 'glass', font: 'text', weight: 500, tracking: 0,
          uppercase: false, shadow: false, divider: false,
          xPct: 0, yPct: 84, widthPct: 100, heightPct: 11, mode: 'scroll',
        },
      },
    },
    {
      id: 'minimal',
      name: 'Minimal',
      note: 'No panel at all, just type with a soft shadow.',
      cfg: {
        color: '#000000',
        textColor: '#FFFFFF',
        accent: '#FFFFFF',
        opacity: 0.5,
        top: {
          shape: 'full', fill: 'none', font: 'display', weight: 600, tracking: 0.01,
          uppercase: false, shadow: true, divider: false,
          xPct: 0, yPct: 5, widthPct: 100, heightPct: 10, mode: 'static',
        },
        bottom: {
          shape: 'full', fill: 'none', font: 'display', weight: 500, tracking: 0.01,
          uppercase: false, shadow: true, divider: false,
          xPct: 0, yPct: 85, widthPct: 100, heightPct: 10, mode: 'rotate',
        },
      },
    },
    {
      id: 'editorial',
      name: 'Editorial',
      note: 'Serif headline over a quiet lower third.',
      cfg: {
        color: '#111113',
        textColor: '#F7F5F2',
        accent: '#C8A96A',
        opacity: 0.66,
        top: {
          shape: 'pill', fill: 'gradient', font: 'serif', weight: 600, tracking: 0,
          uppercase: false, shadow: true, divider: false,
          xPct: 0, yPct: 4, widthPct: 100, heightPct: 12, mode: 'static',
        },
        bottom: {
          shape: 'full', fill: 'gradient', font: 'serif', weight: 400, tracking: 0.02,
          uppercase: false, shadow: false, divider: true,
          xPct: 0, yPct: 86, widthPct: 100, heightPct: 10, mode: 'scroll',
        },
      },
    },
    {
      id: 'terminal',
      name: 'Terminal',
      note: 'Monospace, uppercase, wide tracking.',
      cfg: {
        color: '#07090C',
        textColor: '#E6F1FF',
        accent: '#30D158',
        opacity: 0.74,
        top: {
          shape: 'full', fill: 'solid', font: 'mono', weight: 500, tracking: 0.14,
          uppercase: true, shadow: false, divider: true,
          xPct: 0, yPct: 0, widthPct: 100, heightPct: 9, mode: 'static',
        },
        bottom: {
          shape: 'full', fill: 'solid', font: 'mono', weight: 500, tracking: 0.12,
          uppercase: true, shadow: false, divider: true,
          xPct: 0, yPct: 91, widthPct: 100, heightPct: 9, mode: 'scroll',
        },
      },
    },
    {
      id: 'broadcast',
      name: 'Broadcast',
      note: 'Full-width bars with an accent rule. The classic news look.',
      cfg: {
        color: '#0A3D62',
        textColor: '#FFFFFF',
        accent: '#E8B21A',
        opacity: 0.92,
        top: {
          shape: 'full', fill: 'gradient', font: 'display', weight: 700, tracking: 0.01,
          uppercase: true, shadow: false, divider: true,
          xPct: 0, yPct: 0, widthPct: 100, heightPct: 12, mode: 'static',
        },
        bottom: {
          shape: 'full', fill: 'gradient', font: 'display', weight: 600, tracking: 0.01,
          uppercase: false, shadow: false, divider: true,
          xPct: 0, yPct: 88, widthPct: 100, heightPct: 12, mode: 'scroll',
        },
      },
    },
    {
      id: 'newsdesk',
      name: 'Newsdesk · London',
      note: 'British global broadcast: deep crimson bar, crisp uppercase desk.',
      cfg: {
        color: '#8F0000',
        textColor: '#FFFFFF',
        accent: '#FFFFFF',
        opacity: 0.94,
        top: {
          shape: 'full', fill: 'solid', font: 'display', weight: 700, tracking: 0.04,
          uppercase: true, shadow: false, divider: true,
          xPct: 0, yPct: 0, widthPct: 100, heightPct: 11, mode: 'static',
        },
        bottom: {
          shape: 'full', fill: 'gradient', font: 'text', weight: 600, tracking: 0.01,
          uppercase: false, shadow: false, divider: true,
          xPct: 0, yPct: 88, widthPct: 100, heightPct: 12, mode: 'scroll',
        },
      },
    },
    {
      id: 'swiss',
      name: 'Swiss Grid · Zurich',
      note: 'Zurich modernism: stark alabaster bar, black type, signal red rule.',
      cfg: {
        color: '#F4F3EF',
        textColor: '#111111',
        accent: '#E1251B',
        opacity: 0.96,
        top: {
          shape: 'full', fill: 'solid', font: 'display', weight: 700, tracking: -0.02,
          uppercase: false, shadow: false, divider: true,
          xPct: 0, yPct: 0, widthPct: 100, heightPct: 11, mode: 'static',
        },
        bottom: {
          shape: 'full', fill: 'solid', font: 'text', weight: 500, tracking: 0,
          uppercase: false, shadow: false, divider: true,
          xPct: 0, yPct: 89, widthPct: 100, heightPct: 11, mode: 'scroll',
        },
      },
    },
    {
      id: 'market',
      name: 'Market Wire · NYC',
      note: 'Financial newsroom: obsidian frame, amber rule, mono ticker.',
      cfg: {
        color: '#090A0C',
        textColor: '#F9FAFB',
        accent: '#FF9F0A',
        opacity: 0.92,
        top: {
          shape: 'full', fill: 'solid', font: 'display', weight: 700, tracking: 0.06,
          uppercase: true, shadow: false, divider: true,
          xPct: 0, yPct: 0, widthPct: 100, heightPct: 9, mode: 'static',
        },
        bottom: {
          shape: 'full', fill: 'solid', font: 'mono', weight: 600, tracking: 0.06,
          uppercase: true, shadow: false, divider: true,
          xPct: 0, yPct: 90, widthPct: 100, heightPct: 10, mode: 'scroll',
        },
      },
    },
    {
      id: 'tokyo',
      name: 'Tokyo · Shibuya',
      note: 'Midnight indigo glass HUD with electric cyan edge and tight type.',
      cfg: {
        color: '#0A0F1E',
        textColor: '#E8F7FF',
        accent: '#00E5FF',
        opacity: 0.84,
        top: {
          shape: 'pill', fill: 'liquid', font: 'mono', weight: 600, tracking: 0.1,
          uppercase: true, shadow: true, divider: false,
          xPct: 0, yPct: 4, widthPct: 100, heightPct: 10, mode: 'static',
        },
        bottom: {
          shape: 'full', fill: 'gradient', font: 'display', weight: 600, tracking: 0.03,
          uppercase: false, shadow: true, divider: true,
          xPct: 0, yPct: 89, widthPct: 100, heightPct: 11, mode: 'scroll',
        },
      },
    },
    {
      id: 'monocle',
      name: 'Left Bank · Paris',
      note: 'Parisian editorial: espresso paper, serif type, warm brass rule.',
      cfg: {
        color: '#1D1916',
        textColor: '#FAF5EC',
        accent: '#D4A359',
        opacity: 0.88,
        top: {
          shape: 'pill', fill: 'gradient', font: 'serif', weight: 600, tracking: 0.02,
          uppercase: false, shadow: true, divider: false,
          xPct: 0, yPct: 4, widthPct: 100, heightPct: 11, mode: 'static',
        },
        bottom: {
          shape: 'full', fill: 'solid', font: 'serif', weight: 400, tracking: 0.03,
          uppercase: false, shadow: false, divider: true,
          xPct: 0, yPct: 88, widthPct: 100, heightPct: 12, mode: 'rotate',
        },
      },
    },
    {
      id: 'nordic',
      name: 'Nordic · Stockholm',
      note: 'Scandinavian calm: warm stone pills with international orange accent.',
      cfg: {
        color: '#EAE7E1',
        textColor: '#18181B',
        accent: '#FF4F00',
        opacity: 0.9,
        top: {
          shape: 'pill', fill: 'solid', font: 'display', weight: 600, tracking: -0.01,
          uppercase: false, shadow: false, divider: false,
          xPct: 0, yPct: 4, widthPct: 100, heightPct: 10, mode: 'static',
        },
        bottom: {
          shape: 'pill', fill: 'solid', font: 'text', weight: 500, tracking: 0,
          uppercase: false, shadow: false, divider: true,
          xPct: 0, yPct: 85, widthPct: 100, heightPct: 10, mode: 'scroll',
        },
      },
    },
    {
      id: 'sport',
      name: 'Matchday · Global',
      note: 'Live sports chyron: dark slate, bold uppercase, electric lime rule.',
      cfg: {
        color: '#111827',
        textColor: '#FFFFFF',
        accent: '#84CC16',
        opacity: 0.92,
        top: {
          shape: 'pill', fill: 'gradient', font: 'display', weight: 700, tracking: 0.04,
          uppercase: true, shadow: true, divider: false,
          xPct: 0, yPct: 4, widthPct: 100, heightPct: 11, mode: 'static',
        },
        bottom: {
          shape: 'full', fill: 'solid', font: 'display', weight: 700, tracking: 0.02,
          uppercase: true, shadow: false, divider: true,
          xPct: 0, yPct: 88, widthPct: 100, heightPct: 12, mode: 'scroll',
        },
      },
    },
  ];

  function templateById(id) {
    return TEMPLATES.find((t) => t.id === id) || null;
  }

  /**
   * Merge a template's look into the current config, keeping the user's own
   * words, logo, motion timings and on/off switches.
   */
  function applyTemplate(current, id) {
    const tpl = templateById(id);
    if (!tpl) return current;
    const cur = isPlainObject(current) ? current : {};
    const out = Object.assign({}, cur, withoutLogo(tpl.cfg));
    for (const key of ['top', 'bottom']) {
      out[key] = Object.assign({}, cur[key], tpl.cfg[key], {
        items: (cur[key] && cur[key].items) || undefined,
        enabled: cur[key] && cur[key].enabled !== undefined ? cur[key].enabled : true,
        mode: (cur[key] && cur[key].mode) || tpl.cfg[key].mode,
        speed: cur[key] && cur[key].speed,
        seconds: cur[key] && cur[key].seconds,
      });
      for (const k of Object.keys(out[key])) {
        if (out[key][k] === undefined) delete out[key][k];
      }
    }
    if (cur.logo) out.logo = cur.logo;
    if (cur.unmirror !== undefined) out.unmirror = cur.unmirror;
    if (cur.enabled !== undefined) out.enabled = cur.enabled;
    return out;
  }

  const api = {
    TEMPLATES: TEMPLATES,
    templateById: templateById,
    applyTemplate: applyTemplate,
  };
  try {
    Object.defineProperty(root, 'MeetStripConfig', { value: api, configurable: true });
  } catch (e) {
    root.MeetStripConfig = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
