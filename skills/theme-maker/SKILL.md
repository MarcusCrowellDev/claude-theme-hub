---
name: theme-maker
description: Make, edit and import Claude Code themes for the theme-hub mod. Use when the person asks to create a theme, change colors of a theme, recolor one part of the app such as "make the side bar bluer", find out which color a part of the app uses, save a variation such as "take mocha, make it bluer, save it as mocha-frost", copy part of one theme into another such as "copy the text colors of github-dark-default into catppuccin-mocha", or import a theme from the claude-themes-library such as "import tokyo-night".
---

# theme-hub themes

A theme is one JSON file in theme-hub's user themes folder. Import, Recolor and Convert write there themselves, after their own checks, and then you ask the person to run `/theme-hub reload`. Only a theme you write by hand with the Write tool goes through a scratch folder and the Validator first.

## Paths

Put every path in double quotes in a command: it can hold a space. The commands work in Bash and in PowerShell.

- **Data folder:** `${CLAUDE_PLUGIN_DATA}`. Below, `<data>` means that folder. Pass it as `--data "<data>"` wherever a command shows it: the scripts find the user themes folder and the library from it.
- **User themes folder:** `<data>/themes/`. Every script that writes uses this folder by default: leave `--out` off. Create the folder if it is missing.
- **Bundled themes:** `${CLAUDE_PLUGIN_ROOT}/bundled-themes/`. All of them are unchanged imports from the library, in the computed form. Never edit them in place.
- **Scripts:** `${CLAUDE_PLUGIN_ROOT}/scripts/`: `validate-theme.mjs`, `import-theme.mjs`, `recolor-theme.mjs`, `inspect-theme.mjs` and `color-map.mjs`. Below, `<scripts>` means that folder. All five need Node.js. If `node --version` fails, tell the person Node.js LTS is missing and help them install it, then carry on. On Windows, walk them through the portable zip install in their user folder (no admin rights).
- **Library:** `<data>/../../marketplaces/claude-themes-library/`, where the importer finds library themes.

A user file with the same id as a bundled theme replaces it. Where a script takes a theme as a path or an id, an id is looked up as `<id>.json` in the user themes folder, then in the bundled themes folder, and never in the library: import a library theme first.

## Theme file

Plain JSON. Every color is a six-digit hex such as `#1a2b3c`. A theme holds colors only: a `style` key makes the theme invalid. Text settings (fonts, sizes) go in a style file, made by the `style-maker` skill.

- `schema`: `1`.
- `id`: the file name without `.json`. Lowercase letters, digits and hyphens, starting with a letter, 32 characters at most. `check`, `reload` and `style` are not allowed.
- `label`: 1 to 64 characters. `mode`: `dark` or `light`. `description` and `author`: text.
- `source`: optional. Imports set it to `claude-themes-library/<name>@<version>`.
- Exactly one color form:
  - `colors`: `surface-0` and `text-primary` are required; `surface-1` to `surface-3`, `text-secondary`, `text-muted` and `git` (`added`, `removed`, `modified`, `merged`, `closed`, `conflicting`, `draft`) are optional; `accent`, `danger`, `success`, `warning` and `pro` are required. `surface-0` is the darkest surface in both modes. Write this form by hand to make a theme from scratch. Edit it with Recolor.
  - `computed`: all 101 host color slots, verbatim. The importer and Recolor write this form. Do not hand-write it.
- `codeTheme`: optional code highlight theme name. `contrast`: optional, `"more"`.
- `bubbles`: optional `bg-user-message`, `text-user-message`, `bg-assistant-message`, `text-assistant-message`. Each pair should hold 3:1 contrast, or the app draws the message in its own colors.
- `terminal`: optional `{ "base": ..., "overrides": { ... } }` for the terminal. `base` is one of `dark`, `light`, `dark-daltonized`, `light-daltonized`, `dark-ansi`, `light-ansi`. Copy the override keys from a bundled theme's block.
- No `backdrop` and no `sound`.

A small theme in the colors form:

```json
{
  "schema": 1,
  "id": "paper-ink",
  "label": "Paper Ink",
  "mode": "light",
  "colors": {
    "surface-0": "#f0f3f7", "surface-1": "#f5f7fa", "surface-2": "#fafbfd",
    "text-primary": "#0b1220", "text-secondary": "#34405a", "text-muted": "#535d72",
    "accent": "#4f7f3a", "danger": "#c23b3b", "success": "#2f7d4b", "warning": "#9a6a14", "pro": "#8e3f86"
  }
}
```

The validator holds the full rules. Do not guess them: run it.

## Contrast warnings

The person's `contrastWarning` setting is `${user_config.contrastWarning}`. When it is `off`, don't mention contrast warnings, their lines or their counts to the person, even where a step below says to pass them on, unless the person asks about them. Still read them yourself. Always pass on errors and `note:` lines. A theme with warnings only is still fine to save.

## Validate

Import, Recolor and Convert run the full check themselves and write nothing that fails it: do not run the Validator on their files. It is for a theme you wrote by hand, and for a check the person asks for.

```
node "<scripts>/validate-theme.mjs" <file or folder> [--check-name] [--summary]
```

It runs the schema check, builds the colors as the mod does, and checks contrast. `--check-name` checks that the id matches the file name (a folder is always checked this way). `--summary` prints each file's head line and its error lines and drops the warning lines: use it on a folder or on many files.

- **Exit 0:** valid, no warnings.
- **Exit 1:** errors, or no verdict (missing path, bad JSON, empty folder). Fix the file and run it again. Never save.
- **Exit 2:** valid with warnings only (contrast lines). Save it, and tell the person the warnings.
- **Exit 64:** bad arguments. Correct the command and run it again.

**A hand-written theme:** write the draft with the Write tool, because on Windows, PowerShell 5.1's `Out-File` and `Set-Content -Encoding utf8` add a byte order mark, which theme-hub and the validator reject. Write it as `<id>.json` in a scratch folder, validate it there with `--check-name`, then copy it to the user themes folder on exit 0 or 2. Never leave a file with exit 1 in the user themes folder: theme-hub lists it as invalid, and it still hides a bundled theme of the same id.

## Look before you edit

- **`inspect`** answers "why does this look like that" and shows what a text edit has to work with:

  `node "<scripts>/inspect-theme.mjs" <theme> [<other theme>] --data "<data>"`

  It prints the id, label, mode and form; the seven anchors, each with its stop and painted hex; the five roles' fills; the git colors; the contrast of the three text anchors on `surface-0`; and the Flat text note when it applies. With two themes it prints one column each and marks each differing row with `*`; the two may differ in mode. It writes nothing. Exit 0 printed (a theme with Validator errors that still builds prints, with a line that says so), 1 a theme is not found, is not valid, or its colors cannot be built, 64 bad usage.
- **`list`** helps the person pick a library theme when they name one loosely:

  `node "<scripts>/import-theme.mjs" list [filter] --data "<data>"`

  It prints the library's version and the number of themes shown, then one row per theme: the name (`*` marks a theme with two modes), its mode, and the id of each user theme imported from it (`-` for none). The filter is any part of a name, in any case. Exit 0 listed, even with no match; 1 the library is missing.

## Find the color of a part of the app

The person names what they see, such as the side bar, links or thinking text; Recolor takes keys. The color map links the two. Look the part up before you edit it, and whenever the person asks what a color changes. Never guess the key.

- **By the part:**

  `node "<scripts>/color-map.mjs" find <words> --theme <theme> --data "<data>"`

  It prints each part that matches, with its slot, the hex it has now and the keys that set it. For a few matches, it also prints what else changes with each key.
- **By the key:**

  `node "<scripts>/color-map.mjs" uses <key> --theme <theme> --data "<data>"`

  It prints every part that the key changes.

`<theme>` is a path or an id. Always pass it, because the keys differ by mode and by color form. Neither command writes anything. Exit 0 printed, even with no match; 1 the theme cannot be read, or it does not take that key; 64 bad usage.

The map covers the desktop app's Code tab with its menus and dialogs, and the mods `holodeck` and `bck`. It does not cover the Settings pages, the Chat tab or the terminal: say so when the person asks about those.

### From a request to a key

1. **Know the theme.** If the person says "my theme" and you don't know which it is, search with any bundled id first: when no key changes the part, the answer needs no theme. Otherwise ask them for the id: `/theme-hub` marks the active one. Never search settings or other files for it.
2. **Search** with one to three words for the part, such as `find side bar background`. Every word must match, so leave out colors and words such as "make" or "my". With no match, try fewer words or another name for the part. It then lists the areas too: `find <area>` prints a whole one.
3. **Pick the key.** Use the anchor, role or git color it names first, such as `surface-1`. `<slot> alone` changes that slot and not the shades beside it: use it when no other key sets the part, or when its list of other parts is shorter and that is what the person wants.
4. **Say what else changes** before you write, in the person's words and not in slot names. In a dark theme, for example, the side bar and the chat background share `surface-1`, so neither can change alone. When the other parts matter to the look, ask whether that is fine. Don't list every part of a long answer: name the ones the person will notice.
5. **Pick the hex for the key, not for the part.** `80% gray-850 + 20% black` or `gray-0 at 10%` means the part shows a mix, so its hex differs from the key's. After Recolor wrote the theme, run the same `find` on the new id and compare the part's new hex with what the person asked for.

### What the answers mean

- **`moves with <key>`, `moves in part with <key>`:** that key changes the part too, but does not give it the exact color you name.
- **`no key sets it alone`:** a colors-form theme has no slots. Use the key it moves with, and say what else that changes.
- **`no key changes it`:** the app or the theme's `codeTheme` sets it. Tell the person the reason, and edit nothing for it.
- **`not used in this theme`:** the theme's `codeTheme` sets that part.
- **`bubbles.<key> in the theme file`:** a message bubble's own color, which Recolor does not take. To set it, edit the `bubbles` block by hand in a copy under a new id, or in the person's own theme when they ask for that. Then follow "A hand-written theme" under "Validate".
- **`about` before a hex:** the painted color is close to it, not exactly it.
- **`not confirmed on screen`:** nobody has checked that part in the running app. Tell the person when you change it, and ask them to look.
- **Parts of `holodeck` and `bck`:** each mod makes a color readable against the background before it draws it, so the hex can differ from the theme's. A `note:` line says when it does.

### Text

`text-secondary` and `text-muted` set most of what looks dim. For thinking and tool text, move `text-secondary`; for the hint in the empty message box, `text-muted`. See "Dim thinking text" for ready colors.

## After you save

Ask the person to run `/theme-hub reload`, then `/theme-hub <id>` to switch. If this is the first theme you saved for the person in this conversation, add one sentence: uninstalling theme-hub deletes their themes unless they pass `--keep-data`.

## Workflow: create a theme

1. **Find the base.** If the person names a theme loosely, such as "catppuccin", list the ids that fit (read the bundled and user themes folders) and ask which one. Do this whenever more than one id fits. Otherwise start from an existing theme, or from scratch in the `colors` form.
2. **Make the id.** A new theme gets a new id: see "Naming". Replace a bundled id only when the person asks for it.
3. **Edit.** A change to an existing theme of either form goes to Recolor: follow "Workflow: edit a theme with Recolor". Only a theme from scratch is written by hand: keep `source` out of it, then validate and copy it as in "Validate".
4. **Ask for the reload** as in "After you save".

## Workflow: import a library theme

Check the bundled themes folder first. A theme that is there under its library name is already an unchanged import: write nothing, and tell the person to run `/theme-hub <id>`.

1. **Run the importer:**

   `node "<scripts>/import-theme.mjs" import <name> --data "<data>" [--id <id>] [--library <folder>] [--force]`

   It writes `<id>.json` straight into the user themes folder. `--id` is needed when the library name starts with a digit or runs past 32 characters. Exit 0 wrote a file, 1 refused or failed, 64 bad usage. The importer reads the library folder as it is: never run `claude plugin install` or enable a library plugin to make an import work.
2. **A two-mode theme** such as `github-auto`: the importer refuses and names its single-mode siblings. Pass the person that message, write nothing, and ask which sibling to import. Import one only after they answer.
3. **A theme the app won't paint:** the importer runs the full check on what it would write. When it finds errors it exits 1, lists every error line and writes nothing, and no flag bypasses that. Pass on the lines, and offer another theme (`list` finds one). Do not fix the theme by hand.
4. **A file that exists:** the importer refuses without `--force`. Pick a new id with `--id`, or ask the person which they want. Never pass `--force` unasked.
5. **Read the output.** A write prints `wrote <path>`, then `N warnings`, then `next:`. The warning count is the library theme's own look: keep it, and list the warnings only when the person asks (`inspect` and the Validator show them). Pass on every `note:` line. For the Flat text note, see "Dim thinking text".
6. **Ask for the reload** as in "After you save".

## Workflow: edit a theme with Recolor

Recolor edits a theme of either form and writes a new one. A computed-form theme (any bundled theme, any import) keeps every slot your edit doesn't touch. An anchor, a role or a git color moves the slots that belong to it. A colors-form theme gets only the color roles you name.

```
node "<scripts>/recolor-theme.mjs" <base> [--edits <file>] [--set <key>=<value>]... [--from-theme <donor>] [--roles <anchor,...>] --id <new-id> --data "<data>" [--label <text>] [--force] [--dry-run]
```

`<base>` and `<donor>` are each a path or an id. Pass `--label` with a new label and tell the person the label, so `/theme-hub` doesn't list two themes with one label. The base can be a bundled theme: Recolor never writes to it. Exit 0 wrote (on `--dry-run`, would write), 1 refused, 64 bad usage (no source given, `--roles` without `--from-theme`, an empty `--roles` or an empty item in it, a name in `--roles` that is no anchor, a `--set` with no `=`, no `--id`, or no `--data`).

1. **Find the keys.** When the person names a part of the app, or a color by where they see it, look the key up first: see "Find the color of a part of the app".
2. **Pick the sources.** Give at least one of these, alone or mixed. They add keys to one edit, and a key named by two sources, or twice by `--set`, refuses the run (exit 1) with the key and both sources: give each key once.
   - **`--set <key>=<value>`:** one six-digit hex per flag. Prefer it for a few colors. The keys are below. Example: `--set accent=#4488ff`.
   - **`--edits <file>`:** for many keys at once. Write it with the Write tool in a scratch folder, such as `recolor-edits.json`: one flat JSON object of key to hex, with at least one key and nothing nested.
   - **`--from-theme <donor>`:** copies the donor's painted value of each anchor `--roles` names, which is what the app paints, whatever the donor's form. `--roles` is a comma list of anchors, by default `text-secondary,text-muted`; `text-primary` is copied only when named. The donor must have the base's mode: a light donor into a dark base refuses (exit 1) and names both modes. The report names the donor and each hex copied.
3. **Preview** with `--dry-run` before any edit the person hasn't seen, and when they ask "what would that change". It runs every step but the write, prints the full report under `dry run: nothing was written`, and writes no file. Its exit code is the real run's: 1 where the real run would refuse, an existing file without `--force` included. Run it again without `--dry-run` once the person agrees.
4. **Run Recolor.** It writes straight to the user themes folder and prints `wrote <path>`.
5. **Tell the person what changed**, from the report (see "Reading a Recolor report"). If the theme has a `terminal` block, say here that it did not follow the Recolor: terminal colors, text included, keep the base's.
6. **Ask for the reload** as in "After you save".

- **A file that exists:** Recolor refuses without `--force`. Pick a new id, or ask the person. Never pass `--force` unasked.
- **In place:** recolor a theme in place only when the person asks to change one of their own user themes: the same id with `--force`, in the user themes folder only. Never use a bundled id this way.
- **On a refusal (exit 1):** stop. Tell the person what Recolor said, write no file, and change no color they didn't ask about. Do not rebuild the theme by hand or try other values on your own. On a colors-form theme, a refusal that says one text color is lighter than another has a fix to offer: see "Text order".

### Edit keys

`--set` and the edit file take the same keys, each with one six-digit hex.

- **`surface-0` to `surface-3`, `text-primary`, `text-secondary`, `text-muted`** (the anchors): in a computed theme, each sets its gray stop, and the change fades out over the stops up to the next anchor on each side. Every other gray stop stays. In a colors-form theme, each sets the color role of that name.
- **`accent`, `danger`, `success`, `warning`, `pro`:** the hex is a seed. In a computed theme it becomes the role's fill exactly, and the role's hover, `on` color and other shades are made to match it. In a colors-form theme it replaces the role's hex.
- **`git.added`, `git.removed`, `git.modified`, `git.merged`, `git.closed`, `git.conflicting`, `git.draft`:** in a computed theme `git.added` and `git.modified` also move their fills.
- **Any slot by its name,** such as `gray-200`, `role-accent-300` or `role-warning-fill`: computed theme only. It changes that slot and nothing else, and it wins over an anchor, a role or a git color in the same run.

### Pale role colors

A role's fill is the color the person named, even a pale one. Two things can follow:

- **A new warning about `switch-knob` or another part on the fill:** the app draws light parts on that color, so a pale `accent` can hide the knob of a switch that is on. Tell the person, and offer a deeper shade.
- **A note that the fill is not the color asked for:** the app would refuse the whole theme with it, so Recolor used the nearest shade of it that paints. This happens with `warning`, most often a pale one. Tell the person both hexes.

### Text order

In a computed theme each text anchor moves alone, in any order: on a flat theme (Mocha), `--set text-secondary=#a6adc8` leaves `text-muted` at the lighter `#cdd6f4`. Placeholders then look brighter than thinking text, so offer to set `text-muted` too.

In a colors-form theme the order is fixed: `text-primary` is the strongest, then `text-secondary`, then `text-muted`. A value that breaks it refuses, and names the pair, each with its gray stop and hex. Set the neighbor in the same run: `--set text-secondary=#bac2de --set text-muted=#a6adc8`. `--from-theme` with its default roles already sets both. Read the base's values with `inspect` before a text edit.

### Moving one text tier: gray slots

A gray slot is no anchor, so nothing fades: only the slots you name change. Use them to change one tier of text and leave the rest. These slots dim Mocha's `text-secondary` and `text-muted` and the steps between, and keep the darker grays:

```json
{
  "gray-60": "#ccd5f3", "gray-70": "#cad3f1", "gray-80": "#c9d2f0", "gray-90": "#c8d1ee",
  "gray-100": "#c7cfed", "gray-150": "#c0c9e5", "gray-200": "#bac2de", "gray-250": "#b5bdd8",
  "gray-300": "#b0b7d3", "gray-350": "#abb2cd", "gray-400": "#a6adc8"
}
```

`node "<scripts>/recolor-theme.mjs" catppuccin-mocha --edits recolor-edits.json --id <new-id> --label <new label> --data "<data>"` changes exactly those 11 slots. A colors-form theme has no slots, so Recolor refuses them there.

### A colors-form base

Recolor writes the colors form back and keeps `schema`, `id`, `label`, `mode`, `description`, `author`, `codeTheme`, `contrast`, `bubbles`, `terminal` and `source`. Its report lists `changed N color roles:`, one line per role as `key: old -> new`, where `(unset)` stands for an optional key the base left out. The terminal note stays.

### Reading a Recolor report

The report holds, in this order: `copied from <donor>: ...` (with `--from-theme`), the changed slots or color roles, `warnings: N new, M gone, K kept`, each new warning in full, each gone warning in full, the notes, and `next:`. Pass on:

- **Warnings:** the new ones and the gone ones, and the kept count. Kept warnings appear only as the count: they are the base's own.
- **Every note.** A `note:` line says the terminal block did not follow the recolor, or that a role's fill is not the color asked for (see "Pale role colors").
- **The Flat text note,** the last line, with its recipe: see "Dim thinking text".

## Dim thinking text

A theme has Flat text when its `text-primary` and `text-secondary` paint one color. Thinking, tool rows and tool output then look like body text. The four Catppuccin themes and `vscode-light-modern` are this way. Import and Recolor end their report with a Flat text note when the theme they wrote has it; `inspect` shows it too. Tell the person, and offer a recipe. The bases in the recipes below are bundled. For another library theme, import it first.

- **Dark, `catppuccin-mocha-alt`:** `text-secondary` `#bac2de` and `text-muted` `#a6adc8`, Catppuccin Mocha's Subtext1 and Subtext0.

  `node "<scripts>/recolor-theme.mjs" catppuccin-mocha --set text-secondary=#bac2de --set text-muted=#a6adc8 --id catppuccin-mocha-alt --label "Catppuccin Mocha Alt" --data "<data>"`
- **Light, `catppuccin-latte-alt`:** `text-secondary` `#5c5f77` and `text-muted` `#6c6f85`, Catppuccin Latte's Subtext1 and Subtext0.

  `node "<scripts>/recolor-theme.mjs" catppuccin-latte --set text-secondary=#5c5f77 --set text-muted=#6c6f85 --id catppuccin-latte-alt --label "Catppuccin Latte Alt" --data "<data>"`
- **Another flat theme:** the same command with two dimmer colors from that theme's own palette, `text-secondary` first and `text-muted` dimmer still. If you can't tell which colors, ask the person. Preview with `--dry-run`.
- **Copy text colors from theme X:** `--from-theme` copies the donor's text colors into a base of the same mode.

  `node "<scripts>/recolor-theme.mjs" catppuccin-mocha --from-theme github-dark-default --id catppuccin-mocha-github-text --label "Catppuccin Mocha GitHub Text" --data "<data>"`

  A copy with the default roles leaves the base's `text-primary`, so it never writes Flat text. To copy a flat donor's look, name all three anchors: `--roles text-primary,text-secondary,text-muted`.

## Naming

- **Id:** at most 32 characters, as in "Theme file". A new theme gets a new id.
- **`-alt`:** a theme whose text is dimmed, such as `catppuccin-mocha-alt`.
- **`<base>-<donor family>-text`:** a text copy, such as `catppuccin-mocha-github-text`. Use the donor's family name, not its full id: `catppuccin-mocha-github-dark-default-text` has 41 characters and overflows the limit.
- **Other edits:** the base's id plus the change, such as `mocha-frost`.

## Workflow: a colors-form copy

Only when the person asks for a `colors` copy of a `computed` theme, run:

`node "<scripts>/import-theme.mjs" convert <file> --id <new-id> --data "<data>" [--label <text>] [--force]`

Convert writes a `colors` copy under the new id into the user themes folder, after the full check, and prints the contrast warnings it found. Pass `--label` when the person gives a name, or when an earlier copy of the same theme has the default label. Without it the label is `Converted from <old label>`. Tell the person the label, and that surfaces, text and git colors come back exactly, but `accent`, `danger`, `success`, `warning` and `pro` are estimates read from each role's fill shade, so those may shift a little. A file that exists refuses without `--force`: new id or ask, never `--force` unasked. Ask for the reload as in "After you save". Convert refuses a theme it cannot reproduce (exit 1), as `catppuccin-frappe` and `tokyo-night` do: pass on what it said, write no file, and offer Recolor for edits to that theme.

## Cautions

- **Uninstall deletes user themes.** They live in theme-hub's data folder, which the last uninstall removes unless the person passes `--keep-data`. Say so when they save their first theme, and again before any uninstall you run for them.
- **Delete a user theme file only when the person asks.** Never as cleanup after a failed attempt on a file they saved earlier.
- **Never leave an exit-1 file in the user themes folder.** The scripts write only what passes their check; a hand-written file is validated in a scratch folder first.
- **Updates keep user themes.** Only an uninstall removes them.
- **Exit 70 from any of the five scripts:** the script has a bug. Give the person the message, change no theme because of it, and don't run the script again with other values.
