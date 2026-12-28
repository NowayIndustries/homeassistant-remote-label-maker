/* Remote definitions: cleaning and checking. Used by the app (imports, the remote editor), by
 * tools/build.js and by CI, so a remote file is judged the same way everywhere.
 *
 * normalise(d) returns a new object with only the known fields, every number a real finite number
 * and every string a string of bounded length. That matters because remote files come from other
 * people (imports, pull requests) and their values end up inside the drawing: nothing but these
 * cleaned values may reach the SVG.
 *
 * validate(d) returns { remote, errors, warnings }: errors make a remote unusable, warnings are
 * worth a look (an icon off the body, a button over the edge).
 */
(function (root) {
  'use strict';
  const G = root.LM && root.LM.geom ? root.LM.geom : require('./geom.js');

  const SHAPES = ['circle', 'roundrect', 'stadium', 'polygon'];
  const BODY_STYLES = ['body', 'rim', 'ring'];
  const DECOR_TYPES = ['circle', 'line', 'rect', 'path'];
  const DECOR_STYLES = ['face', 'dimple', 'wheel', 'tactile', 'light', 'seam', 'print', 'body', 'rim', 'ring'];
  const GESTURES = ['press', 'hold', 'double', 'long', 'turn', 'wheel'];
  const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
  const BUTTON_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
  const PATH_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]*$/;
  // names that would reach Object.prototype when used as a key
  const RESERVED = ['__proto__', 'constructor', 'prototype'];

  class RemoteError extends Error {}
  const fail = (msg) => { throw new RemoteError(msg); };

  function num(v, where, { min = -1000, max = 1000, optional = false } = {}) {
    if (v === undefined || v === null || v === '') {
      if (optional) return undefined;
      fail(`${where} is missing`);
    }
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
    if (!Number.isFinite(n)) fail(`${where} must be a number`);
    if (n < min || n > max) fail(`${where} must be between ${min} and ${max}`);
    return n;
  }
  function str(v, where, { max = 200, optional = true } = {}) {
    if (v === undefined || v === null) { if (optional) return undefined; fail(`${where} is missing`); }
    if (typeof v !== 'string' && typeof v !== 'number') fail(`${where} must be text`);
    return String(v).slice(0, max);
  }
  const oneOf = (v, list, where, def) => {
    if (v === undefined || v === null) return def;
    if (!list.includes(v)) fail(`${where} must be one of: ${list.join(', ')}`);
    return v;
  };
  const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  const gestures = (v, where) => {
    if (v === undefined) return undefined;
    if (!Array.isArray(v)) fail(`${where} must be a list`);
    return v.map((g, i) => oneOf(g, GESTURES, `${where}[${i}]`));
  };

  function normalise(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) fail('a remote must be a JSON object');
    const id = str(d.id, '"id"', { max: 64, optional: false });
    if (!ID_RE.test(id) || RESERVED.includes(id)) fail('"id" may only use lower-case letters, digits and dashes (e.g. "ikea-styrbar")');
    const b = d.body;
    if (!b || typeof b !== 'object') fail('"body" is missing');
    const shape = oneOf(b.shape, SHAPES, 'body.shape');
    if (!shape) fail('body.shape is missing');
    const body = clean({ shape, style: oneOf(b.style, BODY_STYLES, 'body.style') });
    if (shape === 'circle') body.d = num(b.d, 'body.d', { min: 5, max: 400 });
    if (shape === 'roundrect' || shape === 'stadium') {
      body.w = num(b.w, 'body.w', { min: 5, max: 400 });
      body.h = num(b.h, 'body.h', { min: 5, max: 400 });
    }
    if (shape === 'roundrect') body.r = num(b.r, 'body.r', { min: 0, max: 200, optional: true }) || 0;
    if (shape === 'polygon') {
      if (!Array.isArray(b.points) || b.points.length < 3 || b.points.length > 2000) fail('body.points must list 3 or more [x, y] points');
      body.points = b.points.map((p, i) => [num(p && p[0], `body.points[${i}][0]`), num(p && p[1], `body.points[${i}][1]`)]);
    }
    const decor = (Array.isArray(d.decor) ? d.decor : []).slice(0, 500).map((e, i) => {
      const w = `decor[${i}]`;
      const type = oneOf(e && e.type, DECOR_TYPES, `${w}.type`);
      if (!type) fail(`${w}.type is missing`);
      const style = oneOf(e.style, DECOR_STYLES, `${w}.style`);
      if (type === 'circle') return clean({ type, cx: num(e.cx, `${w}.cx`), cy: num(e.cy, `${w}.cy`), r: num(e.r, `${w}.r`, { min: 0, max: 400 }), style });
      if (type === 'line') return clean({ type, x1: num(e.x1, `${w}.x1`), y1: num(e.y1, `${w}.y1`), x2: num(e.x2, `${w}.x2`), y2: num(e.y2, `${w}.y2`), style });
      if (type === 'rect') return clean({ type, x: num(e.x, `${w}.x`), y: num(e.y, `${w}.y`), w: num(e.w, `${w}.w`, { min: 0 }), h: num(e.h, `${w}.h`, { min: 0 }), r: num(e.r, `${w}.r`, { min: 0, optional: true }), style });
      const pd = str(e.d, `${w}.d`, { max: 20000, optional: false });
      if (!PATH_RE.test(pd)) fail(`${w}.d may only contain SVG path commands and numbers`);
      return clean({ type, d: pd, style });
    });
    const ticks = (Array.isArray(d.ticks) ? d.ticks : []).slice(0, 32).map((t, i) => clean({
      x: num(t && t.x, `ticks[${i}].x`, { optional: true }),
      y: num(t && t.y, `ticks[${i}].y`, { optional: true }),
      angle: num(t && t.angle, `ticks[${i}].angle`, { min: -360, max: 360, optional: true }) || 0,
    }));
    if (!Array.isArray(d.buttons) || !d.buttons.length) fail('"buttons" must list at least one button');
    if (d.buttons.length > 64) fail('"buttons" may list at most 64 buttons');
    const buttons = d.buttons.map((x, i) => {
      const w = `buttons[${i}]`;
      if (!x || typeof x !== 'object') fail(`${w} must be an object`);
      const bid = str(x.id, `${w}.id`, { max: 40, optional: false });
      if (!BUTTON_ID_RE.test(bid) || RESERVED.includes(bid)) fail(`${w}.id may only use letters, digits, "-" and "_"`);
      let icon = x.icon === undefined || x.icon === null || x.icon === '' ? null : str(x.icon, `${w}.icon`, { max: 80 });
      return clean({
        id: bid,
        name: str(x.name, `${w}.name`, { max: 60 }) || bid,
        x: num(x.x, `${w}.x`), y: num(x.y, `${w}.y`),
        size: num(x.size, `${w}.size`, { min: 1, max: 80 }),
        icon,
        hit: num(x.hit, `${w}.hit`, { min: 1, max: 100, optional: true }),
        gestures: gestures(x.gestures, `${w}.gestures`),
      });
    });
    const rows = (Array.isArray(d.rows) ? d.rows : []).slice(0, 16).map((r, i) => {
      if (!r || !Array.isArray(r.buttons)) fail(`rows[${i}].buttons must be a list of button ids`);
      return clean({ buttons: r.buttons.map((b2) => String(b2)), gap: num(r.gap, `rows[${i}].gap`, { min: 0, max: 50, optional: true }) });
    });
    return clean({
      format: 'label-maker-remote',
      version: 1,
      id,
      name: str(d.name, '"name"', { max: 80, optional: false }),
      brand: str(d.brand, '"brand"', { max: 60 }),
      model: str(d.model, '"model"', { max: 60 }),
      source: str(d.source, '"source"', { max: 300 }),
      notes: str(d.notes, '"notes"', { max: 1000 }),
      contributor: str(d.contributor, '"contributor"', { max: 80 }),
      body, decor, ticks,
      gestures: gestures(d.gestures, '"gestures"') || ['press'],
      buttons, rows,
    });
  }

  /** knownIcon(id) says whether an icon id exists; pass null to skip that check. */
  function validate(d, { knownIcon = null } = {}) {
    const errors = [], warnings = [];
    let remote = null;
    try {
      remote = normalise(d);
    } catch (e) {
      if (!(e instanceof RemoteError)) throw e;
      return { remote: null, errors: [e.message], warnings };
    }
    const ids = new Set();
    for (const b of remote.buttons) {
      if (ids.has(b.id)) errors.push(`button id "${b.id}" is used twice`);
      ids.add(b.id);
      if (b.icon && knownIcon && !knownIcon(b.icon)) errors.push(`button "${b.id}": unknown icon "${b.icon}"`);
      if (b.icon && b.icon.startsWith('custom:')) errors.push(`button "${b.id}": a remote cannot use a custom icon as its default`);
    }
    for (const [i, r] of remote.rows.entries()) for (const b of r.buttons) if (!ids.has(b)) errors.push(`rows[${i}] names button "${b}", which does not exist`);
    let body = null;
    try {
      const R = root.LM && root.LM.render ? root.LM.render : require('./render.js');
      body = R.bodyGeom(remote);
      if (!body.length || G.area(body) < 1) errors.push('the body has no area');
    } catch (e) { errors.push(`body: ${e.message}`); }
    if (body && body.length && remote.body.shape === 'polygon') {
      const raw = Math.abs(G.ringArea(remote.body.points));
      if (Math.abs(raw - G.area(body)) > 0.01 * G.area(body)) errors.push('body.points: the outline crosses itself; list the points in order around the edge');
    }
    if (body && body.length) {
      const [bx0, by0, bx1, by1] = G.bounds(body);
      for (const [i, e] of remote.decor.entries()) {
        const bb = e.type === 'circle' ? [e.cx - e.r, e.cy - e.r, e.cx + e.r, e.cy + e.r]
          : e.type === 'line' ? [Math.min(e.x1, e.x2), Math.min(e.y1, e.y2), Math.max(e.x1, e.x2), Math.max(e.y1, e.y2)]
            : e.type === 'rect' ? [e.x, e.y, e.x + e.w, e.y + e.h] : null;
        if (bb && (bb[0] < bx0 - 5 || bb[1] < by0 - 5 || bb[2] > bx1 + 5 || bb[3] > by1 + 5)) warnings.push(`decor[${i}] reaches more than 5 mm beyond the body`);
      }
      const inside = (x, y) => {
        let c = false;
        for (const r of body) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const [xi, yi] = r[i], [xj, yj] = r[j];
          if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
        }
        return c;
      };
      for (const b of remote.buttons) if (!inside(b.x, b.y)) warnings.push(`button "${b.id}" is outside the body`);
      const [x0, y0, x1, y1] = G.bounds(body);
      if (Math.abs(x0 + x1) > 0.5 || Math.abs(y0 + y1) > 0.5) warnings.push('the body is not centred on (0, 0); coordinates are measured from the centre of the body');
    }
    if (!remote.source) warnings.push('"source" is empty: say where the measurements come from (calipers, datasheet, photo)');
    if (!remote.ticks.length) warnings.push('no alignment ticks: the transfer tape will be hard to line up');
    return { remote, errors, warnings };
  }

  /** Every value in the file must survive normalising unchanged: no unknown fields, no text where
   * a number belongs, nothing cut short. Returns a list of problems (empty when the file is exact),
   * so what a reviewer reads in a pull request is exactly what the site uses. */
  function differences(raw, remote, path = '') {
    const out = [];
    const at = (k) => (path ? (typeof k === 'number' ? `${path}[${k}]` : `${path}.${k}`) : String(k));
    if (Array.isArray(raw)) {
      if (!Array.isArray(remote) || remote.length !== raw.length) return [`${path}: not used as written (too many entries?)`];
      raw.forEach((v, i) => out.push(...differences(v, remote[i], at(i))));
    } else if (raw && typeof raw === 'object') {
      for (const k of Object.keys(raw)) {
        if (!remote || typeof remote !== 'object' || !Object.prototype.hasOwnProperty.call(remote, k)) out.push(`${at(k)}: unknown field`);
        else out.push(...differences(raw[k], remote[k], at(k)));
      }
    } else if (raw !== remote) {
      const short = (v) => { const j = JSON.stringify(v); return j && j.length > 40 ? `${j.slice(0, 37)}…` : j; };
      out.push(`${path}: ${short(raw)} would be used as ${short(remote)}`);
    }
    return out;
  }


  // --- Projects (what an AI agent or another person hands over to import) ---------------------

  /** The limits of a label's settings. The page clamps to these, the checker reports values outside
   * them, and the JSON Schema for agents is generated from them, so the three always agree. */
  const LIMITS = {
    scale: [10, 400], lineWeight: [0.1, 3],
    size: [0.5, 120], dx: [-100, 100], dy: [-100, 100], rotate: [-360, 360], sw: [0.1, 3],
  };
  const TEXT = { projectName: 80, labelName: 80, action: 300 };
  const MAX = { labels: 500, buttons: 64 };
  const ICON_ID = /^(?:(?:mdi|custom):)?[A-Za-z0-9_-]{1,80}$/;
  const LABEL_FIELDS = ['id', 'name', 'remote', 'device', 'scale', 'lineWeight', 'buttons'];
  const BUTTON_FIELDS = ['icon', 'size', 'dx', 'dy', 'rotate', 'sw', 'mirror', 'cuttable', 'actions'];

  /**
   * Check a project file before it is imported, and say exactly what is wrong, in words a person
   * can hand back to the agent that wrote it: `labels[1] "Kitchen" › buttons.top.icon: …`.
   * Errors block the import; warnings are things that are ignored or cut short.
   *   opts.remotes:   { [id]: remote } the library the page knows
   *   opts.knownIcon: (id) => boolean
   */
  function checkProject(p, { remotes = {}, knownIcon = () => true } = {}) {
    const errors = [], warnings = [];
    const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    const json = (v) => { const j = JSON.stringify(v); return j && j.length > 40 ? `${j.slice(0, 37)}…` : j; };
    if (!isObj(p)) return { errors: ['the file is not a JSON object'], warnings };
    if (p.format !== 'label-maker-project') errors.push(`format: must be "label-maker-project", not ${json(p.format)}`);
    if (p.version != null && p.version !== 1) errors.push(`version: must be 1, not ${json(p.version)}`);
    if (p.name != null && typeof p.name !== 'string') errors.push(`name: must be text, not ${json(p.name)}`);
    else if (p.name && p.name.length > TEXT.projectName) warnings.push(`name: longer than ${TEXT.projectName} characters, cut short`);
    for (const k of Object.keys(p)) if (!['format', 'version', 'name', 'labels', 'remotes', 'devices', 'icons'].includes(k)) warnings.push(`${k}: unknown field, ignored`);

    // remotes that come with the file join the library for this check
    const lib = Object.assign(Object.create(null), remotes);
    const ownRemotes = p.remotes != null ? p.remotes : p.devices;
    if (ownRemotes != null && !Array.isArray(ownRemotes)) errors.push('remotes: must be a list');
    else for (const [i, raw] of (ownRemotes || []).entries()) {
      const r = validate(raw, { knownIcon });
      for (const e of r.errors) errors.push(`remotes[${i}]: ${e}`);
      if (r.remote && !r.errors.length) lib[r.remote.id] = r.remote;
    }
    const iconIds = new Set();
    if (p.icons != null && !Array.isArray(p.icons)) errors.push('icons: must be a list');
    else for (const [i, c] of (p.icons || []).entries()) {
      if (!isObj(c) || typeof c.id !== 'string' || !/^[\w-]{1,40}$/.test(c.id)) errors.push(`icons[${i}].id: must be text of letters, digits, - or _ (at most 40)`);
      else if (typeof c.d !== 'string' || !c.d.trim()) errors.push(`icons[${i}].d: must be SVG path data`);
      else iconIds.add(c.id);
    }
    const iconOk = (id) => (id.startsWith('custom:') ? iconIds.has(id.slice(7)) || knownIcon(id) : knownIcon(id));

    if (!Array.isArray(p.labels)) { errors.push('labels: must be a list of labels'); return { errors, warnings }; }
    if (p.labels.length > MAX.labels) errors.push(`labels: at most ${MAX.labels} labels`);
    for (const [i, l] of p.labels.slice(0, MAX.labels).entries()) {
      let at = `labels[${i}]`;
      if (!isObj(l)) { errors.push(`${at}: must be an object`); continue; }
      if (typeof l.name === 'string' && l.name) at += ` "${l.name.slice(0, 40)}"`;
      if (typeof l.name !== 'string' || !l.name.trim()) errors.push(`${at}.name: required, as text`);
      else if (l.name.length > TEXT.labelName) warnings.push(`${at}.name: longer than ${TEXT.labelName} characters, cut short`);
      for (const k of Object.keys(l)) if (!LABEL_FIELDS.includes(k)) warnings.push(`${at}.${k}: unknown field, ignored`);
      const rid = l.remote != null ? l.remote : l.device;
      const remote = typeof rid === 'string' ? lib[rid] : null;
      if (typeof rid !== 'string' || !rid) { errors.push(`${at}.remote: required: the id of a remote, for example "${Object.keys(lib)[0] || 'ikea-e1810'}"`); continue; }
      if (!remote) { errors.push(`${at}.remote: "${rid}" is not in the remote library. Known remotes: ${Object.keys(lib).join(', ')}`); continue; }
      for (const k of ['scale', 'lineWeight']) {
        if (l[k] == null) continue;
        if (typeof l[k] !== 'number' || !Number.isFinite(l[k])) errors.push(`${at}.${k}: must be a number, not ${json(l[k])}`);
        else if (l[k] < LIMITS[k][0] || l[k] > LIMITS[k][1]) errors.push(`${at}.${k}: ${l[k]} is outside ${LIMITS[k][0]}–${LIMITS[k][1]}`);
      }
      if (l.buttons == null) continue;
      if (!isObj(l.buttons)) { errors.push(`${at}.buttons: must be an object with a button id per key`); continue; }
      const byId = Object.create(null);
      for (const b of remote.buttons) byId[b.id] = b;
      for (const [bid, s] of Object.entries(l.buttons)) {
        const bat = `${at} › buttons.${bid}`;
        const b = byId[bid];
        if (!b) { errors.push(`${bat}: "${remote.id}" has no button "${bid}". Its buttons: ${remote.buttons.map((x) => `${x.id} (${x.name})`).join(', ')}`); continue; }
        if (!isObj(s)) { errors.push(`${bat}: must be an object`); continue; }
        for (const k of Object.keys(s)) if (!BUTTON_FIELDS.includes(k)) warnings.push(`${bat}.${k}: unknown field, ignored`);
        if (s.icon !== undefined && s.icon !== null && s.icon !== '') {
          if (typeof s.icon !== 'string' || !ICON_ID.test(s.icon)) errors.push(`${bat}.icon: ${json(s.icon)} is not an icon id. Use "mdi:<name>" (as in Home Assistant), a built-in id, or null for no icon`);
          else if (!iconOk(s.icon)) errors.push(`${bat}.icon: "${s.icon}" is not a known icon. Use an MDI name as in Home Assistant (mdi:lightbulb) or a built-in id from icons.json`);
        }
        for (const k of ['size', 'dx', 'dy', 'rotate', 'sw']) {
          if (s[k] == null) continue;
          if (typeof s[k] !== 'number' || !Number.isFinite(s[k])) errors.push(`${bat}.${k}: must be a number, not ${json(s[k])}`);
          else if (s[k] < LIMITS[k][0] || s[k] > LIMITS[k][1]) errors.push(`${bat}.${k}: ${s[k]} is outside ${LIMITS[k][0]}–${LIMITS[k][1]}`);
        }
        for (const k of ['mirror', 'cuttable']) if (s[k] != null && typeof s[k] !== 'boolean') errors.push(`${bat}.${k}: must be true or false, not ${json(s[k])}`);
        if (s.actions == null) continue;
        if (!isObj(s.actions)) { errors.push(`${bat}.actions: must be an object with a gesture per key`); continue; }
        const allowed = b.gestures || remote.gestures || ['press'];
        for (const [g, v] of Object.entries(s.actions)) {
          if (!allowed.includes(g)) errors.push(`${bat}.actions.${g}: this button has no "${g}" gesture. Its gestures: ${allowed.join(', ') || 'none'}`);
          else if (typeof v !== 'string') errors.push(`${bat}.actions.${g}: must be text, not ${json(v)}`);
          else if (v.length > TEXT.action) warnings.push(`${bat}.actions.${g}: longer than ${TEXT.action} characters, cut short`);
        }
      }
    }
    return { errors, warnings };
  }

  /** JSON Schema (draft 2020-12) of a project file, generated from the same limits as the checker. */
  function projectSchema({ remoteIds = [], base = '' } = {}) {
    const num = ([minimum, maximum], description) => ({ type: 'number', minimum, maximum, description });
    const actions = {};
    for (const g of GESTURES) actions[g] = { type: 'string', maxLength: TEXT.action };
    return {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      $id: `${base}project.schema.json`,
      title: 'Remote label maker project',
      description: 'A set of labels for smart home remotes, imported into the Remote label maker to check, adjust and cut.',
      type: 'object',
      required: ['format', 'labels'],
      properties: {
        format: { const: 'label-maker-project' },
        version: { const: 1 },
        name: { type: 'string', maxLength: TEXT.projectName },
        labels: {
          type: 'array', maxItems: MAX.labels,
          items: {
            type: 'object', required: ['name', 'remote'],
            properties: {
              name: { type: 'string', minLength: 1, maxLength: TEXT.labelName, description: 'Usually the room or place of the remote.' },
              remote: { type: 'string', description: `The id of a remote in remotes.json${remoteIds.length ? ` (${remoteIds.join(', ')})` : ''}, or of one in this file's remotes list.` },
              scale: num(LIMITS.scale, 'Size of all icons, as a percentage of each button\'s default size. Default 100.'),
              lineWeight: num(LIMITS.lineWeight, 'Line weight of the built-in line icons. Default 0.75.'),
              buttons: {
                type: 'object', description: 'One entry per button id of the remote. Leave out buttons that keep their default icon and have no action.',
                propertyNames: { pattern: '^[A-Za-z0-9_-]{1,40}$' },
                additionalProperties: {
                  type: 'object',
                  properties: {
                    icon: { type: ['string', 'null'], pattern: ICON_ID.source, description: '"mdi:<name>" as in Home Assistant, a built-in id from icons.json, or null for no icon.' },
                    size: num(LIMITS.size, 'Icon size in mm.'),
                    dx: num(LIMITS.dx, 'Offset to the right in mm.'),
                    dy: num(LIMITS.dy, 'Offset downwards in mm.'),
                    rotate: num(LIMITS.rotate, 'Rotation in degrees.'),
                    sw: num(LIMITS.sw, 'Line weight of this icon.'),
                    mirror: { type: 'boolean' },
                    cuttable: { type: 'boolean' },
                    actions: { type: 'object', description: 'What each gesture does, for the printed cheatsheet. Only gestures the button has.', properties: actions, additionalProperties: false },
                  },
                  additionalProperties: false,
                },
              },
            },
            additionalProperties: false,
          },
        },
        remotes: { type: 'array', description: 'Remote definitions not in the library (format label-maker-remote, see remotes/README.md). Usually left out.', items: { type: 'object' } },
        icons: {
          type: 'array', description: 'Custom icons, used as "custom:<id>". Usually left out.',
          items: { type: 'object', required: ['id', 'd'], properties: { id: { type: 'string', pattern: '^[\\w-]{1,40}$' }, name: { type: 'string' }, d: { type: 'string' } } },
        },
      },
      additionalProperties: false,
    };
  }

  const D = { normalise, validate, differences, checkProject, projectSchema, RemoteError, GESTURES, SHAPES, DECOR_STYLES, RESERVED, LIMITS, TEXT, ICON_ID };
  root.LM = root.LM || {};
  root.LM.remote = D;
  if (typeof module !== 'undefined') module.exports = D;
})(typeof globalThis !== 'undefined' ? globalThis : this);
