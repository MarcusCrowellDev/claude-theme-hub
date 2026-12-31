---
name: style-maker
description: Make and edit text styles (fonts, sizes, line heights) for the theme-hub mod. Use when the person asks to create a style, change the text look of Claude Code, such as "make the text a larger serif with roomy lines and save it as cozy", or to switch, turn off or check a style.
---

# theme-hub styles

A style is one JSON file that sets how text looks: font family, size, weight, italic, spacing and line height. A style holds no colors: colors belong to a theme, made by the `theme-maker` skill. You write the style into theme-hub's user styles folder, check it with a script first, and ask the person to run `/theme-hub reload`.

## Paths

Put every path in double quotes in a command: it can hold a space. The commands work in Bash and in PowerShell.

- **User styles folder:** `${CLAUDE_PLUGIN_DATA}/styles/`. Save new styles here, one file per style, named `<id>.json`. Create the folder if it is missing.
- **Bundled styles:** `${CLAUDE_PLUGIN_ROOT}/bundled-styles/`. `marcus.json` (sans, 16, roomy, semibold headings, mono tool rows) is an example to read. Never edit it in place.
- **Validator:** `${CLAUDE_PLUGIN_ROOT}/scripts/validate-style.mjs`. Below, `<scripts>` means its folder. It needs Node.js. If `node --version` fails, tell the person Node.js LTS is missing and help them install it, then carry on. On Windows, walk them through the portable zip install in their user folder (no admin rights).

A user file with the same id as a bundled style replaces it. A theme and a style may share an id.

## Style file

Plain JSON, with a header and a `parts` object.

- `schema`: `1`.
- `id`: the file name without `.json`. Lowercase letters, digits and hyphens, starting with a letter, 32 characters at most. `off` and `check` are not allowed: they are subcommand words.
- `label`: 1 to 64 characters. `description` and `author`: text. `source`: optional text.
- No `mode`, and no other key outside the header and `parts`.
- `parts` holds any of five parts: `Text`, `Heading`, `UserMessage`, `AssistantMessage` and `ToolUse`. A part left out keeps the app's own look.
  - `UserMessage` and `AssistantMessage` take one rule, or a list of 1 to 4 rules. `Text`, `Heading` and `ToolUse` take one rule.
  - `ToolUse` takes `fontFamily` alone.
- A rule may hold these fields:
  - `fontFamily`: a list of one generic font: `sans`, `serif`, `mono`, `code` or `cursive`.
  - `fontSize`: 11 to 28.
  - `fontWeight`: `regular`, `medium`, `semibold` or `bold`.
  - `italic`: `true` or `false`.
  - `letterSpacing`: -1 to 4.
  - `lineHeight`: 12 to 48, and no less than `fontSize` in the same rule.
- Colors (`color`, `backgroundColor`, `borderColor`, `fill`), box properties (`radius`, `borderWidth`, `shadow`, any `padding`) and `rotate` are refused, and so is any other key.

The Validator holds the full rules. Do not guess them: run it.

## Validate

```
node "<scripts>/validate-style.mjs" <file or folder> [--check-name]
```

It asks the same verdict the mod gives. `--check-name` checks that the id matches the file name (a folder is always checked this way). A style has errors only, so it never prints a warning.

- **Exit 0:** valid.
- **Exit 1:** errors, or no verdict (missing path, bad JSON, empty folder). Fix the file and run it again. Never save.
- **Exit 64:** bad arguments, which also print the usage line. Correct the command and run it again.
- **Exit 70:** the Validator has a bug. Give the person the message, change no style because of it, and don't run it again with other values.

Run the Validator before you save, and on an error stop and report it: tell the person what it said, save nothing and change nothing they did not ask about. Write the draft with the Write tool: on Windows, PowerShell 5.1's `Out-File` and `Set-Content -Encoding utf8` add a byte order mark, which theme-hub and the Validator reject. Write the draft as `<id>.json` in a scratch folder, validate it there with `--check-name`, then copy it to the user styles folder. Never leave a file with exit 1 in the user styles folder: theme-hub lists it as invalid, and it still hides a bundled style of the same id.

## Workflow: create a style

1. **Find the base.** If the person names a style loosely, list the ids that fit (read the bundled and user styles folders) and ask which one when more than one fits. Otherwise start from `marcus`, or from scratch.
2. **Make the id.** A new style gets a new id. Replace a bundled id only when the person asks for it.
3. **Edit.** Name only the parts and fields the person asked about. Keep `lineHeight` at or above `fontSize`.
4. **Validate** as above, then save to the user styles folder.
5. **Ask the person to run `/theme-hub reload`**, then `/theme-hub style <id>` to switch. If this is the first style you saved for the person in this conversation, add one sentence: uninstalling theme-hub deletes their styles unless they pass `--keep-data`.

## Subcommands

The person runs these. A style switch applies the active theme (the one `/theme-hub` marks) with the new style, and saves the style id.

- `/theme-hub style`: lists the styles: id, label and origin, `(Active)` on the active one, invalid files with their first problem, and `No style is active.` when none is.
- `/theme-hub style <id>`: switches to a style. The reply is `Switched style to <label>.`, then any warnings. It also works while theme-hub stands aside, and ends the step-aside.
- `/theme-hub style off`: turns the style off. The reply is `Style is off.`
- With theme-hub's `appliedMessage` setting `off`, a theme or style switch that works gives no reply, only its warnings if it has any.
- `/theme-hub style check [id]`: one style's verdict, or every style's, then `last apply warning:` lines from this session's last apply. Applies nothing.
- `/theme-hub reload`: rescans themes and styles and counts both. For the active style it says when the file changed on disk or is gone. Reload applies nothing: after an edit to the active style, the person runs `/theme-hub style <id>` again.
- `/theme-hub`: the theme list, ending with `Active style: <label> (<id>).` or `No style is active.`

## Refusals

Each switch that fails changes nothing and saves nothing. Pass the reply on as it is.

- **Unknown id:** `No style has the id "<id>", so nothing changed. Ids: <ids>.`
- **Invalid style file:** `<id>.json is invalid, so nothing changed: <first error>`
- **No theme to apply with, unknown:** `No theme has the id "<id>", so the style has no theme to apply with and nothing changed. Run /theme-hub <id> to pick a theme.`
- **No theme to apply with, invalid:** `The theme to apply the style with, <file>, is invalid, so nothing changed: <reason>`
- **The app refuses the style:** `The app refused <file>, so nothing changed: <reason>` (`turning the style off` in place of the file for `off`). theme-hub sets the last style again. When that fails too, a second line says `Setting the last style again failed too: <reason>`.
- **Too many words:** `/theme-hub style takes one style id, or off, and you gave more. Run /theme-hub style to see the ids.` and `/theme-hub style check takes one style id, or none to check every style.`
- **Not saved:** when the app took the style but the save failed, the reply adds `It is applied in this session but not saved, so new sessions will not use it: <reason>.`
- **A theme with a `style` key:** invalid, with `style moved out of themes: put it in a style file`. Never put a style in a theme.

## Test a style

The host never says whether a style drew, so the person is the check. Ask them to switch with `/theme-hub style <id>` in the desktop app and look at the text.

- **Accessibility font:** the app's accessibility font setting wins over a style's family, weight and spacing, and hides the result. When it wins, the app shows a notice that it is keeping the accessibility font over the theme's font. Ask the person to set the font to Default in Settings, then switch again.
- **Code blocks:** a style does not change the code block font.
- **A style draws only in the desktop app.** The terminal CLI ignores it.

## Cautions

- **Uninstall deletes user styles.** They live in theme-hub's data folder, which the last uninstall removes unless the person passes `--keep-data`. Say so when they save their first style, and again before any uninstall you run for them.
- **Delete a user style file only when the person asks.** Never as cleanup after a failed attempt on a file they saved earlier.
- **Updates keep user styles.** Only an uninstall removes them.
- **Never edit theme files for a style.** Colors stay in themes, text settings in styles.
