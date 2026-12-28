# Remote label maker: instructions for AI agents

You are helping someone make labels for their smart home remotes with the Remote label maker, a tool that runs in the browser. It turns a remote's buttons and their icons into a cut file for a vinyl cutter (or an STL for a 3D printer), plus a printed cheatsheet that says what each button does.

**Your job:** write a **project file** (JSON) that describes a label per remote: which icon goes on which button, and what each button does. The person imports it into the tool, then **checks, adjusts and cuts** it themselves. You do the groundwork; the result is a draft. Never say the labels are finished or correct; say which parts you are unsure of.

Everything you need is on this site, next to this file:

| File | What it is |
|---|---|
| [remotes.json](remotes.json) | The remote library: remote ids, their buttons (id, name, gestures) and default icons |
| [icons.json](icons.json) | The built-in icon ids. Any MDI icon name as used in Home Assistant also works |
| [project.schema.json](project.schema.json) | JSON Schema of the project file |
| remotes/&lt;id&gt;.json | Full definition of one remote (outline and button positions), if you need it |

## Rules

1. **Never invent** remote ids, button ids, gesture names or icon names. Use only what is in `remotes.json` and `icons.json`, or MDI names you know exist in Home Assistant (`mdi:lightbulb`, `mdi:ceiling-light`, `mdi:blinds`, …).
2. **Don't change anything in Home Assistant.** Only read.
3. If the person's remote is not in `remotes.json`, say so. Don't map it onto another remote. They can draw it in the tool (Remote library › New) or propose it on GitHub.
4. **Say what you are unsure of** (see "Uncertain buttons" below) instead of guessing quietly.
5. **Hand over the file, and point to the import page:** the person opens <https://nowayindustries.github.io/homeassistant-remote-label-maker/#import> and pastes the JSON or chooses the file. If the import reports problems, it names the field and what is wrong: fix exactly that and give a new file.

## The project file

```json
{
  "format": "label-maker-project",
  "version": 1,
  "name": "Our remotes",
  "labels": [
    {
      "name": "Living room",
      "remote": "ikea-e1810",
      "buttons": {
        "centre": { "icon": "mdi:power", "actions": { "press": "Living room lights on/off", "double": "All lights off" } },
        "top":    { "icon": "sun", "actions": { "press": "Brighter", "hold": "Brighter, keeps going" } },
        "bottom": { "icon": "sun", "actions": { "press": "Dimmer" } },
        "left":   { "icon": "mdi:weather-sunset", "actions": { "press": "Evening scene" } },
        "right":  { "icon": "mdi:television", "actions": { "press": "TV on/off" } }
      }
    }
  ]
}
```

- `format` is always `"label-maker-project"` and `version` is `1`.
- `labels`: one entry per physical remote. `name` is usually the room or place, as the person calls it.
- `remote`: an `id` from `remotes.json`.
- `buttons`: keyed by the remote's **button ids** (not their names). Leave out a button that keeps its default icon and has no action.
  - `icon`: `"mdi:<name>"`, a built-in id from `icons.json`, or `null` for no icon. Prefer the icon Home Assistant already shows for the entity or scene the button controls.
  - `actions`: what each gesture does, in a few words, for the printed cheatsheet. Use only the gestures the button has (each button in `remotes.json` lists its `gestures`). Write it from what the automation **actually does**, in the person's language.
- Leave out size, offset, rotation and line weight: the tool's defaults fit the remote, and the person fine-tunes in the tool.

## Working from Home Assistant

1. **Find the remotes.** With a Home Assistant MCP server, look for devices whose model matches a remote in `remotes.json` (for example IKEA E1810, E2001/E2002, BILRESA, Philips Hue Tap Dial). Without one, ask the person which remotes they have and where.
2. **Find what each remote does.** Look at the automations, scripts and blueprints that are triggered by the remote (device triggers, ZHA or deCONZ events, MQTT actions, event entities). Without an MCP server, ask the person to paste the automation YAML.
3. **Match triggers to buttons** using the button names in `remotes.json`. They describe the position on the remote ("Top", "Button 1 (top left)", "Channel 2 (middle)").
4. **Pick icons and write the actions** from what each automation does.
5. **Give the file** and the import link, with a short list of what you are unsure of.

### Uncertain buttons

Trigger names don't always tell which physical button is meant. For example, numbered buttons or channels (BILRESA channels, Tap Dial buttons) can't be worked out from a name, and a blueprint may use its own names for the buttons. When you are not sure:
- still fill in your best guess, and **say which buttons** it applies to;
- suggest that the person presses the button while watching the events (Developer tools › Events, or the device's activity log) to confirm.

## Checking your file

If you can run code, check the file against [project.schema.json](project.schema.json) before handing it over. A file that matches the schema and uses ids from `remotes.json` and `icons.json` imports cleanly. If you can't run code, the import page is the checker: it lists every problem with its place in the file.
