/* Icon library. Each icon is drawn in a 6 x 6 unit box (y down) and scaled to its size in mm
 * when placed. Line icons take the line weight `sw` in box units
 * (0.75 = 0.8 mm at 6.5 mm); filled icons ignore it.
 *
 * To add an icon: add an entry to ICONS below with an id, a name, a category and a build(sw)
 * function that returns a geom (see geom.js). Keep the Cricut rules: no detail narrower than
 * about 0.4 mm at the smallest size it is used at, few holes to weed, one piece where possible.
 */
(function (root) {
  'use strict';
  const G = root.LM && root.LM.geom ? root.LM.geom : require('./geom.js');
  const { union, diff, inter, buffer, stroke, circle, box, poly, arc, soft, scale, rotate, translate, hull } = G;
  const SW = 0.75;

  /** 'Off' version: a diagonal slash with a narrow gap cut around it. Fragments smaller than
   * min_area (box units^2) are dropped: fiddly to weed and they fall off anyway. */
  function slashed(g, sw, minArea = 0.4) {
    const line = [[0.35, 0.35], [5.65, 5.65]];
    const rest = diff(g, stroke(line, sw * 2.1));
    const keep = G.pieces(rest).filter((p) => G.pieceArea(p) >= minArea).map(G.pieceGeom);
    return union(...keep, stroke(line, sw));
  }

  // --- Lights and routines -------------------------------

  function sun(sw) {
    const rays = [];
    for (let a = 0; a < 360; a += 45) rays.push(stroke([arc(3, 3, 1.2, a, a, 1)[0], arc(3, 3, 2.85, a, a, 1)[0]], sw));
    return union(circle(3, 3, 1.6), ...rays);
  }

  const house = (sw) => union(stroke([[0.4, 3.1], [3, 0.6], [5.6, 3.1]], sw), stroke([[1.2, 2.4], [1.2, 5.5], [4.8, 5.5], [4.8, 2.4]], sw));

  function sunHalf(sw, cx = 3.0, cy = 4.0, r = 1.7, rays = true) {
    const parts = [poly(arc(cx, cy, r + sw / 2, 180, 360)), stroke([[0.3, cy], [5.7, cy]], sw)];
    if (rays) for (const a of [215, 270, 325]) parts.push(stroke([arc(cx, cy, r + 0.9, a, a, 1)[0], arc(cx, cy, r + 1.6, a, a, 1)[0]], sw));
    return union(...parts);
  }

  function sunset(sw) {
    const cx = 3.0, cy = 3.9, r = 1.35;
    const rays = [225, 270, 315].map((a) => stroke([arc(cx, cy, r - 0.3, a, a, 1)[0], arc(cx, cy, r + 1.05, a, a, 1)[0]], sw));
    return union(poly(arc(cx, cy, r, 180, 360)), ...rays, stroke([[0.3, cy], [5.7, cy]], sw));
  }

  function sunrise(sw) {
    const cx = 3.0, cy = 3.9;
    const arrow = soft(poly([[2.1, cy + 2.2], [3.9, cy + 2.2], [3.0, cy + 0.9]]), 0.1);
    return union(sunset(sw), arrow);
  }

  function eveningMorning(sw) {
    const moon = soft(diff(circle(4.6, 1.3, 1.1), circle(5.15, 0.85, 0.95)));
    return union(sunHalf(sw, 2.5, 4.3, 1.6, false), moon);
  }

  function goodnight() {
    const moon = soft(diff(circle(2.6, 3.4, 2.4), circle(3.7, 2.5, 2.05)), 0.15);
    const z = stroke([[3.9, 0.55], [5.6, 0.55], [3.9, 2.35], [5.6, 2.35]], 0.6);
    return union(moon, z);
  }

  function panel(sw, on) {
    if (!on) return slashed(soft(box(0.6, 2.4, 5.4, 3.6)), sw);
    const p = soft(box(0.8, 1.0, 5.2, 2.2));
    return union(p, stroke([[1.7, 3.2], [1.3, 5.0]], sw), stroke([[3.0, 3.2], [3.0, 5.4]], sw), stroke([[4.3, 3.2], [4.7, 5.0]], sw));
  }

  function deskLight(sw, on) {
    const shelf = soft(box(0.2, 0.3, 5.8, 1.1), 0.2);
    const monitor = union(soft(box(1.0, 3.2, 5.0, 4.9)), stroke([[3, 4.9], [3, 5.5]], sw), stroke([[2.1, 5.6], [3.9, 5.6]], 0.6));
    if (!on) return slashed(union(shelf, monitor), sw);
    const rays = [[[1.4, 1.9], [1.1, 2.5]], [[3.0, 1.9], [3.0, 2.5]], [[4.6, 1.9], [4.9, 2.5]]].map((l) => stroke(l, 0.6));
    return union(shelf, monitor, ...rays);
  }

  function pendants(sw, on) {
    const parts = [stroke([[0.4, 0.3], [5.6, 0.3]], 0.6)];
    for (const [x, y] of [[1.0, 2.1], [3.0, 2.9], [5.0, 2.1]]) {
      parts.push(stroke([[x, 0.3], [x, y]], 0.45));
      const dome = scale(poly(arc(0, 0, 1, 180, 360)), 0.85, 1.25);
      parts.push(soft(translate(dome, x, y + 1.25)));
    }
    const lamp = union(...parts);
    return on ? lamp : slashed(lamp, sw);
  }

  function guests() {
    const person = (cx, top, s) => union(
      circle(cx, top + 0.95 * s, 0.95 * s),
      poly(arc(cx, top + 4.4 * s, 1.75 * s, 180, 360)),
      box(cx - 1.75 * s, top + 4.4 * s, cx + 1.75 * s, top + 4.6 * s));
    const back = person(4.0, 0.5, 0.95), front = person(2.2, 1.0, 1.05);
    return soft(union(diff(back, buffer(front, 0.45)), front));
  }

  function bulbLine(sw) {
    // Line version of a bulb, for "light on"; the 'off' variant gets the slash.
    const glass = hull(union(circle(3, 2.3, 2.0), box(2.1, 4.3, 3.9, 4.6)));
    const ring = diff(glass, buffer(glass, -sw));
    return union(ring, stroke([[2.2, 5.1], [3.8, 5.1]], sw), stroke([[2.5, 5.75], [3.5, 5.75]], sw));
  }

  // --- Media -------------------------------------------

  const tri = (pts) => buffer(buffer(poly(pts), 0.2), -0.2);
  const playPause = () => union(tri([[0.2, 0.9], [3.0, 3.0], [0.2, 5.1]]), box(3.75, 1.0, 4.55, 5.0), box(5.15, 1.0, 5.95, 5.0));
  const play = () => tri([[1.2, 0.6], [5.0, 3.0], [1.2, 5.4]]);
  const previous = () => union(box(0.5, 1.0, 1.4, 5.0), tri([[5.5, 0.9], [1.3, 3.0], [5.5, 5.1]]));
  const nextTrack = () => scale(previous(), -1, 1, 3, 3);
  const previousDouble = () => union(...[0.2, 2.9].map((x0) => tri([[x0 + 2.8, 1.0], [x0, 3.0], [x0 + 2.8, 5.0]])));
  const nextDouble = () => scale(previousDouble(), -1, 1, 3, 3);

  function speakerBody() {
    return soft(poly([[0.2, 2.1], [1.4, 2.1], [3.0, 0.6], [3.0, 5.4], [1.4, 3.9], [0.2, 3.9]]), 0.15);
  }
  function subSpeaker() {
    let wave = diff(circle(3, 3, 2.9), circle(3, 3, 2.0));
    wave = inter(wave, poly([[3, 3], [6.5, -0.6], [6.5, 6.6]]));
    wave = buffer(buffer(inter(wave, box(3.9, 0, 6, 6)), 0.2), -0.2);
    return union(speakerBody(), wave);
  }
  function volume(sw, up) {
    const body = translate(speakerBody(), -0.2, 0);
    const sign = up ? [stroke([[3.9, 3], [5.7, 3]], sw), stroke([[4.8, 2.1], [4.8, 3.9]], sw)] : [stroke([[3.9, 3], [5.7, 3]], sw)];
    return union(body, ...sign);
  }
  function subCabinet() {
    const cab = diff(buffer(buffer(box(0.4, 0.4, 5.6, 5.6), 0.4), -0.4), circle(3, 3, 2.0));
    return union(cab, circle(3, 3, 0.8));
  }

  // --- Modes -------------------------------------------

  function bulb() {
    const glass = hull(union(circle(3, 2.05, 2.05), box(2.2, 4.35, 3.8, 4.7)));
    const ring = diff(glass, buffer(glass, -0.6));
    const base = buffer(hull(union(box(2.25, 5.05, 3.75, 5.25), circle(3, 5.45, 0.45))), 0.08);
    return union(ring, base);
  }
  function note() {
    let head = rotate(scale(circle(0, 0, 1), 1.15, 0.85), -22);
    head = translate(head, 2.2, 4.85);
    const flag = soft(poly([[3.35, 0.55], [4.9, 1.75], [4.75, 2.75], [3.35, 1.75]]), 0.15);
    return union(head, box(2.65, 0.55, 3.35, 4.7), flag);
  }
  function curtains() {
    const rod = buffer(box(0.15, 0.3, 5.85, 0.95), 0.1);
    const left = poly([[0.55, 0.9], [2.65, 0.9], [1.35, 3.6], [1.95, 5.95], [0.55, 5.95]]);
    return union(rod, left, scale(left, -1, 1, 3, 0));
  }
  function blind(sw, up) {
    const rail = soft(box(0.4, 0.4, 5.6, 1.2), 0.15);
    const slats = (up ? [2.0] : [2.0, 3.1, 4.2]).map((y) => stroke([[0.9, y], [5.1, y]], sw * 0.9));
    const arrowY = up ? 3.0 : 4.9;
    const arrow = up ? tri([[2.0, arrowY + 1.8], [4.0, arrowY + 1.8], [3.0, arrowY + 0.4]])
      : tri([[2.4, arrowY - 0.1], [3.6, arrowY - 0.1], [3.0, arrowY + 0.9]]);
    return union(rail, ...slats, up ? arrow : []);
  }

  // --- Generic ---------------------------------------------------------------------

  function power(sw) {
    const ring = stroke(arc(3, 3.3, 2.3, -55, 235, 64), sw);
    return union(ring, stroke([[3, 0.5], [3, 3.0]], sw));
  }
  const chevron = (sw, deg) => rotate(stroke([[2.0, 1.0], [4.0, 3.0], [2.0, 5.0]], sw * 1.2), deg, 3, 3);
  const plus = (sw) => union(stroke([[0.8, 3], [5.2, 3]], sw * 1.3), stroke([[3, 0.8], [3, 5.2]], sw * 1.3));
  const minus = (sw) => stroke([[0.8, 3], [5.2, 3]], sw * 1.3);
  const dot = () => circle(3, 3, 1.4);
  const dots2 = () => union(circle(1.8, 3, 0.9), circle(4.2, 3, 0.9));
  function tv(sw) {
    const screen = diff(soft(box(0.3, 0.8, 5.7, 4.6), 0.3), soft(box(0.3 + sw, 0.8 + sw, 5.7 - sw, 4.6 - sw), 0.15));
    return union(screen, stroke([[3, 4.6], [3, 5.3]], sw), stroke([[1.8, 5.5], [4.2, 5.5]], sw));
  }
  function fan(sw) {
    const blade = soft(union(poly([[3, 3], [2.0, 0.6], [3.4, 0.3], [3.9, 1.6]]), circle(3.0, 0.9, 0.7)), 0.25);
    const blades = [0, 120, 240].map((a) => rotate(blade, a, 3, 3));
    return union(...blades, circle(3, 3, 0.9));
  }
  function lock() {
    // Solid body (no keyhole) and a wide shackle, so the one hole is large enough to weed.
    const body = soft(box(0.9, 2.9, 5.1, 5.8), 0.25);
    const shackle = stroke(arc(3, 2.9, 1.55, 180, 360, 32), 0.75);
    return union(body, shackle);
  }
  function heat(sw) {
    const wave = (x) => stroke(Array.from({ length: 25 }, (_, k) => [x + 0.45 * Math.sin((k / 24) * 2 * Math.PI), 0.7 + (k / 24) * 4.6]), sw);
    return union(wave(1.5), wave(3.0), wave(4.5));
  }

  /* Grip dots for the BILRESA wheel: drawn in mm around (0, 0), not in the 6-unit box.
   * native = true means: size is the overall diameter in mm, and the shape is placed by its own
   * origin (the wheel centre), not by the centre of its bounding box. */
  const gripDots = (n, r = 17.3, dia = 2.6) => () =>
    union(...Array.from({ length: n }, (_, i) => rotate(circle(0, r, dia / 2, 96), (360 * i) / n)));

  const ICONS = [
    { id: 'sun', name: 'Sun (brighter / dimmer)', cat: 'Light', build: sun },
    { id: 'bulb', name: 'Bulb', cat: 'Light', build: bulb },
    { id: 'bulb_line', name: 'Bulb (line)', cat: 'Light', build: bulbLine },
    { id: 'bulb_off', name: 'Bulb off', cat: 'Light', build: (sw) => slashed(bulbLine(sw), sw) },
    { id: 'panel_on', name: 'Ceiling panel on', cat: 'Light', build: (sw) => panel(sw, true) },
    { id: 'panel_off', name: 'Ceiling panel off', cat: 'Light', build: (sw) => panel(sw, false) },
    { id: 'desk_on', name: 'Desk strip on', cat: 'Light', build: (sw) => deskLight(sw, true) },
    { id: 'desk_off', name: 'Desk strip off', cat: 'Light', build: (sw) => deskLight(sw, false) },
    { id: 'pendants_on', name: 'Pendants on', cat: 'Light', build: (sw) => pendants(sw, true) },
    { id: 'pendants_off', name: 'Pendants off', cat: 'Light', build: (sw) => pendants(sw, false) },
    { id: 'house', name: 'House', cat: 'Routine', build: house },
    { id: 'house_off', name: 'Whole house off', cat: 'Routine', build: (sw) => slashed(house(sw), sw) },
    { id: 'evening', name: 'Evening (sunset)', cat: 'Routine', build: sunset },
    { id: 'morning', name: 'Good morning (sunrise)', cat: 'Routine', build: sunrise },
    { id: 'evening_morning', name: 'Evening / morning', cat: 'Routine', build: eveningMorning },
    { id: 'goodnight', name: 'Goodnight', cat: 'Routine', build: goodnight },
    { id: 'guests', name: 'Guests', cat: 'Routine', build: guests },
    { id: 'lock', name: 'Lock', cat: 'Routine', build: lock },
    { id: 'play_pause', name: 'Play / pause', cat: 'Media', build: playPause },
    { id: 'play', name: 'Play', cat: 'Media', build: play },
    { id: 'previous', name: 'Previous', cat: 'Media', build: previous },
    { id: 'next', name: 'Next', cat: 'Media', build: nextTrack },
    { id: 'previous_double', name: 'Previous (double)', cat: 'Media', build: previousDouble },
    { id: 'next_double', name: 'Next (double)', cat: 'Media', build: nextDouble },
    { id: 'note', name: 'Music note', cat: 'Media', build: note },
    { id: 'speaker', name: 'Speaker', cat: 'Media', build: subSpeaker },
    { id: 'volume_up', name: 'Volume up', cat: 'Media', build: (sw) => volume(sw, true) },
    { id: 'volume_down', name: 'Volume down', cat: 'Media', build: (sw) => volume(sw, false) },
    { id: 'subwoofer', name: 'Subwoofer', cat: 'Media', build: subCabinet },
    { id: 'tv', name: 'TV', cat: 'Media', build: tv },
    { id: 'curtains', name: 'Curtains', cat: 'Home', build: curtains },
    { id: 'blind_up', name: 'Blind up', cat: 'Home', build: (sw) => blind(sw, true) },
    { id: 'blind_down', name: 'Blind down', cat: 'Home', build: (sw) => blind(sw, false) },
    { id: 'fan', name: 'Fan', cat: 'Home', build: fan },
    { id: 'heat', name: 'Heating', cat: 'Home', build: heat },
    { id: 'power', name: 'Power', cat: 'Generic', build: power },
    { id: 'chevron_left', name: 'Arrow left', cat: 'Generic', build: (sw) => chevron(sw, 180) },
    { id: 'chevron_right', name: 'Arrow right', cat: 'Generic', build: (sw) => chevron(sw, 0) },
    { id: 'chevron_up', name: 'Arrow up', cat: 'Generic', build: (sw) => chevron(sw, -90) },
    { id: 'chevron_down', name: 'Arrow down', cat: 'Generic', build: (sw) => chevron(sw, 90) },
    { id: 'plus', name: 'Plus', cat: 'Generic', build: plus },
    { id: 'minus', name: 'Minus', cat: 'Generic', build: minus },
    { id: 'dot', name: 'Dot', cat: 'Generic', build: dot },
    { id: 'dots2', name: 'Two dots (double press)', cat: 'Generic', build: dots2 },
    { id: 'grip_dots5', name: 'Grip: 5 dots', cat: 'Grip', native: true, build: gripDots(5) },
    { id: 'grip_dots7', name: 'Grip: 7 dots', cat: 'Grip', native: true, build: gripDots(7) },
  ];

  const byId = Object.fromEntries(ICONS.map((i) => [i.id, i]));

  /* Other sources, by id prefix:
   * - "mdi:<name>": Material Design Icons, the set Home Assistant uses (same names as in HA).
   *   vendor/mdi-icons.js is large, so it is loaded on first use (loadMdi). Drawn on a 24 grid with
   *   about 2 units of padding; the 20-unit content area maps to the 6-unit box, so sizes compare
   *   with the built-in icons.
   * - "custom:<id>": icons uploaded or pasted by the user, kept in the project ({id, name, d}, d is
   *   already-flattened filled path data). The shape's bounding box is scaled to the 6-unit box. */
  let mdi = null;            // Map name -> [pathData, searchWords]
  let mdiLoading = null;
  const custom = new Map();

  function useMdi(data) {
    mdi = new Map(data.icons.map(([n, d, w]) => [n, [d, w]]));
    I.mdiVersion = data.version;
  }
  /** Load the MDI set (once). Resolves when it is ready. */
  function loadMdi(base = '') {
    if (mdi) return Promise.resolve();
    if (root.LM_MDI) { useMdi(root.LM_MDI); return Promise.resolve(); }
    if (typeof document === 'undefined') { useMdi(require('../vendor/mdi-icons.js') && root.LM_MDI); return Promise.resolve(); }
    mdiLoading = mdiLoading || new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = `${base}vendor/mdi-icons.js`;
      s.onload = () => { useMdi(root.LM_MDI); res(); };
      s.onerror = () => { mdiLoading = null; rej(new Error('Could not load vendor/mdi-icons.js')); };
      document.head.appendChild(s);
    });
    return mdiLoading;
  }
  const mdiReady = () => !!mdi;
  /** MDI names matching a search (name, aliases and tags), best matches first. */
  function searchMdi(q, limit = 150) {
    if (!mdi) return [];
    q = q.trim().toLowerCase().replace(/^mdi:/, '');
    if (!q) return MDI_PICKS.filter((n) => mdi.has(n)).slice(0, limit);
    const words = q.split(/\s+/);
    const hits = [];
    for (const [n, [, w]] of mdi) {
      const hay = `${n} ${w}`;
      if (!words.every((x) => hay.includes(x))) continue;
      const score = n === q ? 0 : n.startsWith(q) ? 1 : n.includes(q) ? 2 : 3;
      hits.push([score, n.length, n]);
    }
    return hits.sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : 1)).slice(0, limit).map((h) => h[2]);
  }
  const mdiPath = (name) => (mdi && mdi.has(name) ? mdi.get(name)[0] : null);

  function setCustom(list) {
    custom.clear();
    for (const c of list || []) custom.set(c.id, c);
    for (const k of [...cache.keys()]) if (k.startsWith('custom:')) cache.delete(k);
  }
  const customList = () => [...custom.values()];

  /** Info about any icon id: {id, name, cat, native, source}, or null if unknown (or not loaded). */
  function get(id) {
    if (!id) return null;
    if (byId[id]) return { ...byId[id], source: 'builtin' };
    if (id.startsWith('mdi:')) {
      const n = id.slice(4);
      return { id, name: `mdi:${n}`, cat: 'MDI', source: 'mdi', loaded: !!mdi, known: mdi ? mdi.has(n) : undefined };
    }
    if (id.startsWith('custom:')) {
      const c = custom.get(id.slice(7));
      return c ? { id, name: c.name, cat: 'Custom', source: 'custom' } : null;
    }
    return null;
  }

  const cache = new Map();
  /** The icon's shape in its own units (6-unit box, or mm for native icons), cached per line weight.
   * Returns null for an unknown icon, or an MDI icon while the set is not loaded. */
  function shape(id, sw = SW) {
    const key = `${id}@${sw}`;
    if (cache.has(key)) return cache.get(key);
    let g = null;
    if (byId[id]) g = byId[id].build(sw);
    else if (id.startsWith('mdi:')) {
      const d = mdiPath(id.slice(4));
      if (!d) return null;
      g = G.scale(G.translate(G.fromPathD(d, 0.02), -2, -2), 0.3);
    } else if (id.startsWith('custom:')) {
      const c = custom.get(id.slice(7));
      if (!c) return null;
      const raw = G.fromPathD(c.d, 0.01);
      const [x0, y0, x1, y1] = G.bounds(raw);
      const s = 6 / Math.max(x1 - x0, y1 - y0, 1e-9);
      g = G.scale(G.translate(raw, -(x0 + x1) / 2, -(y0 + y1) / 2), s);
      g = G.translate(g, 3, 3);
    }
    if (g) cache.set(key, g);
    return g;
  }

  // Shown in the MDI tab before searching: the icons most remotes need.
  const MDI_PICKS = ('lightbulb lightbulb-outline lightbulb-off lightbulb-off-outline lightbulb-group lightbulb-on ceiling-light ' +
    'ceiling-light-outline floor-lamp lamp desk-lamp led-strip-variant wall-sconce chandelier string-lights brightness-5 brightness-7 ' +
    'brightness-4 weather-sunny weather-sunset weather-sunset-down weather-sunset-up weather-night power power-off power-plug ' +
    'power-socket-eu home home-outline home-export-outline home-import-outline sofa bed bed-king-outline bathtub stove fridge ' +
    'television speaker music music-note play pause play-pause stop skip-next skip-previous fast-forward rewind volume-high volume-plus ' +
    'volume-minus volume-off fan fan-off air-conditioner air-filter radiator thermometer snowflake fire water-boiler blinds blinds-open ' +
    'roller-shade roller-shade-closed curtains curtains-closed window-shutter window-shutter-open garage garage-open door door-open ' +
    'lock lock-open-variant shield-home alarm-light bell doorbell robot-vacuum washing-machine tumble-dryer dishwasher coffee-maker ' +
    'kettle account account-group movie-open gamepad-variant book-open-variant sleep alarm timer-outline star heart plus minus ' +
    'chevron-up chevron-down chevron-left chevron-right arrow-up-bold arrow-down-bold circle-small numeric-1 numeric-2 numeric-3 numeric-4').split(' ');
  /** Native size in mm for native icons: the diameter of the circle around the origin that holds them. */
  function nativeSize(id) {
    return 2 * Math.max(...shape(id).flat().map(([x, y]) => Math.hypot(x, y)));
  }

  const I = {
    ICONS, byId, shape, nativeSize, slashed, SW, get, loadMdi, mdiReady, searchMdi, mdiPath, setCustom, customList,
  };
  root.LM = root.LM || {};
  root.LM.icons = I;
  if (typeof module !== 'undefined') module.exports = I;
})(typeof globalThis !== 'undefined' ? globalThis : this);
