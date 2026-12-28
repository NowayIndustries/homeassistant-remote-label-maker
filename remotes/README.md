# Remote definitions

Each remote is one JSON file in this folder, named after its `id` (`ikea-styrbar.json`). `node tools/build.js` checks every file and bundles them into `remotes/remotes.js`, which the page loads; that file is generated, so don't edit or commit it. How to add a remote: [CONTRIBUTING.md](../CONTRIBUTING.md#adding-a-remote).

All sizes are in **mm**. The origin (0, 0) is the **centre of the body's bounding box**; x points right, y points **down** (like SVG). Angles are in degrees: 0 = up, 90 = right.

```json
{
  "format": "label-maker-remote",
  "version": 1,
  "id": "ikea-styrbar",
  "name": "IKEA STYRBAR (E2001/E2002)",
  "brand": "IKEA",
  "model": "E2001/E2002",
  "source": "Width measured with calipers; corner radius estimated from photos",
  "notes": "Icons sit on IKEA's printed symbols.",
  "body": { "shape": "roundrect", "w": 72, "h": 72, "r": 14 },
  "decor": [{ "type": "circle", "cx": 0, "cy": -25.9, "r": 5.5, "style": "dimple" }],
  "ticks": [{ "angle": 0 }, { "angle": 90 }, { "angle": 180 }, { "angle": 270 }],
  "gestures": ["press", "hold"],
  "buttons": [
    { "id": "top", "name": "Top", "x": 0, "y": -25.9, "size": 9, "icon": "sun" },
    { "id": "left", "name": "Left", "x": -28.25, "y": 0, "size": 7.5, "icon": null }
  ],
  "rows": []
}
```

| Field | Required | Meaning |
|---|---|---|
| `format`, `version` | | Always `"label-maker-remote"` and `1`. |
| `id` | yes | Lower-case letters, digits and dashes, brand first: `ikea-styrbar`, `aqara-wxkg11lm`. The file name is `<id>.json`. Labels refer to their remote by this id, so don't change it once released. |
| `name` | yes | Shown in the library and on the cheatsheet. Include the model number when the brand sells similar remotes. |
| `brand`, `model` | | Brand and model number(s). |
| `source` | | Where the measurements come from: calipers, a datasheet, a photo with a ruler. Say which values are estimates. |
| `notes` | | Anything else worth knowing: where the icons are meant to sit, quirks. |
| `contributor` | | Your name or GitHub handle, if you like. |
| `body` | yes | The outline: `{"shape": "circle", "d"}`, `{"shape": "roundrect", "w", "h", "r"}`, `{"shape": "stadium", "w", "h"}` (rounded ends) or `{"shape": "polygon", "points": [[x, y], …]}`. Optional `"style"`: `body` (default), `rim` (darker edge) or `ring`. |
| `decor` | | Drawing only, for the mockup and the cheatsheet; never cut. `{"type": "circle", "cx", "cy", "r", "style"}`, `{"type": "line", "x1", "y1", "x2", "y2", "style"}`, `{"type": "rect", "x", "y", "w", "h", "r", "style"}`, `{"type": "path", "d", "style"}` (SVG path data, e.g. a printed symbol). Styles: `face` (a button surface), `dimple`, `wheel`, `tactile` (a small raised dot), `light` (an LED), `seam` (a gap between parts), `print` (a printed symbol). |
| `ticks` | | Alignment ticks for the transfer tape, cut 0.4 to 3.6 mm outside the body. `{"angle"}` sits on the body edge in that direction from the centre; `{"x", "y", "angle"}` starts at a given point on the edge. Four is usual. |
| `gestures` | | What buttons can do, as rows on the cheatsheet: any of `press`, `hold`, `double`, `long`, `turn`, `wheel`. Default `["press"]`. A button can have its own list. |
| `buttons` | yes | One entry per spot that can carry an icon (up to 64): `id` (letters, digits, `-`, `_`; unique), `name`, `x`, `y` (where the icon's centre goes), `size` (default icon size in mm: the width of the icon box), `icon` (default icon, or `null`), optional `hit` (radius of the clickable area in the app), optional `gestures`. |
| `rows` | | Optional: `[{"buttons": ["ch1", "ch2", "ch3"], "gap": 1.6}]` puts those icons side by side with equal gaps whatever their widths, centred on the buttons' average x (used for the BILRESA). |

**Icons:** a built-in icon id (see `js/icons.js`, or hover an icon in the app) or any MDI icon as `mdi:<name>`, as in Home Assistant. Custom icons can't be remote defaults. The grip dots (`grip_dots5`, `grip_dots7`) are drawn in mm; their `size` is the overall diameter.

**Checks** (`node tools/build.js`; CI runs the same on every pull request). Errors block the build: a missing or wrong field, a value that isn't a number, a duplicate or badly formed id, an unknown icon, a file name that doesn't match the id. Warnings are worth fixing but don't block: a button outside the body, a body that isn't centred on (0, 0), no `source`, no ticks.
