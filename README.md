# Remote label maker

Icon labels for smart home remotes, the wireless buttons, dimmers and switches you put on a wall or keep on the table: pick your remote, choose an icon for each button, and download a cut file for a Cricut (or another vinyl cutter), an STL to 3D print, and a printable cheatsheet that says what each button does. Made with Home Assistant in mind: every Material Design Icon is included, with the same names as `mdi:…` in Home Assistant.

<p align="center">
  <a href="https://nowayindustries.github.io/homeassistant-remote-label-maker/"><img alt="Open the label maker" src="https://img.shields.io/badge/Open_the_label_maker-2f6df6?style=for-the-badge&logo=homeassistant&logoColor=white"></a>
  <a href="#use-it-with-an-ai-agent"><img alt="Use it with an AI agent" src="https://img.shields.io/badge/Use_with_an_AI_agent-555?style=for-the-badge"></a>
</p>

**→ [nowayindustries.github.io/homeassistant-remote-label-maker](https://nowayindustries.github.io/homeassistant-remote-label-maker/)**

Everything runs in your browser. Nothing is uploaded and there is no account; your work is saved in the browser and can be exported as a file.

## What it does
- **Remote library:** IKEA TRÅDFRI E1810 (round), IKEA STYRBAR, Philips Hue Tap Dial and IKEA BILRESA, measured with calipers. Missing yours? [Add it](CONTRIBUTING.md#adding-a-remote), or define it in the app for yourself.
- **Icons:** built-in icons drawn for vinyl, all 7,000+ [Material Design Icons](https://pictogrammers.com/library/mdi/), and your own SVGs. Line icons (Lucide, Tabler, Feather) work too: strokes are turned into outlines.
- **Make cuttable:** generic icons are not drawn for 6 mm of vinyl. The clean-up closes gaps, thickens parts narrower than 0.4 mm, fills holes too small to weed and drops specks, at the icon's real size. Warnings show what is left.
- **Defaults, with overrides:** every button starts with a sensible icon size and position. Change all icons on a label at once, or one icon: size, offset (drag it or use the arrow keys), rotation, mirror, line weight.
- **Cut file (SVG):** 1:1 in mm, one path per icon, alignment ticks for the transfer tape and gray calibration marks that are not cut.
- **3D print (STL):** the icons as thin bodies, optionally mirrored.
- **Cheatsheet:** printable cards with each remote, its icons and what each button does (press, hold, double press…).
- **Re-import:** the layout JSON and the cut SVG both carry the whole layout; open either again to keep tweaking.
- **Keyboard:** everything works without a mouse. Press <kbd>?</kbd> in the app for the shortcuts.

## Use it with an AI agent
Your own AI agent (Claude, ChatGPT, …) can make a first version of your labels, for example from the remotes and automations in your Home Assistant. In the app, click **Use with an AI agent**, copy the prompt and give it to your agent. It reads [agents.md](agents.md) and writes a project file; you paste or choose that file in the same dialog (or open [the import page](https://nowayindustries.github.io/homeassistant-remote-label-maker/#import)), then check and finish the labels.

The site stays static: the agent fetches the instructions and data (`agents.md`, `remotes.json`, `icons.json`, `project.schema.json`) like any web page, and this page never contacts it. A file with mistakes is refused with a list of what is wrong and where, which you can hand back to the agent.

## Running it yourself
It is a static site: no server code, no database, no tracking. To run it locally (needs [Node.js](https://nodejs.org/), nothing to install):

```bash
npm start
```

Then open http://127.0.0.1:8768. `npm start` builds the remote library (`remotes/remotes.js`, plus the data for agents: `remotes.json`, `icons.json`, `project.schema.json`) and serves the folder. Any static web server works after `node tools/build.js`.

To host your own copy, fork this repository and turn on GitHub Pages (*Settings → Pages → Source: GitHub Actions*); the workflow in `.github/workflows/ci.yml` builds and publishes it. Change `repo` in `js/config.js` so *Propose for the library* points at your fork.

## Contributing
New remotes are the most useful contribution, and they are one JSON file each: see [CONTRIBUTING.md](CONTRIBUTING.md). The app can open the pull request for you (*Remote library → ✎ or + New → Propose for the library*).

## How it is built
Plain JavaScript without a framework or build step, so it also works from disk and is easy to read.

| Path | What |
|---|---|
| `index.html`, `css/app.css`, `js/app.js` | The page and its UI |
| `js/geom.js` | Flat geometry (strokes, unions, offsets, SVG path parsing) on top of Clipper |
| `js/icons.js` | The built-in icons, and loading MDI and custom icons |
| `js/render.js` | Placing icons on a remote; the cut SVG, STL, mockup and cheatsheet. No DOM, also runs in Node |
| `js/remote.js` | Checks and cleans a remote definition; used by the app, the build and CI |
| `js/config.js` | The GitHub repository the app links to |
| `remotes/*.json` | The remote library, one file per remote ([format](remotes/README.md)) |
| `examples/demo.js` | The example project |
| `vendor/` | Clipper, earcut and the generated MDI file ([licences](vendor/README.md)) |
| `tools/build.js` | Checks the remotes and writes `remotes/remotes.js`; `--site` assembles the site, `--previews` draws each remote |
| `tools/serve.js` | Local server for `npm start` |
| `tools/build-mdi.js` | Rebuilds `vendor/mdi-icons.js` from the `@mdi/svg` package |
| `test/` | `npm test`: compares the output with reference cut files, checks STLs, the clean-up and that hostile remote files are refused |

### Safety
Files you import (projects, layouts, remotes, SVG icons) may come from strangers, so the app treats them as data: remote and layout values are checked and turned into plain numbers and short strings before they are drawn, uploaded SVGs are stripped of scripts, event handlers and links before the browser reads their shapes, and a Content Security Policy allows no scripts but the site's own. The app makes no network requests except loading its own files. One thing to know when hosting on GitHub Pages: all project sites of one account share the origin `<account>.github.io`, so every repository of that account counts as "the site's own" for the policy and shares its saved data. Host it on its own domain if that matters to you.

### Updating MDI
```bash
npm pack @mdi/svg@<version> && tar -xzf mdi-svg-<version>.tgz
node tools/build-mdi.js package
```
Home Assistant pins its MDI version in its frontend; use the same one so the names match.

## Licence
MIT, see [LICENSE](LICENSE). The bundled libraries and icons keep their own licences, listed in [vendor/README.md](vendor/README.md). Material Design Icons are by [Pictogrammers](https://pictogrammers.com/). Product names are used only to say which remote a label fits.
