/* The label maker UI. State is one project object, saved to localStorage on every change:
 * { format, version, name, labels: [label], remotes: [custom remote definitions], icons: [custom icons] }
 * A label: { id, name, remote, scale (% of default icon sizes), lineWeight, buttons: { [buttonId]: {
 *   icon, size, dx, dy, rotate, mirror, sw, cuttable, actions: { press, hold, ... } } } }
 * Anything left out of a button falls back to the remote's default for that button.
 *
 * Everything that comes from a file (projects, layouts, remotes, SVG icons) goes through a
 * normalise step first, so only plain numbers and bounded strings reach the drawing.
 */
(function () {
  'use strict';
  const { geom: G, icons: I, render: R, remote: D } = window.LM;
  const esc = R.esc;
  const CONFIG = window.LM_CONFIG || {};
  const STORE = 'label-maker-project-v1';
  // lookups by id use objects without a prototype, so an id like "constructor" finds nothing
  const BUILTIN = Object.assign(Object.create(null), Object.fromEntries((window.LM_REMOTES || []).map((d) => [d.id, d])));
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const slug = (s) => (s || 'label').toLowerCase().normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'label';
  const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const knownIcon = (id) => !!I.byId[id] || (id.startsWith('mdi:') && (!I.mdiReady() || !!I.mdiPath(id.slice(4))));

  // --- Cleaning what comes in ------------------------------------------------------------

  const numOr = (v, def, min, max) => {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
  };
  const text = (v, max) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, max) : '');
  const ICON_ID = D.ICON_ID;

  function normaliseLabel(l) {
    const out = { id: typeof l.id === 'string' && /^[\w-]{1,64}$/.test(l.id) ? l.id : uid(), name: text(l.name, 80) || 'Untitled', remote: text(l.remote != null ? l.remote : l.device, 64) };   // "device": files from before the rename to "remote"
    const L = D.LIMITS;
    out.scale = numOr(l.scale, 100, ...L.scale);
    if (l.lineWeight != null) out.lineWeight = numOr(l.lineWeight, I.SW, ...L.lineWeight);
    out.buttons = {};
    for (const [k, b] of Object.entries(l.buttons && typeof l.buttons === 'object' ? l.buttons : {}).slice(0, 64)) {
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(k) || D.RESERVED.includes(k) || !b || typeof b !== 'object') continue;
      const s = {};
      if (b.icon === null || b.icon === '') s.icon = null;
      else if (typeof b.icon === 'string' && ICON_ID.test(b.icon)) s.icon = b.icon;
      if (b.size != null) s.size = numOr(b.size, undefined, ...L.size);
      for (const key of ['dx', 'dy']) if (b[key] != null) s[key] = numOr(b[key], 0, ...L[key]);
      if (b.rotate != null) s.rotate = numOr(b.rotate, 0, ...L.rotate);
      if (b.sw != null) s.sw = numOr(b.sw, I.SW, ...L.sw);
      if (b.mirror) s.mirror = true;
      if (b.cuttable != null) s.cuttable = !!b.cuttable;
      if (b.actions && typeof b.actions === 'object') {
        const a = {};
        for (const g of D.GESTURES) if (b.actions[g]) a[g] = text(b.actions[g], 300);
        if (Object.keys(a).length) s.actions = a;
      }
      for (const key of Object.keys(s)) if (s[key] === undefined) delete s[key];
      out.buttons[k] = s;
    }
    return out;
  }
  function normaliseIcon(c) {
    if (!c || typeof c !== 'object' || typeof c.d !== 'string' || c.d.length > 400000) return null;
    const id = text(c.id, 40).replace(/[^\w-]/g, '');
    if (!id) return null;
    try { if (!G.fromPathD(c.d, 0.05).length) return null; } catch (e) { return null; }
    return { id, name: text(c.name, 60) || 'Custom icon', d: c.d };
  }
  function normaliseProject(p) {
    const out = { format: 'label-maker-project', version: 1, name: text(p.name, 80) || 'My remotes' };
    out.labels = (Array.isArray(p.labels) ? p.labels : []).slice(0, 500).map(normaliseLabel);
    out.remotes = [];
    const list = Array.isArray(p.remotes) ? p.remotes : Array.isArray(p.devices) ? p.devices : [];   // "devices": older files
    for (const d of list) {
      const { remote } = D.validate(d, { knownIcon });
      if (remote) out.remotes.push(remote);
    }
    out.icons = (Array.isArray(p.icons) ? p.icons : []).map(normaliseIcon).filter(Boolean);
    return out;
  }

  // --- State, saving, undo ---------------------------------------------------------------

  function emptyProject() {
    return { format: 'label-maker-project', version: 1, name: 'My remotes', labels: [], remotes: [], icons: [] };
  }
  function load() {
    try {
      const p = JSON.parse(localStorage.getItem(STORE));
      if (p && p.format === 'label-maker-project') return normaliseProject(p);
    } catch (e) { /* ignore and start fresh */ }
    return emptyProject();
  }
  let saveTimer;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(STORE, JSON.stringify(project)); } catch (e) { toast('Could not save in this browser (storage full or blocked). Export the project to keep it.'); }
    }, 150);
  }

  let project = load();
  let current = project.labels[0] ? project.labels[0].id : null;
  let selected = null;         // button id
  let view = 'mock';
  let iconFilter = '';
  let pickerTab = 'builtin';   // icon picker: builtin | mdi | custom

  // Undo keeps whole-project snapshots. Changes that come quickly after each other (dragging a
  // slider, typing) are merged into one step.
  let hist = [JSON.stringify(project)], hpos = 0, histTimer = null;
  function commitHist() {
    clearTimeout(histTimer); histTimer = null;
    const s = JSON.stringify(project);
    if (s === hist[hpos]) return;
    hist = hist.slice(0, hpos + 1).concat(s);
    if (hist.length > 150) hist.shift();
    hpos = hist.length - 1;
    updateUndoButtons();
  }
  function restore(s) {
    project = normaliseProject(JSON.parse(s));
    if (!project.labels.some((l) => l.id === current)) current = project.labels[0] ? project.labels[0].id : null;
    const l = label(), dev = l && remoteOf(l);
    if (!dev || !dev.buttons.some((b) => b.id === selected)) selected = null;
    I.setCustom(project.icons);
    save();
    renderAll();
  }
  function undo() {
    commitHist();
    if (hpos === 0) return toast('Nothing to undo');
    hpos--; restore(hist[hpos]); toast('Undone'); updateUndoButtons(); undoFocus();
  }
  function redo() {
    commitHist();
    if (hpos >= hist.length - 1) return toast('Nothing to redo');
    hpos++; restore(hist[hpos]); toast('Redone'); updateUndoButtons(); undoFocus();
  }
  /** An undo button that just became disabled loses the focus: move it to the other one. */
  function undoFocus() {
    const a = document.activeElement;
    if (!a || !a.disabled) return;
    const other = [$('#btn-undo'), $('#btn-redo')].find((b) => !b.disabled);
    (other || $('#preview-wrap')).focus();
  }
  function updateUndoButtons() {
    const pending = histTimer !== null;
    $('#btn-undo').disabled = hpos === 0 && !pending;
    $('#btn-redo').disabled = hpos >= hist.length - 1 || pending;
  }

  const remotes = () => {
    const out = Object.assign(Object.create(null), BUILTIN);
    for (const d of project.remotes) out[d.id] = d;
    return out;
  };
  const remoteOf = (l) => remotes()[l.remote];
  const label = () => project.labels.find((l) => l.id === current) || null;
  /** The first button of a label's remote: opening a label selects it, so the panel starts on a button. */
  function firstButton(l) { const d = l && remoteOf(l); return d && d.buttons[0] ? d.buttons[0].id : null; }
  selected = firstButton(label());
  const btnState = (l, id) => (Object.prototype.hasOwnProperty.call(l.buttons, id) ? l.buttons[id] : (l.buttons[id] = {}));

  function changed(parts = {}) {
    I.setCustom(project.icons);
    save();
    clearTimeout(histTimer);
    histTimer = setTimeout(commitHist, 500);
    updateUndoButtons();
    ensureMdi();
    if (parts.sidebar !== false) renderSidebar();
    if (parts.stage !== false) renderStage();
    if (parts.inspector) renderInspector();
  }
  function renderAll() { renderSidebar(); renderStage(); renderInspector(); }

  // --- Focus that survives a redraw --------------------------------------------------------
  // Panels are redrawn from scratch; this puts the keyboard focus back on the same control.

  const FOCUS_KEYS = ['icon', 'tab', 'b', 'k', 'sel', 'act', 'reset', 'action', 'filter', 'button', 'id', 'dev', 'view'];
  function focusKey(el) {
    if (!el || el === document.body) return null;
    const parts = [];
    for (const k of FOCUS_KEYS) if (el.dataset && el.dataset[k] !== undefined) parts.push(`[data-${k}="${CSS.escape(el.dataset[k])}"]`);
    if (!parts.length) return null;
    const host = el.closest('li[data-id], li[data-dev]');
    const pre = host ? `li[data-${host.dataset.id !== undefined ? 'id' : 'dev'}="${CSS.escape(host.dataset.id || host.dataset.dev)}"] ` : '';
    const type = el.tagName === 'INPUT' ? `[type="${el.type}"]` : '';
    return { sel: pre + el.tagName.toLowerCase() + type + parts.join(''), type: el.type, start: el.selectionStart, end: el.selectionEnd };
  }
  let restoring = false;   // true while focus is put back, so focus handlers can ignore it
  function keepFocus(container, draw, fallback) {
    const had = container.contains(document.activeElement) && document.activeElement !== container;
    const key = had ? focusKey(document.activeElement) : null;
    draw();
    if (!had) return;
    const el = key && container.querySelector(key.sel);
    restoring = true;
    try { if (el) el.focus({ preventScroll: true }); } finally { restoring = false; }
    // the control is gone or hidden (a reset button that just did its job): focus something near it
    if (!el || document.activeElement !== el) { if (fallback) fallback(key); return; }
    if (key.start != null && el.setSelectionRange && /text|search|textarea/.test(el.type || el.tagName.toLowerCase())) {
      try { el.setSelectionRange(key.start, key.end); } catch (e) { /* not a text field */ }
    }
  }

  // --- Toasts --------------------------------------------------------------------------------

  let toastTimer;
  function toast(msg, { undoable = false, error = false } = {}) {
    const t = $('#toast');
    const host = $$('dialog[open]').pop() || document.body;   // a modal dialog makes everything outside it inert
    if (t.parentNode !== host) host.appendChild(t);
    t.className = `toast show${error ? ' error' : ''}`;
    t.setAttribute('role', error ? 'alert' : 'status');
    t.innerHTML = `<span>${esc(msg)}</span>${undoable ? '<button type="button" data-act="toast-undo">Undo</button>' : ''}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = 'toast'; }, undoable ? 7000 : error ? 8000 : 2600);
  }
  $('#toast').addEventListener('click', (e) => { if (e.target.dataset.act === 'toast-undo') { undo(); $('#toast').className = 'toast'; } });

  // --- Sidebar ---------------------------------------------------------------------------

  function renderSidebar() {
    $('#project-name').value = project.name;
    keepFocus($('#label-list'), () => {
      $('#label-list').innerHTML = project.labels.map((l) => {
        const dev = remoteOf(l);
        const thumb = dev ? R.mockSVG(l, dev, { theme: 'paper', pad: 1 }) : '';
        const on = l.id === current;
        return `<li data-id="${esc(l.id)}" class="${on ? 'on' : ''}">` +
          `<button type="button" class="pick" data-act="open"${on ? ' aria-current="true"' : ''}><span class="thumb" aria-hidden="true">${thumb}</span>` +
          `<span class="meta"><span class="name">${esc(l.name || 'Untitled')}</span><span class="sub">${esc(dev ? dev.name : `Unknown remote: ${l.remote}`)}</span></span></button>` +
          `<span class="acts"><button type="button" data-act="edit" aria-label="Edit ${esc(l.name)}: name, remote, all icons" title="Edit label: name, remote, size of all icons">✎</button>` +
          `<button type="button" data-act="dup" aria-label="Duplicate ${esc(l.name)}" title="Duplicate">⧉</button>` +
          `<button type="button" data-act="del" aria-label="Delete ${esc(l.name)}" title="Delete">🗑</button></span></li>`;
      }).join('');
    });
    $('#empty-hint').hidden = project.labels.length > 0;

    keepFocus($('#remote-list'), () => {
      $('#remote-list').innerHTML = Object.values(remotes()).map((d) => {
        const custom = project.remotes.some((c) => c.id === d.id);
        const thumb = R.mockSVG({ buttons: {} }, d, { theme: 'paper', pad: 1 });
        return `<li data-dev="${esc(d.id)}"><button type="button" class="pick" data-act="add" aria-label="Add a label for ${esc(d.name)}" title="Add a label for this remote">` +
          `<span class="thumb" aria-hidden="true">${thumb}</span><span class="meta"><span class="name">${esc(d.name)}</span>` +
          `<span class="sub">${custom ? '<span class="tag">custom</span> ' : ''}${d.buttons.length} buttons</span></span></button>` +
          `<span class="acts"><button type="button" data-act="edit" aria-label="${custom ? 'Edit' : 'Customise'} ${esc(d.name)}" title="${custom ? 'Edit' : 'Customise: your version replaces the built-in one in your library'}">✎</button>` +
          (custom ? `<button type="button" data-act="del" aria-label="Remove ${esc(d.name)} from the library" title="Remove from library">🗑</button>` : '') + '</span></li>';
      }).join('');
    });
  }

  /** Up/down arrows move between the items of a list (labels, remotes). */
  function listArrows(list) {
    list.addEventListener('keydown', (e) => {
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key) || !e.target.classList.contains('pick')) return;
      const picks = $$('.pick', list);
      const i = picks.indexOf(e.target);
      const j = e.key === 'Home' ? 0 : e.key === 'End' ? picks.length - 1 : i + (e.key === 'ArrowDown' ? 1 : -1);
      if (picks[j]) { picks[j].focus(); e.preventDefault(); }
    });
  }
  listArrows($('#label-list'));
  listArrows($('#remote-list'));

  $('#label-list').addEventListener('click', (e) => {
    const b = e.target.closest('button'), li = e.target.closest('li');
    if (!b || !li) return;
    const l = project.labels.find((x) => x.id === li.dataset.id);
    if (b.dataset.act === 'del') {
      const i = project.labels.indexOf(l);
      project.labels.splice(i, 1);
      if (current === l.id) current = (project.labels[i] || project.labels[i - 1] || {}).id || null;
      selected = firstButton(label());
      changed({ inspector: true });
      commitHist();
      toast(`Deleted "${l.name}"`, { undoable: true });
      const next = $(`#label-list li[data-id="${CSS.escape(current || '')}"] .pick`) || $('#btn-new-label');
      next.focus();
      return;
    }
    if (b.dataset.act === 'edit') {
      if (current !== l.id) { current = l.id; selected = firstButton(l); changed({ inspector: true }); }
      return openLabelDialog();
    }
    if (b.dataset.act === 'dup') {
      const copy = { ...clone(l), id: uid(), name: `${l.name} (copy)` };
      project.labels.splice(project.labels.indexOf(l) + 1, 0, copy);
      current = copy.id;
    } else {
      current = l.id;
    }
    selected = firstButton(label());
    changed({ inspector: true });
  });

  $('#remote-list').addEventListener('click', (e) => {
    const b = e.target.closest('button'), li = e.target.closest('li');
    if (!b || !li) return;
    const dev = remotes()[li.dataset.dev];
    if (b.dataset.act === 'edit') return openRemoteEditor(dev);
    if (b.dataset.act === 'del') {
      project.remotes = project.remotes.filter((d) => d.id !== dev.id);
      changed({ inspector: true });
      commitHist();
      toast(BUILTIN[dev.id] ? `"${dev.name}" is back to the built-in version` : `Removed "${dev.name}" from the library`, { undoable: true });
      ($(`#remote-list li[data-dev="${CSS.escape(dev.id)}"] .pick`) || $('#remote-list .pick') || $('#btn-new-remote')).focus();
      return;
    }
    addLabel(dev.id);
  });

  function addLabel(remoteId) {
    const dev = remotes()[remoteId];
    const n = project.labels.filter((l) => l.remote === remoteId).length;
    const l = { id: uid(), name: `${dev.brand || ''} ${dev.model || dev.name}`.trim() + (n ? ` ${n + 1}` : ''), remote: remoteId, scale: 100, buttons: {} };
    project.labels.push(l);
    current = l.id;
    selected = dev.buttons[0] ? dev.buttons[0].id : null;
    changed({ inspector: true });
    toast(`Added "${l.name}"`);
    const hot = $('#preview .lm-hot');
    if (hot) hot.focus();
  }

  // New label: a dialog with the remotes as buttons (no prompt()).
  $('#btn-new-label').addEventListener('click', () => {
    $('#new-label-list').innerHTML = Object.values(remotes()).map((d) =>
      `<li><button type="button" data-dev="${esc(d.id)}"><span class="thumb" aria-hidden="true">${R.mockSVG({ buttons: {} }, d, { theme: 'paper', pad: 1 })}</span>` +
      `<span class="meta"><span class="name">${esc(d.name)}</span><span class="sub">${d.buttons.length} buttons</span></span></button></li>`).join('');
    $('#new-label-dialog').showModal();
    const first = $('#new-label-list button');
    if (first) first.focus();
  });
  $('#new-label-list').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-dev]');
    if (!b) return;
    $('#new-label-dialog').close();
    addLabel(b.dataset.dev);
  });
  $('#new-label-list').addEventListener('keydown', (e) => {
    if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const bs = $$('button', $('#new-label-list'));
    const j = bs.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1);
    if (bs[j]) { bs[j].focus(); e.preventDefault(); }
  });
  $('#btn-example').addEventListener('click', () => importProject(clone(window.LM_EXAMPLE), true).catch((err) => importFailed(err, 'the example')));
  $('#project-name').addEventListener('input', (e) => { project.name = text(e.target.value, 80); changed({ sidebar: false, stage: false }); });

  // --- Stage -----------------------------------------------------------------------------

  function renderStage() {
    const l = label();
    const pv = $('#preview');
    const bar = $('#export-bar');
    setWarnings('');
    if (!window.LM_REMOTES) {
      pv.className = 'preview empty';
      pv.innerHTML = '<p>The remote library is missing. Run <code>node tools/build.js</code> (or <code>npm start</code>) first.</p>';
      bar.hidden = true;
      return;
    }
    if (!l) {
      pv.className = 'preview empty';
      pv.innerHTML = '<p>Pick a remote in the library to start a label.</p>';
      $('#stage-title').textContent = '';
      bar.hidden = true;
      return;
    }
    const dev = remoteOf(l);
    bar.hidden = !dev;
    if (!dev) {
      pv.className = 'preview empty';
      pv.innerHTML = `<p>This label uses the remote "${esc(l.remote)}", which is not in the library. Import its remote file.</p>`;
      return;
    }
    $('#stage-title').textContent = `${l.name} · ${dev.name}`;
    keepFocus(pv, () => {
      if (view === 'cut') {
        const { svg, w, h } = R.cutSVG(l, dev, { embed: false });
        pv.className = 'preview cut';
        pv.innerHTML = svg.replace('<svg ', `<svg preserveAspectRatio="xMidYMid meet" role="img" aria-label="Cut file, ${w} by ${h} mm" `);
        $('#stage-title').textContent += ` · cut file ${w} × ${h} mm`;
      } else {
        pv.className = 'preview';
        pv.innerHTML = R.mockSVG(l, dev, { hotspots: true, selected, pad: 8, noBg: true });
        const svg = $('svg', pv);
        svg.setAttribute('role', 'group');
        svg.setAttribute('aria-label', `${dev.name} with its buttons`);
        for (const h of $$('.lm-hot', pv)) {
          const b = dev.buttons.find((x) => x.id === h.dataset.button);
          const set = R.buttonSettings(l, b);
          const info = I.get(set.icon);
          h.setAttribute('tabindex', '0');
          h.setAttribute('role', 'button');
          h.setAttribute('aria-pressed', String(b.id === selected));
          h.setAttribute('aria-label', `${b.name}: ${set.icon ? (info ? info.name : set.icon) : 'no icon'}`);
        }
      }
    });
    const warn = [];
    for (const p of R.placeIcons(l, dev)) for (const w of R.checks(p, dev)) warn.push([p.btn, w]);
    setWarnings(warn.map(([b, w]) => `<li><button type="button" data-button="${esc(b.id)}"><b>${esc(b.name)}:</b> ${esc(w)}</button></li>`).join(''));
  }
  function setWarnings(html) {
    const w = $('#warnings');
    if (w.dataset.html === html) return;   // unchanged: don't announce it again
    w.dataset.html = html;
    keepFocus(w, () => { w.innerHTML = html; }, () => $('#preview-wrap').focus());
  }

  $('#warnings').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) select(b.dataset.button, { focusStage: true });
  });

  $$('.view-seg button').forEach((b) => b.addEventListener('click', () => {
    view = b.dataset.view;
    $$('.view-seg button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    renderStage();
  }));

  function select(id, { focusStage = false } = {}) {
    selected = id;
    renderInspector();
    renderStage();
    if (focusStage) { const h = $(`#preview .lm-hot[data-button="${CSS.escape(id)}"]`); if (h) h.focus(); }
  }

  /** Click to select a button, drag to move it. onMove(id, dxMm, dyMm, start) is called while dragging. */
  function dragHotspots(container, { onSelect, onMove, onEnd }) {
    let drag = null;
    container.addEventListener('pointerdown', (e) => {
      const hot = e.target.closest('.lm-hot');
      if (!hot || e.button > 0) return;
      const svg = hot.ownerSVGElement;
      const m = svg.getScreenCTM().inverse();
      const pt = (ev) => { const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m); return [p.x, p.y]; };
      drag = { id: hot.dataset.button, start: pt(e), pt, moved: false };
      onSelect(drag.id);
      try { container.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events have no pointer */ }
      e.preventDefault();
    });
    container.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const [x, y] = drag.pt(e);
      const dx = x - drag.start[0], dy = y - drag.start[1];
      if (!drag.moved && Math.hypot(dx, dy) < 0.4) return;
      if (!drag.moved) { drag.moved = true; container.classList.add('dragging'); drag.init = onMove(drag.id, 0, 0, null); }
      onMove(drag.id, dx, dy, drag.init);
    });
    const end = () => {
      if (drag && drag.moved && onEnd) onEnd(drag.id);
      drag = null;
      container.classList.remove('dragging');
    };
    container.addEventListener('pointerup', end);
    container.addEventListener('pointercancel', end);
  }

  dragHotspots($('#preview'), {
    onSelect(id) {
      if (selected !== id) select(id, { focusStage: true });
      else { const h = $(`#preview .lm-hot[data-button="${CSS.escape(id)}"]`); if (h) h.focus(); }
    },
    onMove(id, dx, dy, init) {
      const s = btnState(label(), id);
      if (!init) return { dx: s.dx || 0, dy: s.dy || 0 };
      s.dx = round(init.dx + dx); s.dy = round(init.dy + dy);
      renderStage();
      updateOffsetFields();
    },
    onEnd() { changed({ stage: false }); },
  });
  $('#preview').addEventListener('keydown', (e) => {
    const h = e.target.closest('.lm-hot');
    if (h && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      if (selected !== h.dataset.button) select(h.dataset.button, { focusStage: true });
      else { const f = $('[data-filter]') || $('#inspector .icon-grid button[tabindex="0"]'); if (f) f.focus(); }
    }
  });
  // Moving focus onto a button on the drawing selects it, so Tab walks through the buttons.
  $('#preview').addEventListener('focusin', (e) => {
    const h = e.target.closest('.lm-hot');
    if (!restoring && h && h.dataset.button !== selected) select(h.dataset.button, { focusStage: true });
  });

  // --- Keyboard shortcuts ------------------------------------------------------------------

  const typing = (el) => el && (el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName)) && !/^(checkbox|radio|range|button)$/i.test(el.type || '');
  function nudge(key, step) {
    const l = label();
    if (!l || !selected) return false;
    const s = btnState(l, selected);
    const d = { ArrowLeft: ['dx', -1], ArrowRight: ['dx', 1], ArrowUp: ['dy', -1], ArrowDown: ['dy', 1] }[key];
    s[d[0]] = round((s[d[0]] || 0) + d[1] * step);
    changed();
    updateOffsetFields();
    toast(`Offset ${s.dx || 0}, ${s.dy || 0} mm`);
    return true;
  }
  function adjust(k, delta) {
    const l = label(), dev = l && remoteOf(l);
    if (!dev || !selected) return;
    const b = dev.buttons.find((x) => x.id === selected);
    const set = R.buttonSettings(l, b);
    const s = btnState(l, selected);
    if (k === 'size') s.size = round(Math.max(0.5, set.size + delta), 1);
    if (k === 'rotate') s.rotate = ((set.rotate + delta + 540) % 360) - 180;
    changed({ inspector: true });
    toast(k === 'size' ? `Size ${s.size} mm` : `Rotation ${s.rotate}°`);
  }
  function cycleButton(dir) {
    const l = label(), dev = l && remoteOf(l);
    if (!dev) return;
    const ids = dev.buttons.map((b) => b.id);
    const i = ids.indexOf(selected);
    select(ids[(i + dir + ids.length) % ids.length], { focusStage: document.activeElement && document.activeElement.closest('#preview') });
  }

  document.addEventListener('keydown', (e) => {
    if ($('dialog[open]')) return;              // dialogs handle their own keys (Esc closes them)
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const t = e.target;
    // Esc in the settings panel goes back to the selected button on the drawing
    if (e.key === 'Escape' && t.closest && t.closest('#inspector') && selected) {
      const h = $(`#preview .lm-hot[data-button="${CSS.escape(selected)}"]`);
      if (h) { e.preventDefault(); h.focus(); }
      return;
    }
    if (mod && !e.altKey && (e.key === 'z' || e.key === 'Z' || e.key === 'y')) {
      if (typing(t)) return;                    // let text fields undo their own typing
      e.preventDefault();
      if (e.key === 'y' || e.shiftKey) redo(); else undo();
      return;
    }
    if (mod || typing(t)) return;               // Alt is allowed: some keyboards need it for [ and ]
    // arrows inside lists and the icon grid move focus there instead
    const inNav = t.closest && t.closest('.list, .icon-grid, #new-label-list, .seg, .btn-list');
    // only act on the drawing when it has the focus, never when focus fell back to the page
    const onStage = !!(t.closest && (t.closest('#preview') || t.id === 'preview-wrap'));
    if (e.key.startsWith('Arrow') && onStage && !inNav) {
      if (nudge(e.key, e.shiftKey ? 1 : 0.1)) e.preventDefault();
      return;
    }
    switch (e.key) {
      case '[': cycleButton(-1); break;
      case ']': cycleButton(1); break;
      case '+': case '=': adjust('size', 0.1); break;
      case '-': case '_': adjust('size', -0.1); break;
      case 'r': adjust('rotate', 15); break;
      case 'R': adjust('rotate', -15); break;
      case 'Delete': case 'Backspace':
        if (selected && onStage) { setIcon(null); e.preventDefault(); }
        return;
      case 'Escape':
        if (selected) { selected = null; renderInspector(); renderStage(); $('#preview-wrap').focus(); }
        return;
      case '/': {
        const f = $('[data-filter]');
        if (f) { f.focus(); e.preventDefault(); }
        return;
      }
      case '?': $('#help-dialog').showModal(); break;
      default: return;
    }
    e.preventDefault();
  });
  $('#btn-undo').addEventListener('click', undo);
  $('#btn-redo').addEventListener('click', redo);
  $('#btn-undo').title = `Undo (${isMac ? '⌘Z' : 'Ctrl+Z'})`;
  $('#btn-redo').title = `Redo (${isMac ? '⇧⌘Z' : 'Ctrl+Y'})`;

  // --- Inspector -------------------------------------------------------------------------

  let fieldN = 0, fieldPre = 'f';
  /** A labelled row. control(id) returns the HTML of the control; the label points at that id. */
  function field(lbl, control, reset, hint) {
    const id = `${fieldPre}${++fieldN}`;
    const ctl = control(id);
    // the reset button always names its setting, also while hidden, so editing the value can reveal it
    const key = reset === true ? '' : (reset || (ctl.match(/data-[kb]="([^"]+)"/) || [])[1] || '');
    const r = reset !== undefined
      ? `<button type="button" class="reset${reset ? ' show' : ''}" data-reset="${key}" aria-label="Reset ${esc(lbl)} to the default" title="Back to the default"${reset ? '' : ' tabindex="-1" aria-hidden="true"'}>↺</button>` : '';
    return `<div class="field"><label for="${id}">${esc(lbl)}</label><div class="row">${ctl}${r}</div>${hint ? `<p class="hint">${hint}</p>` : ''}</div>`;
  }
  /** A slider plus a number box for the same value; the number box carries the label. */
  const pair = (attr, v, { min, max, step, unit = '', lbl, numMax = max, numMin = min }) => (id) =>
    `<input type="range" min="${min}" max="${max}" step="${step}" ${attr} value="${v}" aria-label="${esc(lbl)}" tabindex="-1">` +
    `<input type="number" id="${id}" min="${numMin}" max="${numMax}" step="${step}" ${attr} value="${v}">${unit ? `<span aria-hidden="true">${unit}</span>` : ''}`;

  function renderInspector() {
    const el = $('#inspector');
    renderLabelDialog();
    keepFocus(el, () => drawInspector(el), (key) => {
      const k = key && (key.sel.match(/data-reset="([^"]*)"/) || [])[1];
      const t = (k === 'icon' && $('#inspector .picker .icon-grid button[tabindex="0"]')) ||
        (k && ($(`#inspector input[type="number"][data-b="${k}"]`) || $(`#inspector input[type="number"][data-k="${k}"]`) || $(`#inspector input[data-b="${k}"]`))) ||
        $('#inspector .btn-list .on') || $('#inspector .btn-list button') || $('#inspector h2');
      if (t) { if (t.tagName === 'H2') t.tabIndex = -1; t.focus({ preventScroll: true }); }
    });
  }
  const openD = { fine: false };   // which collapsed sections are open; kept across redraws
  const edited = (s) => !!s && Object.keys(s).some((k) => k !== 'actions');
  /** The label's own settings (name, remote, all icons), shown in the Edit label dialog. */
  function labelSettingsHTML(l) {
    const dev = remoteOf(l);
    const devOpts = Object.values(remotes()).map((d) => `<option value="${esc(d.id)}"${d.id === l.remote ? ' selected' : ''}>${esc(d.name)}</option>`).join('');
    const lw = l.lineWeight != null ? l.lineWeight : I.SW;
    return `
      ${field('Name', (id) => `<input type="text" id="${id}" data-k="name" value="${esc(l.name || '')}" maxlength="80">`)}
      ${field('Remote', (id) => `<select id="${id}" data-k="remote">${devOpts}${dev ? '' : `<option selected>${esc(l.remote)} (missing)</option>`}</select>`)}
      ${dev ? `<h3 class="sub-h">All icons on this label</h3>
      ${field('Size', pair('data-k="scale"', l.scale || 100, { min: 50, max: 160, numMax: 400, step: 1, unit: '%', lbl: 'Size of all icons' }), (l.scale || 100) !== 100 ? 'scale' : false)}
      ${field('Line weight', pair('data-k="lineWeight"', lw, { min: 0.4, max: 1.2, step: 0.05, lbl: 'Line weight of all icons' }), l.lineWeight != null && l.lineWeight !== I.SW ? 'lineWeight' : false)}
      <p class="hint">Size is a percentage of each button's default size. Line weight is in icon units (0.75 ≈ 0.8 mm at 6.5 mm) and changes the built-in line icons only.</p>
      <button type="button" data-act="reset-all">Reset every button to its default</button>` : ''}`;
  }
  function renderLabelDialog() {
    if (!$('#label-dialog').open) return;
    const el = $('#label-edit'), l = label();
    if (!l) { $('#label-dialog').close(); return; }
    keepFocus(el, () => {
      fieldN = 0; fieldPre = 'lf';
      el.innerHTML = labelSettingsHTML(l);
      fieldPre = 'f';
    }, (key) => {
      // a reset button hides itself once used: focus the value it reset, else the first field
      const k = key && (key.sel.match(/data-reset="([^"]*)"/) || [])[1];
      const f = (k && $(`#label-edit input[type="number"][data-k="${k}"]`)) || $('#label-edit input');
      if (f) f.focus();
    });
  }
  function openLabelDialog() {
    $('#label-dialog').showModal();
    renderLabelDialog();
    const f = $('#label-edit input'); if (f) { f.focus(); f.select(); }
  }
  function drawInspector(el) {
    fieldN = 0;
    const l = label();
    if (!l) { el.innerHTML = '<p class="hint">No label selected. Pick one on the left, or start one from a remote in the library.</p>'; return; }
    const dev = remoteOf(l);
    if (!dev) {
      el.innerHTML = `<p class="hint pick-hint">This label's remote (<code>${esc(l.remote)}</code>) is not in the library. <button type="button" class="link" data-act="edit-label">Choose another remote</button> or import the remote.</p>`;
      return;
    }

    // 1. the buttons of this remote, each with its icon and what it does
    const rows = dev.buttons.map((b, i) => {
      const set = R.buttonSettings(l, b), s = l.buttons[b.id];
      const info = set.icon && I.get(set.icon);
      const act = set.actions[(b.gestures || dev.gestures || ['press'])[0]] || '';
      const on = b.id === selected;
      return `<li><button type="button" class="pick btn-row${on ? ' on' : ''}" data-sel="${esc(b.id)}" aria-pressed="${on}">` +
        `<span class="btn-ico${set.icon ? '' : ' empty'}" aria-hidden="true">${set.icon ? R.iconSVG(set.icon, { sw: set.sw }) : ''}</span>` +
        `<span class="meta"><span class="name">${esc(b.name)}${edited(s) ? ' <span class="tag" title="Changed from the default">edited</span>' : ''}</span>` +
        `<span class="sub">${set.icon ? esc(info ? info.name : set.icon) : 'no icon'}${act ? ` · ${esc(act)}` : ''}</span></span></button></li>`;
    }).join('');
    let html = `<section class="btn-section" aria-labelledby="h-btns"><div class="side-head"><h2 id="h-btns">Buttons</h2><span class="hint">${dev.buttons.length} on this remote</span></div>
      <ul class="btn-list" aria-label="Buttons of this remote">${rows}</ul></section>`;

    const b = dev.buttons.find((x) => x.id === selected);
    if (!b) {
      el.innerHTML = html + `<p class="hint pick-hint">Pick a button above or on the drawing to choose its icon. Press <kbd>?</kbd> for the keyboard shortcuts.</p>`;
      return;
    }
    // 2. the selected button: icon first, then what it does, then the fine-tuning
    const set = R.buttonSettings(l, b);
    const s = l.buttons[b.id] || {};
    const iconChanged = s.icon !== undefined && s.icon !== b.icon;
    const info = I.get(set.icon);
    const cutDefault = !!set.icon && !I.byId[set.icon];
    const gestures = b.gestures || dev.gestures || ['press'];
    const idx = dev.buttons.indexOf(b);
    const fineEdited = ['dx', 'dy', 'rotate', 'sw', 'mirror'].some((k) => s[k] != null && s[k] !== 0 && s[k] !== false) || (s.cuttable != null && !!s.cuttable !== cutDefault);
    const tab = (k, t) => `<button type="button" data-tab="${k}" class="${pickerTab === k ? 'on' : ''}" aria-pressed="${pickerTab === k}">${t}</button>`;
    html += `<section class="cur" aria-labelledby="h-btn">
      <div class="cur-head">
        <span class="cur-ico${set.icon ? '' : ' empty'}" aria-hidden="true">${set.icon ? R.iconSVG(set.icon, { sw: set.sw }) : ''}</span>
        <div class="cur-title"><span class="cur-kicker">Button ${idx + 1} of ${dev.buttons.length}</span><h2 id="h-btn">${esc(b.name)}</h2><div class="cur-icon"><span class="icon-name" id="icon-name">${set.icon ? esc(info ? info.name : `${set.icon} (missing)`) : '<span class="muted">no icon</span>'}</span><button type="button" class="reset${iconChanged ? ' show' : ''}" data-reset="icon" aria-label="Reset the icon to the remote default" title="Back to the default"${iconChanged ? '' : ' tabindex="-1" aria-hidden="true"'}>↺</button></div></div>
        <span class="cur-nav"><button type="button" data-act="prev-btn" aria-label="Previous button" title="Previous button ( [ )">‹</button><button type="button" data-act="next-btn" aria-label="Next button" title="Next button ( ] )">›</button></span>
      </div>
      <h3 class="sub-h">What it does <span class="muted">(for the cheatsheet)</span></h3>
      ${gestures.map((g) => field(R.GESTURE_NAMES[g] || g, (id) => `<textarea class="action" id="${id}" rows="1" data-action="${g}" maxlength="300" placeholder="—">${esc(set.actions[g] || '')}</textarea>`)).join('')}
      ${field('Icon size', pair('data-b="size"', round(set.size), { min: 2, max: Math.max(20, round(b.size * 2.5)), numMax: 120, step: 0.1, unit: 'mm', lbl: 'Icon size' }), s.size != null ? 'size' : false)}
      <details class="more" data-d="fine"${openD.fine ? ' open' : ''}>
        <summary data-act="sum-fine"><h3>Position and fine-tuning</h3>${fineEdited ? '<span class="tag">edited</span>' : ''}</summary>
        ${field('Offset x', pair('data-b="dx"', set.dx, { min: -10, max: 10, numMax: 100, step: 0.05, unit: 'mm', lbl: 'Offset x', numMin: -100 }), set.dx ? 'dx' : false)}
        ${field('Offset y', pair('data-b="dy"', set.dy, { min: -10, max: 10, numMax: 100, step: 0.05, unit: 'mm', lbl: 'Offset y', numMin: -100 }), set.dy ? 'dy' : false)}
        ${field('Rotate', pair('data-b="rotate"', set.rotate, { min: -180, max: 180, step: 1, unit: '°', lbl: 'Rotation', numMin: -360, numMax: 360 }), set.rotate ? 'rotate' : false)}
        ${field('Line weight', pair('data-b="sw"', set.sw, { min: 0.4, max: 1.2, step: 0.05, lbl: 'Line weight' }), s.sw != null ? 'sw' : false)}
        ${field('Mirror', (id) => `<label class="check"><input type="checkbox" id="${id}" data-b="mirror"${set.mirror ? ' checked' : ''}> flip left–right</label>`, set.mirror ? 'mirror' : false)}
        ${field('Make cuttable', (id) => `<label class="check"><input type="checkbox" id="${id}" data-b="cuttable"${set.cuttable ? ' checked' : ''}> clean up for cutting</label>`, s.cuttable != null && !!s.cuttable !== cutDefault ? 'cuttable' : false,
          'Closes gaps and thickens parts narrower than 0.4 mm, fills holes under 2 mm² and drops specks. On by default for MDI and custom icons.')}
        <p class="hint">You can also drag the icon on the drawing. With the drawing focused: arrow keys nudge 0.1 mm (Shift: 1 mm), <kbd>+</kbd>/<kbd>−</kbd> size, <kbd>r</kbd> rotate.</p>
        <button type="button" data-act="reset-btn">Reset this button</button>
      </details>
      <h3 class="sub-h">Icon</h3>
      <div class="seg picker-tabs" role="group" aria-label="Icon set">${tab('builtin', 'Built-in')}${tab('mdi', 'MDI (Home Assistant)')}${tab('custom', 'Custom')}</div>
      ${pickerTab === 'custom' ? '' : `<input type="search" class="icon-filter" aria-label="${pickerTab === 'mdi' ? 'Search MDI icons' : 'Filter icons'}" placeholder="${pickerTab === 'mdi' ? 'Search MDI, e.g. lightbulb, fan, blinds…  ( / )' : 'Filter icons…  ( / )'}" value="${esc(iconFilter)}" data-filter>`}
      <div class="picker" role="group" aria-label="Icons" aria-describedby="icon-name">
        <div class="icon-grid"><button type="button" data-icon="" class="none ${set.icon ? '' : 'on'}" aria-pressed="${!set.icon}" title="No icon">none</button></div>
        ${pickerHTML(set)}
      </div>
    </section>`;
    el.innerHTML = html;
    // roving focus in the icon grid: one Tab stop (the chosen icon), arrows move inside
    const grid = $$('.picker .icon-grid button', el);
    const on = grid.find((x) => x.classList.contains('on')) || grid[0];
    for (const g of grid) g.tabIndex = g === on ? 0 : -1;
  }
  // remember which collapsed sections are open (toggle does not bubble, so listen while capturing)
  $('#inspector').addEventListener('toggle', (e) => { const d = e.target; if (d.dataset && d.dataset.d) openD[d.dataset.d] = d.open; }, true);
  listArrows($('#inspector'));

  // arrows, Home and End inside the icon grid
  $('#inspector').addEventListener('keydown', (e) => {
    const t = e.target;
    if (!t.matches('.picker .icon-grid button') || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    const all = $$('.picker .icon-grid button', $('#inspector'));
    const i = all.indexOf(t);
    let j = i;
    if (e.key === 'ArrowLeft') j = i - 1;
    else if (e.key === 'ArrowRight') j = i + 1;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = all.length - 1;
    else {
      // the button above or below: nearest horizontally in the next row in that direction
      const r = t.getBoundingClientRect(), dir = e.key === 'ArrowDown' ? 1 : -1;
      let best = null, bestD = Infinity;
      for (const [k, x] of all.entries()) {
        const q = x.getBoundingClientRect();
        if (dir > 0 ? q.top <= r.top + 2 : q.top >= r.top - 2) continue;
        const d = Math.abs(q.top - r.top) * 1000 + Math.abs(q.left - r.left);
        if (d < bestD) { bestD = d; best = k; }
      }
      if (best !== null) j = best;
    }
    if (all[j]) { e.preventDefault(); all.forEach((x) => { x.tabIndex = -1; }); all[j].tabIndex = 0; all[j].focus(); }
  });
  // search box: Down arrow jumps into the results
  $('#inspector').addEventListener('keydown', (e) => {
    if (e.target.dataset.filter === undefined || e.key !== 'ArrowDown') return;
    const first = $$('.picker .icon-grid button', $('#inspector'))[1];
    if (first) { e.preventDefault(); first.focus(); }
  });

  function updateOffsetFields() {
    const l = label(), s = l && selected && l.buttons[selected];
    if (!s) return;
    for (const k of ['dx', 'dy']) {
      $$(`[data-b="${k}"]`).forEach((i) => { i.value = s[k] || 0; });
      const r = $(`[data-reset="${k}"]`);
      if (r) { r.classList.toggle('show', !!s[k]); r.tabIndex = s[k] ? 0 : -1; r.toggleAttribute('aria-hidden', !s[k]); }
    }
  }

  function setIcon(v) {
    const l = label(), dev = l && remoteOf(l), b = dev && dev.buttons.find((x) => x.id === selected);
    if (!b) return;
    const s = btnState(l, selected);
    if (v === (b.icon || null)) delete s.icon; else s.icon = v;
    changed({ inspector: true });
    const info = I.get(v);
    toast(v ? `${b.name}: ${info ? info.name : v}` : `${b.name}: no icon`);
  }

  const inPanel = (e) => e.target.closest && e.target.closest('#inspector, #label-edit');
  document.addEventListener('input', (e) => {
    if (!inPanel(e)) return;
    const t = e.target, l = label();
    if (!l) return;
    if (t.dataset.filter !== undefined) {
      iconFilter = t.value;
      return renderInspector();
    }
    if (t.dataset.k) {
      const k = t.dataset.k;
      if (k === 'remote') return;
      if (k === 'name') { l.name = text(t.value, 80); return changed(); }
      const v = parseFloat(t.value);
      if (Number.isNaN(v)) return;
      l[k] = k === 'scale' ? numOr(v, 100, 10, 400) : numOr(v, I.SW, 0.1, 3);
      $$(`[data-k="${k}"]`).forEach((i) => { if (i !== t) i.value = v; });
      const r = $(`[data-reset="${k}"]`);
      if (r) { r.classList.add('show'); r.tabIndex = 0; r.removeAttribute('aria-hidden'); }
      return changed();
    }
    if (t.dataset.b) {
      const k = t.dataset.b, s = btnState(l, selected);
      if (k === 'mirror') { if (t.checked) s.mirror = true; else delete s.mirror; }
      else if (k === 'cuttable') s.cuttable = t.checked;
      else {
        const LIM = { size: [0.5, 120], dx: [-100, 100], dy: [-100, 100], rotate: [-360, 360], sw: [0.1, 3] }[k];
        const v = parseFloat(t.value);
        if (Number.isNaN(v) || !LIM) return;
        s[k] = numOr(v, 0, LIM[0], LIM[1]);
        $$(`[data-b="${k}"]`).forEach((i) => { if (i !== t) i.value = s[k]; });
      }
      const r = $(`[data-reset="${k}"]`);
      if (r) { r.classList.add('show'); r.tabIndex = 0; r.removeAttribute('aria-hidden'); }
      return changed();
    }
    if (t.dataset.action) {
      const s = btnState(l, selected);
      s.actions = s.actions || {};
      if (t.value.trim()) s.actions[t.dataset.action] = text(t.value, 300); else delete s.actions[t.dataset.action];
      return changed({ stage: false, sidebar: false });
    }
  });
  document.addEventListener('change', (e) => {
    if (!inPanel(e)) return;
    const t = e.target, l = label();
    if (t.dataset.k === 'remote') {
      l.remote = t.value;
      selected = firstButton(l);
      changed({ inspector: true });
    }
  });
  document.addEventListener('click', (e) => {
    if (!inPanel(e)) return;
    const t = e.target.closest('button');
    if (!t) return;
    const l = label();
    if (t.dataset.sel !== undefined) return select(t.dataset.sel);
    if (t.dataset.act === 'edit-label') return openLabelDialog();
    if (t.dataset.act === 'prev-btn' || t.dataset.act === 'next-btn') return cycleButton(t.dataset.act === 'next-btn' ? 1 : -1);
    if (t.dataset.tab) { pickerTab = t.dataset.tab; iconFilter = ''; ensureMdi(); return renderInspector(); }
    if (t.dataset.act === 'upload-icon') return $('#icon-file-input').click();
    if (t.dataset.act === 'paste-icon') return openPasteDialog();
    if (t.dataset.act === 'delete-icon') {
      const s = l.buttons[selected], id = s && s.icon;
      if (!id) return;
      const name = (I.get(id) || {}).name;
      project.icons = project.icons.filter((c) => `custom:${c.id}` !== id);
      for (const x of project.labels) for (const v of Object.values(x.buttons || {})) if (v.icon === id) delete v.icon;
      changed({ inspector: true });
      commitHist();
      const tabBtn = $('#inspector [data-tab="custom"]');
      if (tabBtn) tabBtn.focus();
      return toast(`Deleted the custom icon "${name}"`, { undoable: true });
    }
    if (t.dataset.icon !== undefined) return setIcon(t.dataset.icon || null);
    if (t.dataset.reset !== undefined) {
      const k = t.dataset.reset;
      if (['scale', 'lineWeight'].includes(k)) delete l[k];
      else if (selected && l.buttons[selected]) delete l.buttons[selected][k];
      return changed({ inspector: true });
    }
    if (t.dataset.act === 'reset-btn') {
      const s = l.buttons[selected];
      l.buttons[selected] = s && s.actions ? { actions: s.actions } : {};
      changed({ inspector: true });
      commitHist();
      return toast('Button reset to its default', { undoable: true });
    }
    if (t.dataset.act === 'reset-all') {
      for (const [id, s] of Object.entries(l.buttons)) l.buttons[id] = s.actions ? { actions: s.actions } : {};
      delete l.scale; delete l.lineWeight;
      changed({ inspector: true });
      commitHist();
      return toast('Every button reset to its default (actions kept)', { undoable: true });
    }
  });

  // --- Downloads -------------------------------------------------------------------------

  function download(name, data, type) {
    const url = URL.createObjectURL(new Blob([data], { type }));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast(`Downloaded ${name}`);
  }
  $('#dl-svg').addEventListener('click', () => {
    const l = label();
    download(`${slug(l.name)}-cut.svg`, R.cutSVG(l, remoteOf(l)).svg, 'image/svg+xml');
  });
  $('#dl-stl').addEventListener('click', () => {
    const l = label();
    const mirror = $('#stl-mirror').checked;
    const thickness = numOr($('#stl-h').value, 0.2, 0.05, 10);
    const { buffer } = R.stl(l, remoteOf(l), { thickness, mirror });
    download(`${slug(l.name)}-print${mirror ? '-mirrored' : ''}.stl`, buffer, 'model/stl');
  });
  $('#dl-json').addEventListener('click', () => {
    const l = label();
    download(`${slug(l.name)}.label.json`, JSON.stringify(R.exportLabel(l, remoteOf(l)), null, 2), 'application/json');
  });
  $('#btn-export-project').addEventListener('click', () => {
    const used = new Set(project.labels.map((l) => l.remote));
    // include the built-in remotes the labels use, so the file is complete on its own
    const devs = Object.values(remotes()).filter((d) => used.has(d.id) || project.remotes.includes(d));
    download(`${slug(project.name)}.labels.json`, JSON.stringify({ ...clone(project), remotes: devs }, null, 2), 'application/json');
  });

  // --- Import ----------------------------------------------------------------------------

  $('#btn-import').addEventListener('click', () => $('#file-input').click());
  async function importFiles(files) {
    for (const f of files) {
      if (f.size > 20e6) { toast(`${f.name} is too large to import`, { error: true }); continue; }
      try { if (await importText(await f.text(), f.name)) importDone(); } catch (err) { importFailed(err, f.name); }
    }
  }
  $('#file-input').addEventListener('change', async (e) => { await importFiles([...e.target.files]); e.target.value = ''; });
  const dropBlocked = (e) => !!($('dialog[open]') || (e.target.closest && e.target.closest('textarea, input')));
  document.addEventListener('dragover', (e) => { if (dropBlocked(e)) return; e.preventDefault(); document.body.classList.add('dropping'); });
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
  document.addEventListener('drop', (e) => {
    document.body.classList.remove('dropping');
    if (dropBlocked(e)) return;
    e.preventDefault();
    importFiles([...e.dataTransfer.files]);
  });

  // --- Use with an AI agent ------------------------------------------------------------------
  // The agent reads agents.md and writes a project file; the person pastes or chooses it here.
  // Everything goes through importText, with the same checks as any other file.

  /** Where agents can read the instructions: this site when it is public, else the published one. */
  function publicBase() {
    if (location.protocol === 'https:' && !/^(localhost|127\.|\[::1\])/.test(location.hostname)) return new URL('.', location.href).href;
    const [owner, repo] = (CONFIG.repo || '').split('/');
    return owner && repo ? `https://${owner.toLowerCase()}.github.io/${repo}/` : new URL('.', location.href).href;
  }
  const agentDlg = $('#agent-dialog');
  function openAgent({ importStep = false } = {}) {
    const base = publicBase();
    $('#agent-prompt').value = `Read ${base}agents.md, look at my remotes and their automations in Home Assistant, and make me a label project file to import at ${base}#import.`;
    $('#agent-copy').textContent = 'Copy prompt';
    $('#agent-err').innerHTML = '';
    $('#agent-import-step').hidden = !importStep;
    if (!agentDlg.open) agentDlg.showModal();
    (importStep ? $('#agent-file') : $('#agent-copy')).focus();
  }
  function showImportStep() { $('#agent-import-step').hidden = false; }
  $('#btn-agent').addEventListener('click', () => openAgent());
  $('#agent-copy').addEventListener('click', async () => {
    const t = $('#agent-prompt');
    try { await navigator.clipboard.writeText(t.value); } catch (e) { t.select(); document.execCommand('copy'); }
    $('#agent-copy').textContent = 'Copied ✓';
    showImportStep();
    toast('Prompt copied. Give it to your agent, then import its file below.');
  });
  $('#agent-skip').addEventListener('click', () => { showImportStep(); $('#agent-paste').focus(); });
  $('#agent-file').addEventListener('click', () => $('#file-input').click());
  $('#agent-import').addEventListener('click', () => importPasted($('#agent-paste').value));
  $('#agent-clip').addEventListener('click', async () => {
    let txt;
    try { txt = await navigator.clipboard.readText(); } catch (e) {
      return importFailed(new ImportError(['the browser did not allow reading the clipboard. Paste into the box with ' + (isMac ? '⌘V' : 'Ctrl+V') + ' instead.']), 'clipboard');
    }
    $('#agent-paste').value = txt;
    importPasted(txt);
  });
  async function importPasted(txt) {
    $('#agent-err').innerHTML = '';
    if (!txt.trim()) return importFailed(new ImportError(['nothing to import: paste the project file into the box first.']), 'pasted text');
    // agents often wrap the file in a Markdown code block: take what is inside
    // or put a sentence before or after it: take from the first { to the last }
    const m = txt.match(/```(?:json)?\s*([\s\S]*?)```/);
    let body = m ? m[1] : txt;
    if (!/^\s*[{<]/.test(body) && body.includes('{')) body = body.slice(body.indexOf('{'), body.lastIndexOf('}') + 1);
    try { if (await importText(body, 'pasted text')) importDone(); } catch (err) { importFailed(err, 'pasted text'); }
  }
  /** After a successful import from the agent dialog: close it, keep the message visible. */
  function importDone() {
    if (!agentDlg.open) return;
    agentDlg.close();
    $('#agent-paste').value = '';
    const t = $('#toast');
    if (t.parentNode !== document.body) document.body.appendChild(t);
  }
  function importFailed(err, name) {
    const problems = err.problems || [err.message];
    if (agentDlg.open) {
      showImportStep();
      $('#agent-err').innerHTML = `<li>Could not import ${esc(name)}. ${problems.length > 1 ? `${problems.length} problems` : 'The problem'} (you can give ${problems.length > 1 ? 'these' : 'this'} to your agent):</li>` +
        problems.map((x) => `<li class="problem">${esc(x)}</li>`).join('');
      return;
    }
    toast(`Could not import ${name}: ${err.message}`, { error: true });
  }
  const drop = $('#agent-drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); importFiles([...e.dataTransfer.files]); });
  /** #import in the address opens the dialog on the import area (the link agents.md gives out). */
  function handleHash() {
    if (location.hash !== '#import') return;
    history.replaceState(null, '', location.pathname + location.search);
    openAgent({ importStep: true });
  }
  window.addEventListener('hashchange', handleHash);

  async function importText(txt, name) {
    let data;
    if (/^\s*</.test(txt)) {
      const doc = new DOMParser().parseFromString(txt, 'image/svg+xml');
      const meta = doc.querySelector('metadata#label-maker-layout');
      if (!meta) {
        if (!(await ask(`${name} is not a cut file made by this tool. Add it as a custom icon?`, 'Add as icon'))) return null;
        addCustomIcons([svgToIcon(txt, name.replace(/\.svg$/i, ''))]);
        return true;
      }
      data = JSON.parse(meta.textContent);
    } else {
      try { data = JSON.parse(txt); } catch (e) { throw new ImportError([`not valid JSON (${e.message}). Give the file exactly as the agent wrote it, without other text around it.`]); }
    }
    if (!data || typeof data !== 'object') throw new Error('not a label, project or remote file');
    if (data.format === 'label-maker-project' || Array.isArray(data.labels)) return importProject(data);
    if (data.format === 'label-maker-layout') return importLayout(data);
    if (data.format === 'label-maker-remote' || data.format === 'label-maker-device' || (data.body && data.buttons)) return importRemote(data);
    throw new Error('not a label, project or remote file');
  }

  /** Keep a remote that came with an imported file, unless the library already has the same one. */
  function adoptRemote(raw) {
    if (!raw) return null;
    const { remote, errors } = D.validate(raw, { knownIcon });
    if (errors.length) throw new Error(`remote "${text(raw.name || raw.id, 60)}": ${errors[0]}`);
    const known = remotes()[remote.id];
    if (!known || JSON.stringify(known) !== JSON.stringify(remote)) project.remotes = project.remotes.filter((d) => d.id !== remote.id).concat(remote);
    return remote;
  }
  function adoptIcons(list) {
    for (const c of (Array.isArray(list) ? list : []).map(normaliseIcon).filter(Boolean)) {
      project.icons = project.icons.filter((x) => x.id !== c.id).concat(c);
    }
    I.setCustom(project.icons);
  }
  function importLayout(data) {
    adoptRemote(data.remoteDef || data.deviceDef);
    adoptIcons(data.customIcons);
    const lab = normaliseLabel({ ...data, id: uid() });
    project.labels.push(lab);
    current = lab.id; selected = firstButton(lab);
    changed({ inspector: true });
    toast(`Imported "${lab.name}"`, { undoable: true });
    return true;
  }
  /** An import that was refused, with every problem in words that can be handed back to whoever made the file. */
  class ImportError extends Error {
    constructor(problems) {
      super(problems.length === 1 ? problems[0] : `${problems.length} problems in the file. First: ${problems[0]}`);
      this.problems = problems;
    }
  }
  async function importProject(data, quiet) {
    // check first, and say exactly what is wrong: an AI agent's file may have no other checker
    const usesMdiIcons = JSON.stringify(data.labels || []).includes('"mdi:');
    if (usesMdiIcons && !I.mdiReady()) { try { await I.loadMdi(); } catch (e) { /* offline: check MDI names later */ } }
    const check = D.checkProject(data, { remotes: remotes(), knownIcon });
    if (check.errors.length) throw new ImportError(check.errors);
    const p = normaliseProject(data);
    let replace = true;
    if (project.labels.length && !quiet) {
      const choice = await ask(`Import "${p.name}" (${p.labels.length} labels). Replace the current project (${project.labels.length} labels) or add the labels to it?`, 'Replace', 'Add to current', { focus: 'other' });
      if (choice === null) return null;
      replace = choice;
    }
    commitHist();
    if (replace) project = { ...emptyProject(), name: p.name };
    for (const d of p.remotes) adoptRemote(d);
    adoptIcons(p.icons);
    const first = project.labels.length;
    project.labels.push(...p.labels.map((l) => ({ ...l, id: uid() })));
    current = project.labels[first] ? project.labels[first].id : (project.labels[0] || {}).id || null;
    selected = firstButton(label());
    changed({ inspector: true });
    commitHist();
    const w = check.warnings;
    toast(`Imported "${p.name}"${w.length ? `. Ignored: ${w[0]}${w.length > 1 ? ` (and ${w.length - 1} more)` : ''}` : ''}`, { undoable: !quiet || hpos > 0 });
    return true;
  }
  function importRemote(dev) {
    const d = adoptRemote(dev);
    changed({ inspector: true });
    toast(`Added the remote "${d.name}" to the library`, { undoable: true });
  }

  /** A yes/no(/other) question in a dialog. Resolves true, false (second choice) or null (cancel). */
  function ask(question, yes = 'OK', other = null, { focus = 'yes' } = {}) {
    return new Promise((resolve) => {
      const dlg = $('#ask-dialog');
      $('#ask-text').textContent = question;
      $('#ask-yes').textContent = yes;
      $('#ask-other').textContent = other || '';
      $('#ask-other').hidden = !other;
      const done = (v) => { dlg.close(); resolve(v); };
      $('#ask-yes').onclick = () => done(true);
      $('#ask-other').onclick = () => done(false);
      dlg.onclose = () => resolve(null);    // Esc or Cancel (no effect after an answer)
      dlg.showModal();
      $(focus === 'other' && other ? '#ask-other' : '#ask-yes').focus();
    });
  }

  // --- Dialogs ---------------------------------------------------------------------------
  // Close and Cancel are plain buttons (not submit buttons), so Enter in a field never closes a
  // dialog by accident; Enter in the paste dialog adds the icon.
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-close]');
    if (b) requestClose(b.closest('dialog'));
  });
  for (const f of $$('dialog form')) f.addEventListener('submit', (e) => {
    e.preventDefault();
    if (f.closest('#paste-dialog')) $('#paste-add').click();
  });
  function requestClose(dlg) {
    if (dlg.id === 'remote-dialog') return closeRemoteEditor();
    dlg.close();
  }
  $('#remote-dialog').addEventListener('cancel', (e) => { e.preventDefault(); closeRemoteEditor(); });

  // --- Remote editor ---------------------------------------------------------------------

  let editing = null, editingResult = null, editSel = null, editOrigText = '', editOrigId = null, jsonValid = true, warnedJson = false;
  const devPrev = $('#remote-preview');
  function openRemoteEditor(dev) {
    const isCustom = project.remotes.some((d) => d.id === dev.id);
    editing = clone(dev);
    editSel = null;
    $('#remote-dialog-title').textContent = isCustom ? `Edit remote: ${dev.name}` : BUILTIN[dev.id] ? `Your version of: ${dev.name}` : 'New remote';
    $('#remote-json').value = JSON.stringify(editing, null, 2);
    editOrigText = $('#remote-json').value;
    editOrigId = isCustom ? dev.id : null;
    jsonValid = true;
    renderRemotePreview();
    $('#remote-dialog').showModal();
    $('#remote-json').focus();
    $('#remote-json').setSelectionRange(0, 0);
  }
  async function closeRemoteEditor() {
    if ($('#remote-json').value !== editOrigText && !(await ask('Discard your changes to this remote?', 'Discard'))) return;
    $('#remote-dialog').close();
  }
  /** MDI names can only be checked once the MDI set is loaded; load it when a remote uses one. */
  function mdiForRemote() {
    if (I.mdiReady() || !/"mdi:/.test($('#remote-json').value)) return null;
    return I.loadMdi().then(() => renderRemotePreview()).catch(() => {});
  }
  function renderRemotePreview() {
    mdiForRemote();
    editingResult = D.validate(editing, { knownIcon });
    if (!I.mdiReady() && /"mdi:/.test($('#remote-json').value)) editingResult.warnings.unshift('checking the MDI icon names…');
    const { remote, errors, warnings } = editingResult;
    $('#remote-err').innerHTML = errors.map((x) => `<li class="e">${esc(x)}</li>`).join('') + warnings.map((x) => `<li class="w">${esc(x)}</li>`).join('');
    $('#remote-save').disabled = $('#remote-export').disabled = $('#remote-propose').disabled = !!errors.length;
    if (!remote) return;
    keepFocus(devPrev, () => {
      devPrev.innerHTML = R.mockSVG({ buttons: {} }, remote, { hotspots: true, pad: 6, noBg: true, selected: editSel });
      for (const h of $$('.lm-hot', devPrev)) {
        h.setAttribute('tabindex', '0');
        h.setAttribute('role', 'button');
        h.setAttribute('aria-label', `Button ${h.dataset.button}: arrow keys move it`);
      }
    });
  }
  $('#remote-json').addEventListener('input', () => {
    warnedJson = false;
    try { editing = JSON.parse($('#remote-json').value); jsonValid = true; } catch (err) {
      jsonValid = false;
      $('#remote-err').innerHTML = `<li class="e">JSON: ${esc(err.message)}</li>`;
      $('#remote-save').disabled = $('#remote-export').disabled = $('#remote-propose').disabled = true;
      return;
    }
    renderRemotePreview();
  });
  // Tab in the JSON editor indents instead of leaving it; Esc then Tab leaves (Esc closes the dialog
  // only when pressed twice).
  let escOnce = false;
  $('#remote-json').addEventListener('keydown', (e) => {
    const ta = e.target;
    if (e.key === 'Escape' && !escOnce) { escOnce = true; e.preventDefault(); toast('Tab now leaves the editor; Esc again closes the dialog'); return; }
    if (e.key === 'Tab' && !escOnce && !e.shiftKey) {
      e.preventDefault();
      const { selectionStart: a, selectionEnd: b } = ta;
      ta.setRangeText('  ', a, b, 'end');
      ta.dispatchEvent(new Event('input'));
      return;
    }
    if (e.key !== 'Escape') escOnce = escOnce && e.key === 'Tab';
  });
  $('#remote-json').addEventListener('blur', () => { escOnce = false; });
  function moveEditButton(id, x, y) {
    if (!jsonValid) {   // rewriting the text from the last valid version would throw away what was typed
      if (!warnedJson) toast('Fix the JSON first: moving a button now would overwrite what you typed', { error: true });
      warnedJson = true;
      return;
    }
    const b = (editing.buttons || []).find((q) => String(q.id) === id);
    if (!b) return;
    b.x = round(x); b.y = round(y);
    $('#remote-json').value = JSON.stringify(editing, null, 2);
    renderRemotePreview();
  }
  dragHotspots(devPrev, {
    onSelect(id) { editSel = id; },
    onMove(id, dx, dy, init) {
      const b = (editing.buttons || []).find((q) => String(q.id) === id);
      if (!init) return { x: +b.x || 0, y: +b.y || 0 };
      moveEditButton(id, init.x + dx, init.y + dy);
    },
  });
  devPrev.addEventListener('keydown', (e) => {
    const h = e.target.closest('.lm-hot');
    if (!h || !e.key.startsWith('Arrow')) return;
    e.preventDefault();
    const b = (editing.buttons || []).find((q) => String(q.id) === h.dataset.button);
    const step = e.shiftKey ? 1 : 0.1;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    editSel = h.dataset.button;
    moveEditButton(h.dataset.button, (+b.x || 0) + d[0], (+b.y || 0) + d[1]);
  });
  $('#remote-save').addEventListener('click', () => {
    if (!editingResult || editingResult.errors.length) return;
    const dev = editingResult.remote;
    project.remotes = project.remotes.filter((d) => d.id !== dev.id).concat(dev);
    let moved = 0;
    if (editOrigId && editOrigId !== dev.id) {
      // the id was changed: this is the same remote under a new id, so take its labels along
      project.remotes = project.remotes.filter((d) => d.id !== editOrigId);
      for (const l of project.labels) if (l.remote === editOrigId) { l.remote = dev.id; moved++; }
    }
    $('#remote-dialog').close();
    changed({ inspector: true });
    toast(`Saved "${dev.name}" to your library${moved ? ` (${moved} label${moved === 1 ? '' : 's'} moved to the new id)` : ''}`, { undoable: true });
  });
  $('#remote-export').addEventListener('click', () => {
    if (!editingResult || editingResult.errors.length) return;
    download(`${editingResult.remote.id}.json`, `${JSON.stringify(editingResult.remote, null, 2)}\n`, 'application/json');
  });
  // Opens GitHub's "new file" page in the remotes folder with the JSON filled in. GitHub forks the
  // repository for people without write access and offers to open a pull request.
  $('#remote-propose').addEventListener('click', async () => {
    if (!CONFIG.repo) return;
    if (!jsonValid) return toast('Fix the JSON first', { error: true });
    if (/"mdi:/.test($('#remote-json').value) && !I.mdiReady()) {
      try { await I.loadMdi(); } catch (err) { return toast(err.message, { error: true }); }
    }
    renderRemotePreview();
    if (!editingResult || editingResult.errors.length) return toast('Fix the errors under the editor first', { error: true });
    const dev = editingResult.remote;
    const existing = BUILTIN[dev.id];
    if (existing && JSON.stringify(existing) === JSON.stringify(dev)) return toast('This remote is already in the library, unchanged.');
    const missing = [];
    if (/^my-remote-/.test(dev.id)) missing.push('a real "id" (brand and model, e.g. "aqara-wxkg11lm")');
    if (dev.name === 'My remote') missing.push('a "name"');
    if (!dev.brand) missing.push('"brand"');
    if (!dev.source) missing.push('"source" (how you measured it)');
    if (missing.length) return toast(`Before proposing, fill in ${missing.join(', ')}.`, { error: true });
    const json = `${JSON.stringify(dev, null, 2)}\n`;
    const repo = `https://github.com/${CONFIG.repo}`, branch = encodeURIComponent(CONFIG.branch || 'main');
    const file = encodeURIComponent(`${dev.id}.json`);
    let url = `${repo}/new/${branch}/remotes?filename=${file}&value=${encodeURIComponent(json)}`;
    // GitHub can fill in a new file from a link, but not an edit of an existing one, and links have a length limit
    const paste = !!existing || url.length > 7500;
    if (existing) url = `${repo}/edit/${branch}/remotes/${file}`;
    else if (paste) url = `${repo}/new/${branch}/remotes?filename=${file}`;
    const msg = (existing ? `This changes the existing remote "${dev.id}". The JSON is downloaded now; on GitHub, replace the file's contents with it and describe what you changed. `
      : paste ? 'This remote is too large to pass in a link: the JSON is downloaded now; paste it into the file GitHub opens. ' : '') +
      'GitHub opens in a new tab. You need a (free) GitHub account; GitHub copies the project to your account and then offers to open a pull request.';
    if (!(await ask(msg, 'Open GitHub'))) return;
    if (paste) download(`${dev.id}.json`, json, 'application/json');
    window.open(url, '_blank', 'noopener');
  });
  $('#btn-new-remote').addEventListener('click', () => openRemoteEditor({
    format: 'label-maker-remote', version: 1, id: `my-remote-${Date.now().toString(36)}`, name: 'My remote',
    brand: '', model: '', source: '', notes: '',
    body: { shape: 'roundrect', w: 60, h: 60, r: 8 },
    decor: [{ type: 'line', x1: -30, y1: 0, x2: 30, y2: 0, style: 'seam' }],
    ticks: [{ angle: 0 }, { angle: 90 }, { angle: 180 }, { angle: 270 }],
    gestures: ['press', 'hold'],
    buttons: [
      { id: 'top', name: 'Top', x: 0, y: -15, size: 8, icon: null },
      { id: 'bottom', name: 'Bottom', x: 0, y: 15, size: 8, icon: null },
    ],
  }));
  if (!CONFIG.repo) $('#remote-propose').hidden = true;

  // --- Cheatsheet --------------------------------------------------------------------------

  function cheatHTML() {
    const which = $('input[name="cs-which"]:checked').value;
    const scale = parseFloat($('#cs-scale').value);
    const labels = which === 'current' && label() ? [label()] : project.labels;
    const cards = labels.filter(remoteOf).map((l) => R.cheatsheetCard(l, remoteOf(l), { scale })).join('');
    return `<div class="cs-sheet${scale >= 0.8 ? ' cs-wide' : ''}">${cards || '<p>No labels.</p>'}</div>`;
  }
  const renderCheat = () => { $('#cheat-preview').innerHTML = cheatHTML(); };
  $('#btn-cheatsheet').addEventListener('click', () => { renderCheat(); $('#cheat-dialog').showModal(); });
  $$('#cheat-dialog input, #cheat-dialog select').forEach((i) => i.addEventListener('change', renderCheat));
  $('#cheat-print').addEventListener('click', () => {
    $('#print-area').innerHTML = cheatHTML();
    $('#cheat-dialog').close();
    window.print();
  });
  window.addEventListener('afterprint', () => { $('#print-area').innerHTML = ''; });

  $('#btn-help').addEventListener('click', () => $('#help-dialog').showModal());
  $('#kbd-mod').textContent = isMac ? '⌘' : 'Ctrl';

  // --- Icon sources: MDI and custom --------------------------------------------------------

  const usesMdi = () => project.labels.some((l) => Object.values(l.buttons || {}).some((b) => b.icon && b.icon.startsWith('mdi:')));
  function ensureMdi() {
    if (I.mdiReady() || !(usesMdi() || pickerTab === 'mdi')) return;
    I.loadMdi().then(() => renderAll()).catch((err) => toast(err.message, { error: true }));
  }

  function pickerHTML(set) {
    const btn = (id, title) => `<button type="button" data-icon="${esc(id)}" aria-label="${esc(title)}" title="${esc(title)}" aria-pressed="${set.icon === id}" class="${set.icon === id ? 'on' : ''}">${R.iconSVG(id, { sw: set.sw })}</button>`;
    if (pickerTab === 'mdi') {
      if (!I.mdiReady()) { ensureMdi(); return '<p class="hint" role="status">Loading the MDI icons (about 3 MB, once)…</p>'; }
      const names = I.searchMdi(iconFilter);
      const head = iconFilter.trim() ? `${names.length >= 150 ? 'First 150 matches' : `${names.length} match${names.length === 1 ? '' : 'es'}`}` : 'Common picks; search for more';
      return `<div class="icon-cat" role="status">${head} · MDI ${esc(I.mdiVersion)}, same names as in Home Assistant</div>` +
        `<div class="icon-grid">${names.map((n) => btn(`mdi:${n}`, `mdi:${n}`)).join('')}</div>`;
    }
    if (pickerTab === 'custom') {
      const list = I.customList();
      const sel = set.icon && set.icon.startsWith('custom:') ? set.icon : null;
      return `<div class="icon-cat">Your icons, kept in this project</div>` +
        (list.length ? `<div class="icon-grid">${list.map((c) => btn(`custom:${c.id}`, c.name)).join('')}</div>` : '<p class="hint">None yet.</p>') +
        `<div class="row-btns"><button type="button" data-act="upload-icon">Upload SVG…</button><button type="button" data-act="paste-icon">Paste SVG or path…</button>` +
        (sel ? '<button type="button" data-act="delete-icon">Delete selected</button>' : '') + '</div>' +
        '<p class="hint">Filled shapes and strokes are both turned into outlines (so line icons from Lucide, Tabler or Feather work); white shapes cut holes. Text must be converted to paths first. You can also drop an SVG file anywhere on the page.</p>';
    }
    const q = iconFilter.trim().toLowerCase();
    const cats = {};
    for (const ic of I.ICONS) {
      if (q && !(`${ic.name} ${ic.id} ${ic.cat}`.toLowerCase().includes(q))) continue;
      (cats[ic.cat] = cats[ic.cat] || []).push(ic);
    }
    const out = Object.entries(cats).map(([cat, list]) => `<div class="icon-cat">${esc(cat)}</div><div class="icon-grid">${list.map((ic) => btn(ic.id, ic.name)).join('')}</div>`).join('');
    return out || '<p class="hint" role="status">No built-in icon matches. Try the MDI tab.</p>';
  }

  /** Normalise a shape to a 100-unit box and keep it as filled path data. */
  function shapeToIcon(g, name) {
    if (!g.length) throw new Error('no filled or stroked shapes found');
    const [x0, y0, x1, y1] = G.bounds(g);
    const k = 100 / Math.max(x1 - x0, y1 - y0);
    const d = G.pathD(G.scale(G.translate(g, -x0, -y0), k)).replace(/(\.\d*?)0+(?=[ ,]|$)/g, '$1').replace(/\.(?=[ ,]|$)/g, '');
    return { id: uid().replace(/-/g, '').slice(0, 10), name: text(name, 60) || 'Custom icon', d };
  }

  /** Remove everything from an uploaded SVG that could run code, load something or is not a shape:
   * scripts, event handlers, links to other files, embedded HTML and images. */
  function sanitiseSvg(svg) {
    for (const el of svg.querySelectorAll('script, foreignObject, image, iframe, object, embed, audio, video, animate, animateMotion, animateTransform, set, a, style[src], link')) el.remove();
    for (const el of [svg, ...svg.querySelectorAll('*')]) {
      for (const attr of [...el.attributes]) {
        const n = (attr.localName || attr.name).toLowerCase(), v = attr.value.trim().toLowerCase();
        if (n.startsWith('on')) el.removeAttribute(attr.name);
        else if ((n === 'href' || n === 'src') && !v.startsWith('#')) el.removeAttribute(attr.name);
        else if (/url\(\s*['"]?(?!#)/.test(v) || v.includes('javascript:')) el.removeAttribute(attr.name);
      }
    }
    for (const st of svg.querySelectorAll('style')) st.textContent = st.textContent.replace(/@import[^;]*;?/gi, '').replace(/url\([^)]*\)/gi, 'none');
  }

  /** An uploaded SVG as a custom icon. Uses the browser to resolve styles and transforms. */
  function svgToIcon(txt, name) {
    const doc = new DOMParser().parseFromString(txt, 'image/svg+xml');
    const src = doc.documentElement;
    if (src.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error('not a valid SVG file');
    sanitiseSvg(src);
    const host = document.createElement('div');
    // off screen, not hidden: "hidden" is inherited and would skip every shape
    host.style.cssText = 'position:absolute;left:-10000px;top:0;width:400px;height:400px;pointer-events:none';
    host.setAttribute('aria-hidden', 'true');
    const svg = document.importNode(src, true);
    svg.setAttribute('width', '400'); svg.setAttribute('height', '400');
    host.appendChild(svg);
    document.body.appendChild(host);
    try {
      const bb = svg.getBBox();
      const tol = Math.max(bb.width, bb.height, 1) / 1500;
      let g = [];
      const light = (c) => { const m = c.match(/\d+(\.\d+)?/g); return m && m.length >= 3 && 0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2] > 200; };
      for (const el of svg.querySelectorAll('path, circle, ellipse, rect, polygon, polyline, line')) {
        if (el.closest('defs, clipPath, mask, symbol, pattern, marker')) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
        const d = elementPath(el);
        if (!d) continue;
        const m = el.getCTM();
        const tf = (pts) => pts.map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
        const subs = G.parsePath(d, tol).map((sp) => ({ ...sp, pts: tf(sp.pts) }));
        const tag = el.nodeName.toLowerCase();
        const paint = (shape, colour) => { g = light(colour) ? G.diff(g, shape) : G.union(g, shape); };
        if (cs.fill !== 'none' && tag !== 'line' && parseFloat(cs.fillOpacity) !== 0) {
          paint(G.fill(subs.filter((sp) => sp.pts.length >= 3).map((sp) => sp.pts), cs.fillRule === 'evenodd'), cs.fill);
        }
        const sw = parseFloat(cs.strokeWidth) * Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
        if (cs.stroke !== 'none' && sw > 0 && parseFloat(cs.strokeOpacity) !== 0) {
          const cap = cs.strokeLinecap === 'round' ? 'round' : cs.strokeLinecap === 'square' ? 'square' : 'flat';
          const join = cs.strokeLinejoin === 'round' ? 'round' : cs.strokeLinejoin === 'bevel' ? 'square' : 'miter';
          paint(G.union(...subs.map((sp) => G.strokePath(sp.pts, sw, { closed: sp.closed, cap, join }))), cs.stroke);
        }
      }
      return shapeToIcon(g, name);
    } finally {
      host.remove();
    }
  }

  function elementPath(el) {
    const n = (a) => parseFloat(el.getAttribute(a)) || 0;
    switch (el.nodeName.toLowerCase()) {
      case 'path': return el.getAttribute('d');
      case 'circle': { const cx = n('cx'), cy = n('cy'), r = n('r'); return r > 0 ? `M${cx - r},${cy}A${r},${r} 0 1,0 ${cx + r},${cy}A${r},${r} 0 1,0 ${cx - r},${cy}Z` : null; }
      case 'ellipse': { const cx = n('cx'), cy = n('cy'), rx = n('rx'), ry = n('ry'); return rx > 0 && ry > 0 ? `M${cx - rx},${cy}A${rx},${ry} 0 1,0 ${cx + rx},${cy}A${rx},${ry} 0 1,0 ${cx - rx},${cy}Z` : null; }
      case 'rect': {
        const x = n('x'), y = n('y'), w = n('width'), h = n('height');
        if (!(w > 0 && h > 0)) return null;
        let rx = el.hasAttribute('rx') ? n('rx') : n('ry'), ry = el.hasAttribute('ry') ? n('ry') : rx;
        rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
        if (!rx || !ry) return `M${x},${y}H${x + w}V${y + h}H${x}Z`;
        return `M${x + rx},${y}H${x + w - rx}A${rx},${ry} 0 0,1 ${x + w},${y + ry}V${y + h - ry}A${rx},${ry} 0 0,1 ${x + w - rx},${y + h}` +
          `H${x + rx}A${rx},${ry} 0 0,1 ${x},${y + h - ry}V${y + ry}A${rx},${ry} 0 0,1 ${x + rx},${y}Z`;
      }
      case 'polygon': case 'polyline': {
        const pts = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number);
        if (pts.length < 4) return null;
        let d = `M${pts[0]},${pts[1]}`;
        for (let i = 2; i + 1 < pts.length; i += 2) d += `L${pts[i]},${pts[i + 1]}`;
        return el.nodeName.toLowerCase() === 'polygon' ? `${d}Z` : d;
      }
      case 'line': return `M${n('x1')},${n('y1')}L${n('x2')},${n('y2')}`;
      default: return null;
    }
  }

  /** Add custom icons to the project and put the last one on the selected button. */
  function addCustomIcons(icons) {
    adoptIcons(icons);
    const l = label();
    if (l && selected && icons.length) btnState(l, selected).icon = `custom:${icons[icons.length - 1].id}`;
    pickerTab = 'custom';
    changed({ inspector: true });
    toast(icons.length === 1 ? `Added the custom icon "${icons[0].name}"` : `Added ${icons.length} custom icons`, { undoable: true });
  }

  $('#icon-file-input').addEventListener('change', async (e) => {
    const added = [];
    for (const f of e.target.files) {
      try { added.push(svgToIcon(await f.text(), f.name.replace(/\.svg$/i, ''))); } catch (err) { toast(`Could not use ${f.name}: ${err.message}`, { error: true }); }
    }
    e.target.value = '';
    if (added.length) addCustomIcons(added);
  });

  function openPasteDialog() {
    $('#paste-text').value = '';
    $('#paste-name').value = '';
    $('#paste-err').textContent = '';
    $('#paste-dialog').showModal();
    $('#paste-text').focus();
  }
  $('#paste-add').addEventListener('click', () => {
    const d = $('#paste-text').value.trim(), name = $('#paste-name').value.trim() || 'Custom icon';
    if (!d) { $('#paste-err').textContent = 'Paste an SVG or path data first.'; return; }
    try {
      let icon;
      if (/<svg/i.test(d)) icon = svgToIcon(d, name);
      else {
        const [x0, y0, x1, y1] = G.bounds(G.fromPathD(d, 0.05));
        icon = shapeToIcon(G.fromPathD(d, Math.max(x1 - x0, y1 - y0, 1) / 1500), name);
      }
      $('#paste-dialog').close();
      addCustomIcons([icon]);
    } catch (err) { $('#paste-err').textContent = `Could not use that: ${err.message}`; }
  });

  // --- Start -----------------------------------------------------------------------------
  I.setCustom(project.icons);
  ensureMdi();
  renderAll();
  updateUndoButtons();
  handleHash();
  window.LM.app = { get project() { return project; }, importText, svgToIcon, addCustomIcons, normaliseLabel, sanitiseSvg };
})();
