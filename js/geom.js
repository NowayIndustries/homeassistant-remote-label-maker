/* Flat geometry for the label maker, on top of Clipper (vendor/clipper.js).
 *
 * A shape ("geom") is an array of rings, each ring an array of [x, y] points in mm, y down
 * (like SVG). Every operation returns a normalised shape (outer rings one way round, holes the
 * other), so it can be drawn with fill-rule evenodd or nonzero and gives the same result.
 * It does what shapely does in Python, for the few operations labels need.
 */
(function (root) {
  'use strict';
  const CL = root.ClipperLib || (typeof require !== 'undefined' && require('../vendor/clipper.js'));
  const S = 1e4;                 // mm -> Clipper integer units (0.1 micrometre)
  const ARC_TOL = 0.0015 * S;    // max deviation of rounded joins from a true arc

  const toC = (g) => g.map((r) => r.map(([x, y]) => ({ X: Math.round(x * S), Y: Math.round(y * S) })));
  const fromC = (ps) => ps.filter((r) => r.length >= 3).map((r) => r.map((p) => [p.X / S, p.Y / S]));

  function run(type, subj, clip) {
    const c = new CL.Clipper();
    if (subj.length) c.AddPaths(toC(subj), CL.PolyType.ptSubject, true);
    if (clip && clip.length) c.AddPaths(toC(clip), CL.PolyType.ptClip, true);
    const out = new CL.Paths();
    c.Execute(type, out, CL.PolyFillType.pftNonZero, CL.PolyFillType.pftNonZero);
    return fromC(out);
  }

  const union = (...gs) => run(CL.ClipType.ctUnion, gs.flat(), []);
  const diff = (a, b) => run(CL.ClipType.ctDifference, a, b);
  const inter = (a, b) => run(CL.ClipType.ctIntersection, a, b);

  const JOIN = { round: CL.JoinType.jtRound, miter: CL.JoinType.jtMiter, square: CL.JoinType.jtSquare };

  /** Grow (d > 0) or shrink (d < 0) a closed shape by d mm. */
  function buffer(g, d, join = 'round') {
    if (!g.length) return [];
    const co = new CL.ClipperOffset(2, ARC_TOL);
    co.AddPaths(toC(union(g)), JOIN[join], CL.EndType.etClosedPolygon);
    const out = new CL.Paths();
    co.Execute(out, d * S);
    return union(fromC(out));
  }

  /** A polyline drawn with a pen of width w: round caps and joins, or flat caps and mitred joins. */
  function stroke(pts, w, cap = 'round') {
    const co = new CL.ClipperOffset(2, ARC_TOL);
    const end = cap === 'round' ? CL.EndType.etOpenRound : CL.EndType.etOpenButt;
    co.AddPath(toC([pts])[0], cap === 'round' ? CL.JoinType.jtRound : CL.JoinType.jtMiter, end);
    const out = new CL.Paths();
    co.Execute(out, (w / 2) * S);
    return union(fromC(out));
  }

  const circle = (x, y, r, n = 256) =>
    [Array.from({ length: n }, (_, k) => [x + r * Math.cos((2 * Math.PI * k) / n), y + r * Math.sin((2 * Math.PI * k) / n)])];
  const box = (x0, y0, x1, y1) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]];
  const poly = (pts) => union([pts]);

  /** Points along an arc, angles in degrees (0 = +x, 90 = down because y points down). */
  function arc(cx, cy, r, a0, a1, n = 48) {
    const out = [];
    for (let k = 0; k <= n; k++) {
      const a = ((a0 + ((a1 - a0) * k) / n) * Math.PI) / 180;
      out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return out;
  }

  /** Round off sharp outer corners (vinyl lifts at points). */
  const soft = (g, r = 0.12) => buffer(buffer(g, r), -r);

  const map = (g, f) => g.map((r) => r.map(f));
  const translate = (g, dx, dy) => map(g, ([x, y]) => [x + dx, y + dy]);
  const scale = (g, sx, sy = sx, ox = 0, oy = 0) => union(map(g, ([x, y]) => [ox + (x - ox) * sx, oy + (y - oy) * sy]));
  function rotate(g, deg, ox = 0, oy = 0) {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    return map(g, ([x, y]) => [ox + (x - ox) * c - (y - oy) * s, oy + (x - ox) * s + (y - oy) * c]);
  }

  function bounds(g) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of g) for (const [x, y] of r) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    return x0 === Infinity ? [0, 0, 0, 0] : [x0, y0, x1, y1];
  }

  const ringArea = (r) => {
    let a = 0;
    for (let i = 0, n = r.length; i < n; i++) {
      const [x0, y0] = r[i], [x1, y1] = r[(i + 1) % n];
      a += x0 * y1 - x1 * y0;
    }
    return a / 2;
  };
  /** Net filled area in mm2. */
  const area = (g) => Math.abs(union(g).reduce((s, r) => s + ringArea(r), 0));

  /** The shape split into separate pieces: [{outer, holes}], islands inside holes are their own piece. */
  function pieces(g) {
    const c = new CL.Clipper();
    if (!g.length) return [];
    c.AddPaths(toC(g), CL.PolyType.ptSubject, true);
    const tree = new CL.PolyTree();
    c.Execute(CL.ClipType.ctUnion, tree, CL.PolyFillType.pftNonZero, CL.PolyFillType.pftNonZero);
    const out = [];
    const walk = (node) => {
      for (const ch of node.Childs()) {
        if (ch.IsHole()) { walk(ch); continue; }
        const holes = ch.Childs().map((h) => fromC([h.Contour()])[0]).filter(Boolean);
        const outer = fromC([ch.Contour()])[0];
        if (outer) out.push({ outer, holes });
        for (const h of ch.Childs()) walk(h);
      }
    };
    walk(tree);
    return out;
  }
  const pieceGeom = (p) => [p.outer, ...p.holes];
  const pieceArea = (p) => Math.abs(ringArea(p.outer)) - p.holes.reduce((s, h) => s + Math.abs(ringArea(h)), 0);

  const fillHoles = (g) => union(pieces(g).map((p) => p.outer));

  function hull(g) {
    const pts = g.flat().slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower = [], upper = [];
    for (const p of pts) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
      lower.push(p);
    }
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
      upper.push(p);
    }
    return union([lower.slice(0, -1).concat(upper.slice(0, -1))]);
  }

  /** SVG path data, 3 decimals. */
  const pathD = (g, dx = 0, dy = 0) =>
    g.map((r) => 'M' + r.map(([x, y]) => `${(x + dx).toFixed(3)},${(y + dy).toFixed(3)}`).join(' L') + ' Z').join(' ');

  /** Parts narrower than w mm (a morphological opening removes them). Returns the lost area in mm2. */
  function thinArea(g, w = 0.4) {
    const a = area(g);
    if (!a) return 0;
    const opened = buffer(buffer(g, -w / 2, 'miter'), w / 2, 'miter');
    return a - area(opened);
  }

  /** SVG path data (all commands, curves and arcs) as flat subpaths [{pts, closed}]. Curves are split
   * into straight pieces no more than about `tol` (path units) from the curve. */
  function parsePath(d, tol = 0.01) {
    const toks = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || [];
    const subs = [];
    let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, cpx = 0, cpy = 0, ring = null, prev = '';
    const num = () => parseFloat(toks[i++]);
    const flag = () => {   // arc flags may be written without separators ("a1,1 0 01 1,1")
      const t = toks[i];
      if (t.length > 1 && (t[0] === '0' || t[0] === '1') && !t.includes('.')) { toks[i] = t.slice(1); return +t[0]; }
      i++; return +t;
    };
    const steps = (len) => Math.max(2, Math.min(64, Math.ceil(Math.sqrt(len / tol) / 2)));
    const lineTo = (nx, ny) => { ring.push([nx, ny]); x = nx; y = ny; };
    const start = (nx, ny) => { if (ring && ring.length > 1) subs.push({ pts: ring, closed: false }); ring = [[nx, ny]]; x = sx = nx; y = sy = ny; };
    const cubic = (x1, y1, x2, y2, ex, ey) => {
      const n = steps(Math.hypot(x1 - x, y1 - y) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(ex - x2, ey - y2));
      const x0 = x, y0 = y;
      for (let k = 1; k <= n; k++) {
        const t = k / n, u = 1 - t;
        ring.push([u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * ex, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * ey]);
      }
      x = ex; y = ey; cpx = x2; cpy = y2;
    };
    const quad = (x1, y1, ex, ey) => {
      const n = steps(Math.hypot(x1 - x, y1 - y) + Math.hypot(ex - x1, ey - y1));
      const x0 = x, y0 = y;
      for (let k = 1; k <= n; k++) {
        const t = k / n, u = 1 - t;
        ring.push([u * u * x0 + 2 * u * t * x1 + t * t * ex, u * u * y0 + 2 * u * t * y1 + t * t * ey]);
      }
      x = ex; y = ey; cpx = x1; cpy = y1;
    };
    const arcTo = (rx, ry, rot, large, sweep, ex, ey) => {
      // endpoint to centre parameterisation (SVG spec, appendix B.2.4)
      if (!rx || !ry || (x === ex && y === ey)) return lineTo(ex, ey);
      rx = Math.abs(rx); ry = Math.abs(ry);
      const phi = (rot * Math.PI) / 180, cs = Math.cos(phi), sn = Math.sin(phi);
      const dx = (x - ex) / 2, dy = (y - ey) / 2;
      const x1 = cs * dx + sn * dy, y1 = -sn * dx + cs * dy;
      const lam = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
      if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
      const num2 = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
      let co = Math.sqrt(Math.max(0, num2 / (rx * rx * y1 * y1 + ry * ry * x1 * x1)));
      if (large === sweep) co = -co;
      const cxp = (co * rx * y1) / ry, cyp = (-co * ry * x1) / rx;
      const cx = cs * cxp - sn * cyp + (x + ex) / 2, cy = sn * cxp + cs * cyp + (y + ey) / 2;
      const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
      const t1 = ang(1, 0, (x1 - cxp) / rx, (y1 - cyp) / ry);
      let dt = ang((x1 - cxp) / rx, (y1 - cyp) / ry, (-x1 - cxp) / rx, (-y1 - cyp) / ry);
      if (!sweep && dt > 0) dt -= 2 * Math.PI; else if (sweep && dt < 0) dt += 2 * Math.PI;
      const n = Math.max(2, Math.ceil(Math.abs(dt) / (2 * Math.acos(Math.max(-1, 1 - tol / Math.max(rx, ry))))));
      for (let k = 1; k <= n; k++) {
        const t = t1 + (dt * k) / n, px = rx * Math.cos(t), py = ry * Math.sin(t);
        ring.push([cs * px - sn * py + cx, sn * px + cs * py + cy]);
      }
      x = ex; y = ey;
    };
    while (i < toks.length) {
      if (/[a-zA-Z]/.test(toks[i])) cmd = toks[i++];
      else if (!cmd) { i++; continue; }
      const rel = cmd === cmd.toLowerCase() && cmd !== 'z' ? 1 : 0, ox = rel ? x : 0, oy = rel ? y : 0;
      const C = cmd.toUpperCase();
      if (C !== 'Z' && !ring) ring = [[x, y]];
      switch (C) {
        case 'M': start(ox + num(), oy + num()); cmd = rel ? 'l' : 'L'; break;
        case 'L': lineTo(ox + num(), oy + num()); break;
        case 'H': lineTo(ox + num(), y); break;
        case 'V': lineTo(x, oy + num()); break;
        case 'C': { const a = [ox + num(), oy + num(), ox + num(), oy + num(), ox + num(), oy + num()]; cubic(...a); break; }
        case 'S': {
          const [rx1, ry1] = 'CS'.includes(prev) ? [2 * x - cpx, 2 * y - cpy] : [x, y];
          const a = [ox + num(), oy + num(), ox + num(), oy + num()];
          cubic(rx1, ry1, ...a); break;
        }
        case 'Q': { const a = [ox + num(), oy + num(), ox + num(), oy + num()]; quad(...a); break; }
        case 'T': {
          const [qx, qy] = 'QT'.includes(prev) ? [2 * x - cpx, 2 * y - cpy] : [x, y];
          quad(qx, qy, ox + num(), oy + num()); break;
        }
        case 'A': { const rx = num(), ry = num(), rot = num(), la = flag(), sw = flag(); arcTo(rx, ry, rot, la, sw, ox + num(), oy + num()); break; }
        case 'Z': if (ring && ring.length > 1) subs.push({ pts: ring, closed: true }); ring = null; x = sx; y = sy; break;
        default: i++;
      }
      prev = C;
    }
    if (ring && ring.length > 1) subs.push({ pts: ring, closed: false });
    return subs;
  }

  /** Filled rings from any shape, with the nonzero (SVG default) or even-odd fill rule. */
  function fill(rings, evenOdd = false) {
    rings = rings.filter((r) => r.length >= 3);
    if (!evenOdd) return union(rings);
    const c = new CL.Clipper();
    if (!rings.length) return [];
    c.AddPaths(toC(rings), CL.PolyType.ptSubject, true);
    const out = new CL.Paths();
    c.Execute(CL.ClipType.ctUnion, out, CL.PolyFillType.pftEvenOdd, CL.PolyFillType.pftEvenOdd);
    return fromC(out);
  }
  const fromPathD = (d, tol, evenOdd) => fill(parsePath(d, tol).map((s) => s.pts), evenOdd);

  /** Outline of a stroked subpath (an SVG stroke), with round or flat ends and joins. */
  function strokePath(pts, w, { closed = false, cap = 'round', join = 'round' } = {}) {
    if (pts.length < 2 || !(w > 0)) return [];
    const co = new CL.ClipperOffset(2, ARC_TOL);
    const end = closed ? CL.EndType.etClosedLine : cap === 'round' ? CL.EndType.etOpenRound : cap === 'square' ? CL.EndType.etOpenSquare : CL.EndType.etOpenButt;
    co.AddPath(toC([pts])[0], JOIN[join] != null ? JOIN[join] : CL.JoinType.jtRound, end);
    const out = new CL.Paths();
    co.Execute(out, (w / 2) * S);
    return union(fromC(out));
  }

  /** Clean a shape (in mm) so it can be cut or printed: close gaps narrower than minWidth, fill
   * holes smaller than minHole mm2, thicken parts narrower than minWidth, drop specks smaller than
   * minPiece mm2. Returns the new shape. */
  function cuttable(g, { minWidth = 0.4, minHole = 2, minPiece = 0.5 } = {}) {
    if (!g.length) return g;
    const r = minWidth / 2;
    let out = buffer(buffer(g, r), -r);                                 // close narrow gaps
    out = union(...pieces(out).map((p) => [p.outer, ...p.holes.filter((h) => Math.abs(ringArea(h)) >= minHole)]));
    const opened = buffer(buffer(out, -r, 'miter'), r, 'miter');
    const thin = pieces(diff(out, opened)).filter((p) => pieceArea(p) > 0.01).map(pieceGeom);
    if (thin.length) out = union(out, buffer(union(...thin), r));       // thicken thin parts
    out = union(...pieces(out).map((p) => [p.outer, ...p.holes.filter((h) => Math.abs(ringArea(h)) >= minHole)]));
    return union(...pieces(out).filter((p) => pieceArea(p) >= minPiece).map(pieceGeom));
  }

  // Simple stroke font on a 4 x 6 grid (y down), the characters the calibration marks need.
  const GLYPHS = {
    '0': [[[0, 0], [4, 0], [4, 6], [0, 6], [0, 0]]], '1': [[[1, 1], [2, 0], [2, 6]], [[1, 6], [3, 6]]],
    '2': [[[0, 0], [4, 0], [4, 3], [0, 3], [0, 6], [4, 6]]], '4': [[[0, 0], [0, 3], [4, 3]], [[3, 0], [3, 6]]],
    '5': [[[4, 0], [0, 0], [0, 3], [4, 3], [4, 6], [0, 6]]], '.': [[[1.6, 6], [2.4, 6]]],
    '=': [[[0, 2], [4, 2]], [[0, 4], [4, 4]]], 'm': [[[0, 6], [0, 3], [4, 3], [4, 6]], [[2, 3], [2, 6]]],
    'n': [[[0, 6], [0, 3], [4, 3], [4, 6]]], 'i': [[[2, 3], [2, 6]], [[2, 1.2], [2, 1.6]]], ' ': [],
  };
  function text(s, x, y, height = 2.4, w = 0.3) {
    const u = height / 6, parts = [];
    [...s].forEach((ch, i) => {
      for (const pl of GLYPHS[ch] || []) parts.push(stroke(pl.map(([px, py]) => [x + i * 6 * u + px * u, y + py * u]), w, 'flat'));
    });
    return union(...parts);
  }

  /** 10 x 10 mm square and a 25.4 mm (1 inch) bar with their lengths; 38.4 mm wide, about 14 mm tall. */
  const calibration = (x, y) => union(
    box(x, y, x + 10, y + 10), text('10 mm', x, y + 11.2),
    box(x + 13, y + 4, x + 38.4, y + 6), text('25.4 mm = 1 in', x + 13, y + 7.4));

  const G = {
    union, diff, inter, buffer, stroke, circle, box, poly, arc, soft, translate, scale, rotate, bounds,
    area, pieces, pieceGeom, pieceArea, fillHoles, hull, pathD, thinArea, ringArea, text, calibration,
    parsePath, fill, fromPathD, strokePath, cuttable,
  };
  root.LM = root.LM || {};
  root.LM.geom = G;
  if (typeof module !== 'undefined') module.exports = G;
})(typeof globalThis !== 'undefined' ? globalThis : this);
