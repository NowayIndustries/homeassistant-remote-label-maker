/* Placing icons on a remote and turning a label into its outputs: the Cricut cut SVG, an STL,
 * the on-screen mockup and the printable cheatsheet. No DOM access here, so it also runs in Node
 * (see test/check.js).
 *
 * Coordinates: mm, origin at the centre of the remote body's bounding box, y down.
 */
(function (root) {
  'use strict';
  const G = root.LM && root.LM.geom ? root.LM.geom : require('./geom.js');
  const I = root.LM && root.LM.icons ? root.LM.icons : require('./icons.js');
  const earcut = (root.earcut && root.earcut.default) || (typeof require !== 'undefined' && require('../vendor/earcut.min.js').default);

  const CAL_COLOR = '#c8c8c8';
  const GESTURE_NAMES = { press: 'Press', hold: 'Hold', double: 'Double press', long: 'Long press', turn: 'Turn', wheel: 'Wheel' };

  // --- Remotes ------------------------------------------------------------------------

  function bodyGeom(dev) {
    const b = dev.body;
    if (b.shape === 'circle') return G.circle(0, 0, b.d / 2, 256);
    if (b.shape === 'roundrect') {
      const r = Math.min(b.r || 0, b.w / 2, b.h / 2);
      return r > 0 ? G.buffer(G.box(-b.w / 2 + r, -b.h / 2 + r, b.w / 2 - r, b.h / 2 - r), r) : G.box(-b.w / 2, -b.h / 2, b.w / 2, b.h / 2);
    }
    if (b.shape === 'stadium') {
      const r = Math.min(b.w, b.h) / 2;
      return b.h >= b.w ? G.buffer(G.box(0, -b.h / 2 + r, 0.0001, b.h / 2 - r), r) : G.buffer(G.box(-b.w / 2 + r, 0, b.w / 2 - r, 0.0001), r);
    }
    if (b.shape === 'polygon') return G.poly(b.points);
    throw new Error(`Unknown body shape: ${b.shape}`);
  }

  function inside(pt, g) {
    // even-odd ray test over all rings
    let c = false;
    for (const r of g) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  }

  /** Alignment ticks: 0.6 mm wide, from 0.4 to 3.6 mm outside the body edge. angle 0 = up, 90 = right. */
  function ticksGeom(dev) {
    const body = bodyGeom(dev);
    const parts = (dev.ticks || []).map((t) => {
      const a = ((t.angle || 0) * Math.PI) / 180, ux = Math.sin(a), uy = -Math.cos(a);
      let x = t.x, y = t.y;
      if (x === undefined || y === undefined) {
        // walk out from the centre to the body edge
        let lo = 0, hi = 500;
        for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; inside([ux * m, uy * m], body) ? (lo = m) : (hi = m); }
        x = ux * lo; y = uy * lo;
      }
      const bar = G.box(-0.3, -3.6, 0.3, -0.4);           // pointing up from (0, 0)
      return G.translate(G.rotate(bar, t.angle || 0), x, y);
    });
    return G.union(...parts);
  }

  // --- Labels -------------------------------------------------------------------------

  /** Effective settings for one button: defaults from the remote, overridden by the label. */
  function buttonSettings(label, btn) {
    const s = (label.buttons && label.buttons[btn.id]) || {};
    const icon = s.icon !== undefined ? s.icon : btn.icon;
    const defSize = btn.size * ((label.scale || 100) / 100);
    return {
      icon: icon || null,
      size: s.size != null ? s.size : defSize,
      defaultSize: defSize,
      dx: s.dx || 0, dy: s.dy || 0,
      rotate: s.rotate || 0, mirror: !!s.mirror,
      sw: s.sw != null ? s.sw : label.lineWeight != null ? label.lineWeight : I.SW,
      // clean-up for cutting: on by default for icons from other sets (MDI, custom), which are not
      // drawn for vinyl; the built-in icons already follow the cutting rules
      cuttable: s.cuttable != null ? !!s.cuttable : !!icon && !I.byId[icon],
      actions: s.actions || {},
    };
  }

  const placedCache = new Map();
  /** Shape of one icon at its size, centred on (0, 0) (native icons: on their own origin). */
  function iconAt(id, set) {
    const icon = I.get(id);
    if (!icon) return [];
    const key = JSON.stringify([id, set.size, set.rotate, set.mirror, set.sw, set.cuttable]);
    if (placedCache.has(key)) return placedCache.get(key);
    let g = I.shape(id, set.sw);
    if (!g) return [];                       // MDI set not loaded (yet)
    if (icon.native) {
      if (set.rotate) g = G.rotate(g, set.rotate);
      if (set.mirror) g = G.scale(g, -1, 1);
      g = G.scale(g, set.size / I.nativeSize(id));
      if (set.cuttable) g = G.cuttable(g);
    } else {
      if (set.rotate) g = G.rotate(g, set.rotate, 3, 3);
      if (set.mirror) g = G.scale(g, -1, 1, 3, 3);
      g = G.scale(g, set.size / 6);
      if (set.cuttable) g = G.cuttable(g);
      const [x0, y0, x1, y1] = G.bounds(g);
      g = G.translate(g, -(x0 + x1) / 2, -(y0 + y1) / 2);
    }
    if (placedCache.size > 400) placedCache.clear();
    placedCache.set(key, g);
    return g;
  }

  /** All icons of a label in remote coordinates: [{btn, set, geom}]. */
  function placeIcons(label, dev) {
    const out = dev.buttons.map((btn) => {
      const set = buttonSettings(label, btn);
      const g = set.icon ? iconAt(set.icon, set) : [];
      return { btn, set, local: g, cx: btn.x, cy: btn.y };
    });
    // Rows: icons side by side with equal gaps, the row centred where the buttons' centres are.
    for (const row of dev.rows || []) {
      const items = row.buttons.map((id) => out.find((o) => o.btn.id === id)).filter(Boolean);
      const widths = items.map((o) => { const b = G.bounds(o.local); return o.local.length ? b[2] - b[0] : 0; });
      const present = items.filter((o, i) => widths[i] > 0);
      const total = widths.reduce((s, w) => s + w, 0) + (row.gap || 0) * Math.max(0, present.length - 1);
      const mid = items.reduce((s, o) => s + o.btn.x, 0) / items.length;
      let x = mid - total / 2;
      items.forEach((o, i) => { if (widths[i] > 0) { o.cx = x + widths[i] / 2; x += widths[i] + (row.gap || 0); } });
    }
    for (const o of out) o.geom = o.local.length ? G.translate(o.local, o.cx + o.set.dx, o.cy + o.set.dy) : [];
    return out;
  }

  /** Things to look at before cutting or printing one icon. */
  function checks(placed, dev) {
    const body = bodyGeom(dev);
    const warn = [];
    if (!placed.geom.length) return warn;
    const area = G.area(placed.geom);
    const thin = G.thinArea(placed.geom, 0.4);
    if (thin > 0.03 * area) warn.push('Has parts narrower than 0.4 mm (hard to cut or print)');
    const holes = G.pieces(placed.geom).flatMap((p) => p.holes).map((h) => Math.abs(G.ringArea(h))).filter((a) => a < 2);
    if (holes.length) warn.push(`${holes.length} small hole${holes.length > 1 ? 's' : ''} under 2 mm² to weed`);
    if (G.area(G.diff(placed.geom, body)) > 0.05) warn.push('Sticks out over the edge of the remote');
    return warn;
  }

  // --- Cut SVG ------------------------------------------------------------------------

  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  /** Cricut cut file, 1:1 in mm: one black path per icon, the alignment ticks ("guide") and gray
   * calibration marks. One <path> per icon, so each can be moved or welded on its own in the cutter software. */
  function cutSVG(label, dev, { embed = true, calibration = true } = {}) {
    const placed = placeIcons(label, dev).filter((p) => p.geom.length);
    const guide = ticksGeom(dev);
    const shapes = placed.map((p) => [p.btn.id, p.geom, '#000']);
    shapes.push(['guide', guide, '#000']);
    if (calibration) {
      const gy = guide.length ? G.bounds(guide)[3] : G.bounds(bodyGeom(dev))[3];
      shapes.push(['calibration', G.calibration(-19.2, gy + 4), CAL_COLOR]);
    }
    const [x0, y0, x1, y1] = G.bounds(shapes.flatMap((s) => s[1]));
    const ox = x0 - 1, oy = y0 - 1;
    const w = +(x1 - x0 + 2).toFixed(2), h = +(y1 - y0 + 2).toFixed(2);
    const body = shapes.map(([id, g, fill]) => `<path id="${esc(id)}" fill="${fill}" fill-rule="evenodd" d="${G.pathD(g, -ox, -oy)}"/>`).join('\n');
    const meta = embed ? `<metadata id="label-maker-layout">${esc(JSON.stringify(exportLabel(label, dev)))}</metadata>\n` : '';
    return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">\n${meta}${body}\n</svg>\n`, w, h };
  }

  // --- STL ----------------------------------------------------------------------------

  /** Flat icons as one binary STL, `thickness` mm tall, y flipped to y-up (so not mirrored).
   * mirror = true flips x as well: for printing on tape and sticking the icons top-face down. */
  function stl(label, dev, { thickness = 0.2, mirror = false } = {}) {
    const all = G.union(...placeIcons(label, dev).map((p) => p.geom));
    const [x0, y0, x1, y1] = G.bounds(all);
    const tf = ([x, y]) => [mirror ? x1 - x : x - x0, y1 - y];
    const tris = [];
    const h = thickness;
    for (const p of G.pieces(all)) {
      const clean = (r) => {
        const pts = r.map(tf).filter((q, i, a) => i === 0 || q[0] !== a[i - 1][0] || q[1] !== a[i - 1][1]);
        if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
        return pts;
      };
      const outer = clean(p.outer), holes = p.holes.map(clean).filter((r) => r.length >= 3);
      if (outer.length < 3) continue;
      if (G.ringArea(outer) < 0) outer.reverse();          // exterior counter-clockwise (y up)
      holes.forEach((r) => { if (G.ringArea(r) > 0) r.reverse(); });
      const rings = [outer, ...holes];
      const flat = [], holeIdx = [];
      rings.forEach((r, i) => { if (i) holeIdx.push(flat.length / 2); r.forEach(([x, y]) => flat.push(x, y)); });
      const pts = rings.flat();
      const idx = earcut(flat, holeIdx, 2);
      for (let i = 0; i < idx.length; i += 3) {
        let a = pts[idx[i]], b = pts[idx[i + 1]], c = pts[idx[i + 2]];
        if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0) [b, c] = [c, b];
        tris.push([[...a, h], [...b, h], [...c, h]]);   // top
        tris.push([[...a, 0], [...c, 0], [...b, 0]]);   // bottom
      }
      for (const r of rings) for (let i = 0; i < r.length; i++) {
        const [ax, ay] = r[i], [bx, by] = r[(i + 1) % r.length];
        tris.push([[ax, ay, 0], [bx, by, 0], [bx, by, h]]);
        tris.push([[ax, ay, 0], [bx, by, h], [ax, ay, h]]);
      }
    }
    const buf = new ArrayBuffer(84 + tris.length * 50);
    const dv = new DataView(buf);
    const name = `${label.name || 'label'} ${h} mm`.slice(0, 80);
    for (let i = 0; i < name.length; i++) dv.setUint8(i, name.charCodeAt(i) & 0x7f);
    dv.setUint32(80, tris.length, true);
    let o = 84;
    for (const [a, b, c] of tris) {
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const l = Math.hypot(...n) || 1;
      for (const x of [...n.map((q) => q / l), ...a, ...b, ...c]) { dv.setFloat32(o, x, true); o += 4; }
      dv.setUint16(o, 0, true); o += 2;
    }
    return { buffer: buf, triangles: tris };
  }

  // --- Mockup -------------------------------------------------------------------------

  const THEMES = {
    desk: {
      bg: 'url(#lm-desk)', body: 'url(#lm-body)', rim: 'url(#lm-rim)', ring: 'url(#lm-ring)', line: '#c9c7c1',
      seam: '#b3b0aa', print: '#b9b6b0', dimple: 'url(#lm-dimple)', wheel: 'url(#lm-wheel)', tactile: '#d8d6d1',
      light: '#8d8c88', vinyl: 'url(#lm-vinyl)', vinylEdge: '#1d1d1f', shadow: true,
    },
    paper: {
      bg: 'none', body: '#fff', rim: '#fff', ring: '#fff', line: '#8a8a8a', seam: '#b0b0b0', print: '#c8c8c8',
      dimple: '#fff', wheel: '#fff', tactile: '#bbb', light: '#999', vinyl: '#111', vinylEdge: 'none', shadow: false,
    },
  };
  const DEFS = `<defs>
<linearGradient id="lm-desk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3d3638"/><stop offset="1" stop-color="#2a2527"/></linearGradient>
<linearGradient id="lm-body" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbfbf9"/><stop offset="1" stop-color="#e9e8e3"/></linearGradient>
<linearGradient id="lm-rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d8d7d2"/><stop offset="1" stop-color="#a9a7a1"/></linearGradient>
<linearGradient id="lm-ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4f4f1"/><stop offset="1" stop-color="#dcdbd6"/></linearGradient>
<linearGradient id="lm-vinyl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a4a4d"/><stop offset="1" stop-color="#36363a"/></linearGradient>
<radialGradient id="lm-dimple" cx="0.45" cy="0.4" r="0.6"><stop offset="0" stop-color="#e4e2dc"/><stop offset="1" stop-color="#f6f5f1"/></radialGradient>
<radialGradient id="lm-wheel" cx="0.4" cy="0.35" r="0.75"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e6e5e0"/></radialGradient>
<filter id="lm-shadow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.2"/></filter>
</defs>`;

  function bodyPath(dev) { return G.pathD(bodyGeom(dev)); }

  function remoteParts(dev, t) {
    const o = [];
    const d = bodyPath(dev);
    if (t.shadow) o.push(`<path d="${d}" fill="#000" opacity="0.35" filter="url(#lm-shadow)" transform="translate(0.8,1.4)"/>`);
    o.push(`<path d="${d}" fill="${t[dev.body.style || 'body'] || t.body}" stroke="${t.line}" stroke-width="0.25"/>`);
    for (const e of dev.decor || []) {
      const st = e.style || 'face';
      if (e.type === 'circle') {
        if (st === 'tactile') o.push(`<circle cx="${e.cx}" cy="${e.cy}" r="${e.r}" fill="${t.tactile}" stroke="${t.seam}" stroke-width="0.08"/>`);
        else if (st === 'light') o.push(`<circle cx="${e.cx}" cy="${e.cy}" r="${e.r}" fill="${t.light}"/>`);
        else o.push(`<circle cx="${e.cx}" cy="${e.cy}" r="${e.r}" fill="${t[st] || t.body}" stroke="${t.line}" stroke-width="0.25"/>`);
      } else if (e.type === 'line') {
        o.push(`<line x1="${e.x1}" y1="${e.y1}" x2="${e.x2}" y2="${e.y2}" stroke="${t.seam}" stroke-width="0.3"/>`);
      } else if (e.type === 'rect') {
        o.push(`<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" rx="${e.r || 0}" fill="${t[st] || t.body}" stroke="${t.line}" stroke-width="0.25"/>`);
      } else if (e.type === 'path') {
        o.push(`<path d="${esc(e.d)}" fill="none" stroke="${t.print}" stroke-width="0.45" stroke-linecap="round"/>`);
      }
    }
    return o;
  }

  /** The remote with its icons, as an SVG string. opts: theme ('desk' | 'paper'), pad (mm),
   * hotspots (clickable circles with data-button), selected (button id), numbers (cheatsheet keys). */
  function mockSVG(label, dev, opts = {}) {
    const t = THEMES[opts.theme || 'desk'];
    const placed = placeIcons(label, dev);
    const pad = opts.pad != null ? opts.pad : 6;
    const [bx0, by0, bx1, by1] = G.bounds(G.union(bodyGeom(dev), ...placed.map((p) => p.geom)));
    const vb = [bx0 - pad, by0 - pad, bx1 - bx0 + 2 * pad, by1 - by0 + 2 * pad].map((v) => +v.toFixed(2));
    const o = [];
    if (t.bg !== 'none' && !opts.noBg) o.push(`<rect x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}" fill="${t.bg}"/>`);
    o.push(...remoteParts(dev, t));
    for (const p of placed) {
      if (p.geom.length) o.push(`<path class="lm-icon" data-button="${esc(p.btn.id)}" d="${G.pathD(p.geom)}" fill="${t.vinyl}" fill-rule="evenodd" stroke="${t.vinylEdge}" stroke-width="0.08"/>`);
    }
    if (opts.numbers) {
      for (const [i, p] of opts.numbers.entries()) {
        const [x0, y0, x1, y1] = p.geom.length ? G.bounds(p.geom) : [p.cx - 2, p.cy - 2, p.cx + 2, p.cy + 2];
        o.push(`<g class="lm-key"><circle cx="${x1 + 0.6}" cy="${y0 - 0.6}" r="1.7" fill="#fff" stroke="#111" stroke-width="0.25"/>` +
          `<text x="${x1 + 0.6}" y="${y0 - 0.6 + 0.85}" font-size="2.4" text-anchor="middle" font-family="-apple-system, Helvetica, sans-serif" fill="#111">${i + 1}</text></g>`);
      }
    }
    if (opts.hotspots) {
      for (const p of placed) {
        const r = p.btn.hit || Math.max(p.set.size / 2 + 1.5, 4);
        const sel = opts.selected === p.btn.id;
        o.push(`<circle class="lm-hot${sel ? ' sel' : ''}${p.geom.length ? '' : ' empty'}" data-button="${esc(p.btn.id)}" cx="${(p.cx + p.set.dx).toFixed(2)}" cy="${(p.cy + p.set.dy).toFixed(2)}" r="${r}"><title>${esc(p.btn.name)}</title></circle>`);
      }
    }
    const size = opts.mmScale ? `width="${(vb[2] * opts.mmScale).toFixed(1)}mm" height="${(vb[3] * opts.mmScale).toFixed(1)}mm"` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" ${size} viewBox="${vb.join(' ')}" class="lm-mock">${t.bg !== 'none' || opts.defs ? DEFS : ''}${o.join('')}</svg>`;
  }

  /** A small square picture of one icon (for the picker). MDI icons are drawn from their own path. */
  function iconSVG(id, { sw = I.SW, fill = 'currentColor', cls = '' } = {}) {
    if (id.startsWith('mdi:')) {
      const d = I.mdiPath(id.slice(4));
      return d ? `<svg class="${cls}" viewBox="1 1 22 22"><path d="${esc(d)}" fill="${fill}"/></svg>` : '';
    }
    const g = I.get(id) && I.shape(id, sw);
    if (!g) return '';
    const [x0, y0, x1, y1] = G.bounds(g);
    const s = Math.max(x1 - x0, y1 - y0), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, m = s * 0.08;
    return `<svg class="${cls}" viewBox="${(cx - s / 2 - m).toFixed(3)} ${(cy - s / 2 - m).toFixed(3)} ${(s + 2 * m).toFixed(3)} ${(s + 2 * m).toFixed(3)}"><path d="${G.pathD(g)}" fill="${fill}" fill-rule="evenodd"/></svg>`;
  }

  /** The icon as placed on this label (with its rotation, mirroring and line weight). */
  function placedIconSVG(p, fill = 'currentColor') {
    if (!p.local.length) return '';
    const [x0, y0, x1, y1] = G.bounds(p.local);
    const s = Math.max(x1 - x0, y1 - y0), m = s * 0.08;
    return `<svg viewBox="${(-s / 2 - m).toFixed(3)} ${(-s / 2 - m).toFixed(3)} ${(s + 2 * m).toFixed(3)} ${(s + 2 * m).toFixed(3)}"><path d="${G.pathD(p.local)}" fill="${fill}" fill-rule="evenodd"/></svg>`;
  }

  // --- Cheatsheet ---------------------------------------------------------------------

  /** One printable card per label: the remote with its icons, and a key of what each does. */
  function cheatsheetCard(label, dev, { scale = 0.6 } = {}) {
    const placed = placeIcons(label, dev);
    const rows = placed.filter((p) => p.geom.length || Object.values(p.set.actions).some((v) => v && v.trim()));
    const numbered = rows;
    const svg = mockSVG(label, dev, { theme: 'paper', pad: 3, numbers: numbered, mmScale: scale });
    const items = rows.map((p, i) => {
      const acts = Object.entries(p.set.actions).filter(([, v]) => v && v.trim());
      const list = acts.length
        ? acts.map(([k, v]) => `<div class="cs-act"><span class="cs-g">${esc(GESTURE_NAMES[k] || k)}</span> ${esc(v)}</div>`).join('')
        : '<div class="cs-act cs-none">—</div>';
      return `<li><span class="cs-n">${i + 1}</span><span class="cs-ico">${placedIconSVG(p)}</span><div class="cs-txt"><div class="cs-btn">${esc(p.btn.name)}</div>${list}</div></li>`;
    }).join('');
    return `<section class="cs-card"><h2>${esc(label.name || dev.name)}</h2><div class="cs-sub">${esc(dev.name)}</div>` +
      `<div class="cs-body"><div class="cs-dev">${svg}</div><ol class="cs-list">${items}</ol></div></section>`;
  }

  // --- Import / export ----------------------------------------------------------------

  /** A label as a standalone file: the layout plus a copy of its remote, so it imports anywhere. */
  function exportLabel(label, dev) {
    const { id, ...rest } = label;
    const used = new Set(Object.values(label.buttons || {}).map((b) => b.icon).filter((i) => i && i.startsWith('custom:')));
    const icons = I.customList().filter((c) => used.has(`custom:${c.id}`));
    return { format: 'label-maker-layout', version: 1, ...rest, remoteDef: dev, ...(icons.length ? { customIcons: icons } : {}) };
  }

  const R = {
    bodyGeom, ticksGeom, buttonSettings, iconAt, placeIcons, checks, cutSVG, stl, mockSVG, iconSVG,
    placedIconSVG, cheatsheetCard, exportLabel, GESTURE_NAMES, DEFS, esc,
  };
  root.LM = root.LM || {};
  root.LM.render = R;
  if (typeof module !== 'undefined') module.exports = R;
})(typeof globalThis !== 'undefined' ? globalThis : this);
