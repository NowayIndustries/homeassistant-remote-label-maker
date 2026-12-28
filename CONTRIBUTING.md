# Contributing

Thanks for helping. The most useful thing to add is a **remote**: one JSON file, no programming needed. Bug reports, icon fixes and code changes are welcome too.

## Adding a remote

### The easy way: from the app
1. Open the [label maker](https://nowayindustries.github.io/homeassistant-remote-label-maker/) and choose *Remote library → + New* (or ✎ on a remote that looks similar, to start from a copy).
2. Edit the JSON on the left. The drawing on the right updates as you type; drag the buttons (or focus one and use the arrow keys) to put them in place. Errors and warnings show under the editor.
3. Make a label with your new remote and check that the icons sit where you want them. If you can, cut or print one and try it on the real thing.
4. Choose *Propose for the library*. GitHub opens with the file filled in; it makes a copy of the project in your account (a fork) and offers to open a pull request. You need a free GitHub account.

### The usual way: a pull request
1. Fork this repository and add `remotes/<id>.json`; the [format is described here](remotes/README.md). Copying a similar remote is the quickest start.
2. Check it: `npm test` (runs `node tools/build.js` first). Or skip this: CI runs the same checks on your pull request.
3. `npm start` and try it at http://127.0.0.1:8768.
4. Open a pull request. The template has a short checklist.

Not up for either? [Open an issue](../../issues/new?template=new-remote.yml) with the measurements and a photo, and someone may add it.

### Measuring
- Calipers are best. A photo taken straight from above with a ruler next to the remote also works.
- Measure the outline, then the distance from the edge to each button's printed symbol. Put each button's `x`/`y` on the centre of the printed symbol, so the icon covers it.
- Set `size` so that a typical icon fills the button's flat area with a little margin (6–9 mm is common).
- Put the origin at the centre of the body: for a 72 mm square, the edges are at ±36.
- Say in `source` how you measured and which values are estimates.
- Add four `ticks` so the transfer tape is easy to line up.

### What gets checked
CI checks every remote file on every pull request: valid JSON, the file name matches the `id`, every number is a number (not text) in a sane range, ids are unique and well formed, every icon exists, the outline doesn't cross itself, and the file holds only known fields, each used exactly as written (nothing ignored, converted or cut short). A remote that fails won't build, so it can't break the site. On your first pull request, a maintainer has to approve before CI runs; that's a GitHub safety rule, not a sign something is wrong. Warnings (a button outside the body, no source, no ticks) don't block, but a reviewer will ask about them. CI also draws each remote; the drawings are attached to the run as `remote-previews`.

## Icons
Built-in icons live in `js/icons.js`: an id, a name, a category and a `build(sw)` function that draws the icon in a 6 × 6 box (y down) with the helpers in `js/geom.js`. Keep them cuttable: no part narrower than about 0.4 mm at 6 mm, few holes to weed, one piece where possible. The warnings under the drawing check the first two. For most needs, an MDI icon or a custom SVG is enough.

## Code
Plain JavaScript, no framework or build step, no dependencies. `npm test` must pass. Keep the app usable with only a keyboard, and treat everything that is imported as untrusted: values go through `js/remote.js` or the normalise functions in `js/app.js` before they reach the drawing. Project files are checked by `checkProject` in `js/remote.js`; the JSON Schema for agents is generated from the same limits, and the example in `agents.md` is tested, so update it when the format changes.

Please keep pull requests focused, one remote or one change each.
