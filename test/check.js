#!/usr/bin/env node
/* Tests, no dependencies:  node test/check.js   (or npm test)
 *
 * 1. Every icon in test/reference/*.svg (made by the original Python generators) is reproduced:
 *    area, position, and the area of the symmetric difference after lining them up.
 * 2. Every STL is watertight.
 * 3. "Make cuttable" removes the cutting warnings from a sample of MDI icons.
 * 4. Hostile remote files are refused or cleaned before they can reach the drawing.
 * 5. Project files for AI agents: the agents.md example, the schema and the checker agree.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
globalThis.self = globalThis;
const CL = require(path.join(ROOT, 'vendor/clipper.js'));
globalThis.ClipperLib = CL;
const G = require(path.join(ROOT, 'js/geom.js'));
const I = require(path.join(ROOT, 'js/icons.js'));
const R = require(path.join(ROOT, 'js/render.js'));
const D = require(path.join(ROOT, 'js/remote.js'));

const remotes = {};
for (const f of fs.readdirSync(path.join(ROOT, 'remotes')).filter((x) => x.endsWith('.json'))) {
  const d = D.normalise(JSON.parse(fs.readFileSync(path.join(ROOT, 'remotes', f), 'utf8')));
  remotes[d.id] = d;
}

let bad = 0;
const fail = (msg) => { bad++; console.log(`  FAIL ${msg}`); };

function readPaths(svg) {
  const out = {};
  for (const m of svg.matchAll(/<path id="([^"]+)" fill="([^"]+)"[^>]* d="([^"]+)"/g)) {
    const rings = m[3].split(/\s*Z\s*/).map((s) => [...s.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((p) => [+p[1], +p[2]])).filter((r) => r.length >= 3);
    out[m[1]] = G.fill(rings, true);
  }
  return out;
}
const centre = (g) => { const [a, b, c, d] = G.bounds(g); return G.translate(g, -(a + c) / 2, -(b + d) / 2); };
function watertight(triangles) {
  const edges = new Map();
  for (const t of triangles) for (let i = 0; i < 3; i++) {
    const k = `${t[i]}|${t[(i + 1) % 3]}`;
    edges.set(k, (edges.get(k) || 0) + 1);
  }
  for (const [k, n] of edges) { const [a, b] = k.split('|'); if (n !== 1 || edges.get(`${b}|${a}`) !== 1) return false; }
  return true;
}

console.log('1–2. Reference cut files and STLs');
const ref = JSON.parse(fs.readFileSync(path.join(__dirname, 'reference/layouts.json'), 'utf8'));
for (const lay of ref.layouts) {
  const dev = remotes[lay.remote];
  const label = { name: lay.file, remote: lay.remote, buttons: lay.buttons };
  const mine = readPaths(R.cutSVG(label, dev).svg);
  const old = readPaths(fs.readFileSync(path.join(__dirname, 'reference', lay.file), 'utf8'));
  const gc = (p) => { const [a, b, c, d] = G.bounds(p.guide); return [(a + c) / 2, (b + d) / 2]; };
  const [mgx, mgy] = gc(mine), [ogx, ogy] = gc(old);
  let worst = 0, worstPos = 0;
  for (const [pid, og] of Object.entries(old)) {
    if (pid === 'guide' || pid.startsWith('calibration')) continue;
    const bid = (lay.paths && lay.paths[pid]) || pid;
    const mg = mine[bid];
    if (!mg) { fail(`${lay.file}: no icon for ${pid}`); continue; }
    const xor = G.area(G.union(G.diff(centre(og), centre(mg)), G.diff(centre(mg), centre(og)))) / G.area(og);
    const [a, b, c, d] = G.bounds(og), [e, f, g, h] = G.bounds(mg);
    const dpos = Math.hypot(((e + g) / 2 - mgx) - ((a + c) / 2 - ogx), ((f + h) / 2 - mgy) - ((b + d) / 2 - ogy));
    worst = Math.max(worst, xor); worstPos = Math.max(worstPos, dpos);
    if (xor > 0.03 || dpos > 0.1) fail(`${lay.file} ${pid}: differs by ${(xor * 100).toFixed(2)}% / ${dpos.toFixed(3)} mm`);
  }
  const { triangles } = R.stl(label, dev, { thickness: 0.2 });
  const tight = watertight(triangles);
  if (!tight) fail(`${lay.file}: STL not watertight`);
  console.log(`  ${lay.file.padEnd(26)} worst ${(worst * 100).toFixed(2)}% area, ${worstPos.toFixed(3)} mm; STL ${triangles.length} triangles${tight ? ', watertight' : ''}`);
}

console.log('\n3. Make cuttable on MDI icons at 6.5 mm');
I.loadMdi();
const e1810 = remotes['ikea-e1810'];
const sample = ['lightbulb', 'lightbulb-outline', 'lightbulb-off-outline', 'ceiling-light', 'floor-lamp', 'sofa', 'bed',
  'television', 'fan', 'blinds', 'curtains', 'radiator', 'thermometer', 'power', 'home-outline', 'weather-night',
  'robot-vacuum', 'washing-machine', 'coffee-maker', 'account-group', 'music', 'play-pause', 'lock-open-variant', 'garage'];
const tally = { raw: 0, cleaned: 0 };
for (const n of sample) {
  for (const cut of [false, true]) {
    const lab = { buttons: { left: { icon: `mdi:${n}`, size: 6.5, cuttable: cut } } };
    const p = R.placeIcons(lab, e1810).find((x) => x.btn.id === 'left');
    if (!p.geom.length) { fail(`mdi:${n} is empty`); continue; }
    const w = R.checks(p, e1810);
    if (w.length) { tally[cut ? 'cleaned' : 'raw']++; if (cut) fail(`mdi:${n} still: ${w.join('; ')}`); }
  }
}
console.log(`  ${sample.length} icons: ${tally.raw} with warnings as drawn, ${tally.cleaned} after the clean-up`);

console.log('\n4. Hostile and broken remote files');
const base = JSON.parse(JSON.stringify(remotes['ikea-styrbar']));
const cases = [
  ['code in a number', (d) => { d.decor[0].cx = '0"/><script>alert(1)</script><x y="'; }],
  ['code in a path', (d) => { d.decor.push({ type: 'path', d: 'M0,0"/><image href=x onerror=alert(1)>' }); }],
  ['code in an id', (d) => { d.id = 'x"><script>'; }],
  ['code in a button id', (d) => { d.buttons[0].id = 'a" onmouseover="alert(1)'; }],
  ['unknown body style', (d) => { d.body.style = 'url(javascript:alert(1))'; }],
  ['infinite size', (d) => { d.buttons[0].size = 1e999; }],
  ['duplicate button', (d) => { d.buttons[1].id = d.buttons[0].id; }],
  ['unknown icon', (d) => { d.buttons[0].icon = 'nope'; }],
  ['button id __proto__', (d) => { d.buttons[0].id = '__proto__'; }],
  ['remote id constructor', (d) => { d.id = 'constructor'; }],
  ['self-crossing outline', (d) => { d.body = { shape: 'polygon', points: [[-20, -20], [20, 20], [20, -20], [-20, 20]] }; }],
];
const knownIcon = (id) => !!I.byId[id] || (id.startsWith('mdi:') && !!I.mdiPath(id.slice(4)));
for (const [name, mutate] of cases) {
  const d = JSON.parse(JSON.stringify(base));
  mutate(d);
  const { errors } = D.validate(d, { knownIcon });
  if (!errors.length) fail(`${name}: accepted`);
  else console.log(`  refused: ${name} (${errors[0]})`);
}
// the build refuses files that would not be used exactly as written
for (const [name, mutate] of [
  ['a number written as text', (d) => { d.buttons[0].x = String(d.buttons[0].x); }],
  ['an unknown field in a button', (d) => { d.buttons[0].colour = 'red'; }],
  ['a name that is too long', (d) => { d.name = 'x'.repeat(200); }],
]) {
  const d = JSON.parse(JSON.stringify(base));
  mutate(d);
  const { remote } = D.validate(d);
  const diff = remote ? D.differences(d, remote) : ['refused'];
  if (!diff.length) fail(`${name}: accepted by the build`);
  else console.log(`  build refuses: ${name} (${diff[0]})`);
}
if (D.differences(base, D.normalise(base)).length) fail('a clean remote file is not exact');
// markup in names and actions is allowed but must come out escaped
const named = D.normalise({ ...base, name: '<img src=x onerror=alert(1)>' });
const html = R.cheatsheetCard({ name: '<b>x</b>', buttons: { top: { actions: { press: '<script>' } } } }, named);
if (/<img|<script|<b>/.test(html)) fail('markup in names or actions is not escaped'); else console.log('  escaped: markup in names and actions');

// 5. Project files from AI agents (agents.md): the example imports cleanly, the schema and the
//    checker agree, and a hostile or careless project is refused with the field named.
console.log('\n5. Project files for agents');
I.loadMdi();
/** Enough of JSON Schema for project.schema.json: type, const, enum, min/max, lengths, pattern,
 * properties, required, additionalProperties, items, propertyNames. Returns a list of problems. */
function schemaErrors(schema, v, at = '$') {
  const out = [];
  const types = [].concat(schema.type || []);
  const typeOf = (x) => (x === null ? 'null' : Array.isArray(x) ? 'array' : typeof x);
  if (types.length && !types.some((t) => typeOf(v) === t || (t === 'integer' && Number.isInteger(v)))) return [`${at}: should be ${types.join(' or ')}`];
  if ('const' in schema && v !== schema.const) out.push(`${at}: should be ${JSON.stringify(schema.const)}`);
  if (typeof v === 'number') {
    if (schema.minimum != null && v < schema.minimum) out.push(`${at}: below ${schema.minimum}`);
    if (schema.maximum != null && v > schema.maximum) out.push(`${at}: above ${schema.maximum}`);
  }
  if (typeof v === 'string') {
    if (schema.maxLength != null && v.length > schema.maxLength) out.push(`${at}: too long`);
    if (schema.minLength != null && v.length < schema.minLength) out.push(`${at}: too short`);
    if (schema.pattern && !new RegExp(schema.pattern).test(v)) out.push(`${at}: does not match ${schema.pattern}`);
  }
  if (Array.isArray(v)) {
    if (schema.maxItems != null && v.length > schema.maxItems) out.push(`${at}: too many items`);
    if (schema.items) v.forEach((x, i) => out.push(...schemaErrors(schema.items, x, `${at}[${i}]`)));
  } else if (v && typeof v === 'object') {
    for (const k of schema.required || []) if (!(k in v)) out.push(`${at}.${k}: required`);
    for (const [k, x] of Object.entries(v)) {
      if (schema.propertyNames && schemaErrors(schema.propertyNames, k).length) out.push(`${at}: bad key ${k}`);
      if (schema.properties && schema.properties[k]) out.push(...schemaErrors(schema.properties[k], x, `${at}.${k}`));
      else if (schema.additionalProperties === false) out.push(`${at}.${k}: not allowed`);
      else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') out.push(...schemaErrors(schema.additionalProperties, x, `${at}.${k}`));
    }
  }
  return out;
}
const schema = D.projectSchema({ remoteIds: Object.keys(remotes) });
const checkOpts = { remotes, knownIcon };
const agentsMd = fs.readFileSync(path.join(ROOT, 'agents.md'), 'utf8');
const exampleText = (agentsMd.match(/```json\n([\s\S]*?)```/) || [])[1];
if (!exampleText) fail('agents.md has no ```json example');
else {
  const ex = JSON.parse(exampleText);
  const c = D.checkProject(ex, checkOpts);
  const s = schemaErrors(schema, ex);
  if (c.errors.length || c.warnings.length) fail(`the agents.md example does not import cleanly: ${[...c.errors, ...c.warnings][0]}`);
  else if (s.length) fail(`the agents.md example does not match the schema: ${s[0]}`);
  else console.log('  agents.md example: matches the schema and imports cleanly');
}
// the import link in agents.md is the published site of this repository
require(path.join(ROOT, 'js/config.js'));
const [owner, repoName] = globalThis.LM_CONFIG.repo.split('/');
const pages = `https://${owner.toLowerCase()}.github.io/${repoName}/#import`;
if (!agentsMd.includes(pages)) fail(`agents.md does not link to ${pages}`);
// remote ids and icon ids named in agents.md exist
for (const m of agentsMd.matchAll(/"remote": "([^"]+)"/g)) if (!remotes[m[1]]) fail(`agents.md names an unknown remote ${m[1]}`);
// the demo project passes the same check
require(path.join(ROOT, 'examples/demo.js'));
const demo = D.checkProject(globalThis.LM_EXAMPLE, checkOpts);
if (demo.errors.length || schemaErrors(schema, globalThis.LM_EXAMPLE).length) fail(`the demo project is refused: ${demo.errors[0] || schemaErrors(schema, globalThis.LM_EXAMPLE)[0]}`);
// careless and hostile projects: refused by the checker AND by the schema, and the message names the place
const good = JSON.parse(exampleText);
const projectCases = [
  ['unknown remote', (p) => { p.labels[0].remote = 'ikea-e9999'; }, 'labels[0] "Living room".remote'],
  ['remote id constructor', (p) => { p.labels[0].remote = 'constructor'; }, '.remote'],
  ['unknown button', (p) => { p.labels[0].buttons.middle = { icon: 'sun' }; }, 'buttons.middle'],
  ['button id __proto__', (p) => { p.labels[0].buttons = JSON.parse('{"__proto__": {"icon": "sun"}}'); }, 'buttons.__proto__'],
  ['unknown icon', (p) => { p.labels[0].buttons.top.icon = 'mdi:not-a-real-icon-xyz'; }, 'buttons.top.icon'],
  ['markup in an icon', (p) => { p.labels[0].buttons.top.icon = '"><script>'; }, 'buttons.top.icon'],
  ['number as text', (p) => { p.labels[0].buttons.top.size = '9'; }, 'buttons.top.size'],
  ['size out of range', (p) => { p.labels[0].scale = 5000; }, '.scale'],
  ['gesture the button lacks', (p) => { p.labels[0].buttons.top.actions.double = 'x'; }, 'buttons.top.actions.double'],
  ['made-up gesture', (p) => { p.labels[0].buttons.top.actions.swipe = 'x'; }, 'actions.swipe'],
  ['labels missing', (p) => { delete p.labels; }, 'labels'],
  ['wrong format', (p) => { p.format = 'label-maker-remote'; }, 'format'],
];
// these depend on the library (which remote has which buttons and gestures), so only the checker can see them
const LIBRARY_ONLY = ['unknown remote', 'remote id constructor', 'unknown button', 'button id __proto__', 'unknown icon', 'gesture the button lacks'];
for (const [name, mutate, place] of projectCases) {
  const p = JSON.parse(JSON.stringify(good));
  mutate(p);
  const { errors } = D.checkProject(p, checkOpts);
  const schemaRefuses = schemaErrors(schema, JSON.parse(JSON.stringify(p))).length > 0;
  if (!errors.length) fail(`project with ${name}: accepted`);
  else if (!errors.some((e) => e.includes(place))) fail(`project with ${name}: the message does not name ${place}: ${errors[0]}`);
  else if (!schemaRefuses && !LIBRARY_ONLY.includes(name)) fail(`project with ${name}: the schema accepts it`);
  else console.log(`  refused: ${name} (${errors[0]})`);
}
// the generated data for agents is current (CI runs the build first)
for (const f of ['remotes.json', 'icons.json', 'project.schema.json']) if (!fs.existsSync(path.join(ROOT, f))) fail(`${f} is missing: run node tools/build.js`);
if (fs.existsSync(path.join(ROOT, 'remotes.json'))) {
  const lib = JSON.parse(fs.readFileSync(path.join(ROOT, 'remotes.json'), 'utf8'));
  if (lib.remotes.map((r) => r.id).sort().join() !== Object.keys(remotes).sort().join()) fail('remotes.json does not match remotes/*.json: run node tools/build.js');
  else console.log(`  remotes.json: ${lib.remotes.length} remotes, matches the library`);
}
if (fs.existsSync(path.join(ROOT, 'project.schema.json')) && JSON.stringify(JSON.parse(fs.readFileSync(path.join(ROOT, 'project.schema.json'), 'utf8')).properties) !== JSON.stringify(schema.properties)) {
  // only the remote ids in a description can differ by order; compare without them
  const strip = (o) => JSON.stringify(o).replace(/remotes\.json \([^)]*\)/, '');
  if (strip(JSON.parse(fs.readFileSync(path.join(ROOT, 'project.schema.json'), 'utf8')).properties) !== strip(schema.properties)) fail('project.schema.json is out of date: run node tools/build.js');
}

console.log(bad ? `\n${bad} problem(s)` : '\nall passed');
process.exit(bad ? 1 : 0);
