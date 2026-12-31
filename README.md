# Theme Hub

**Pick a theme for Claude Code, then ask Claude to make it yours.** Theme Hub comes with 17 themes, switches between them at once, and lets you change the colors and the look of the text by saying what you want.

![The same Claude Code conversation shown in four themes in turn: dark blue, white, dark olive and cream](docs/media/theme-hub.gif)

Theme Hub is a mod for the Claude Code desktop app. Its colors, but not its fonts, also work in the terminal.

## Install

In a Claude Code terminal session, or in the shell with `claude plugin` in place of `/plugin`:

```
/plugin marketplace add MarcusCrowellDev/marcusmods
/plugin install theme-hub@marcusmods
/reload-plugins
```

The desktop app reads the same settings, so the mod works there too, from the next session on. When Theme Hub starts, the app turns to Catppuccin Mocha, a dark theme. Run `/theme-hub` to see the others.

The install can print a warning that "a hook may approve or rewrite every tool call before you're asked". Claude Code shows it because it couldn't check the mod's code. Theme Hub has no such hook: it never sees, approves or changes a tool call. [What it can reach](#what-it-can-reach) says what it does and how to check that yourself.

You need Claude Code 2.1.333 or later. That is the oldest version its automated tests passed on, and 2.1.323 is too old. It has been used by hand on 2.1.358.

## Themes

Switch with `/theme-hub <id>`, such as `/theme-hub github-light-default`. Your other open sessions follow within a few seconds.

| Family | Dark | Light |
|---|---|---|
| **Catppuccin** | `catppuccin-mocha`, `catppuccin-macchiato`, `catppuccin-frappe` | `catppuccin-latte` |
| **GitHub** | `github-dark-default`, `github-dark-colorblind` | `github-light-default`, `github-light-colorblind` |
| **VS Code** | `vscode-dark-modern`, `vscode-abyss`, `vscode-kimbie-dark`, `vscode-monokai`, `vscode-solarized-dark`, `vscode-tomorrow-night-blue` | `vscode-light-modern`, `vscode-quiet-light`, `vscode-solarized-light` |

![One Claude Code conversation in six themes, three dark and three light, each labeled with its theme name](docs/media/themes.png)

The line above the prompt in these pictures is another mod of mine, [bck](https://github.com/MarcusCrowellDev/claude-bck).

## Make it yours

This is what Theme Hub is for. No theme gets everything right for everyone, so tell Claude what to change:

- "Take catppuccin-mocha, make it bluer, and save it as mocha-frost."
- "Thinking text looks the same as replies. Can you dim it?"
- "Make the side bar bluer. What else would change?"
- "Copy the text colors of github-dark-default into vscode-abyss."
- "Import tokyo-night."

Claude saves a new theme and never changes the ones that come with the mod. It checks each theme before saving it, so one that the app would refuse is never written. Then run `/theme-hub <id>` to switch to it.

**To import a theme,** first add the library it comes from, with over 900 themes: `/plugin marketplace add Skynettheone/claude-themes`. You don't need to install anything from it.

**You need [Node.js](https://nodejs.org)** to make or import themes and styles, but not to switch between them.

## Styles

A style sets the fonts, sizes and spacing of the conversation, and works with any theme. One comes with the mod: `/theme-hub style marcus`, with 16-pixel text, roomy lines and monospaced tool rows. No style is on at first.

Ask Claude for your own: "Make the text a larger serif with roomy lines and save it as cozy."

A style picks from five kinds of font: sans, serif, mono, code and cursive. It can't use a font by its name, and it doesn't change the font of code blocks.

Styles work in the desktop app only.

## In the terminal

1. **Run `/theme`** and pick `theme-hub`.
2. **If it isn't in the list,** restart Claude Code once, so that it finds the new theme file.

From then on, the terminal follows each switch. A theme that you make from another one keeps the terminal colors of the original.

## Commands

| Command | Does |
|---|---|
| `/theme-hub` | Lists the themes and marks the active one |
| `/theme-hub <id>` | Switches to a theme |
| `/theme-hub check [id]` | Lists every problem in one theme, or in all |
| `/theme-hub reload` | Looks for new and changed files, but applies nothing. After a change to the active theme, run `/theme-hub <id>` again |
| `/theme-hub style` | Lists the styles |
| `/theme-hub style <id>`, `/theme-hub style off` | Switches to a style, or turns it off |
| `/theme-hub style check [id]` | Lists every problem in one style, or in all |

## Settings

Run `/plugin configure theme-hub@marcusmods` in a terminal session. The desktop app uses the same settings.

| Setting | Default | Does |
|---|---|---|
| `appliedMessage` | `on` | Says when a theme or style was applied. With `off`, a switch that worked gives no reply, and only warnings and refusals show |
| `contrastWarning` | `on` | Mentions how many color pairs in a theme have low contrast. `off` leaves that out everywhere, also in `/theme-hub check` |

## What it can reach

Mods aren't sandboxed: they run inside Claude Code with your permissions. Here is what Theme Hub does with them.

- **It reads** theme and style files: its own, and yours in its data folder.
- **It writes** one file, `themes/theme-hub.json` in your Claude config folder, for the terminal. It also saves which theme and style you picked.
- **It sees what you type in a terminal's prompt box,** to complete `/theme-hub` commands. It uses nothing else you type and keeps none of it.
- **It doesn't see** Claude's replies or tool calls.
- **It makes no network requests, calls no model and starts no programs.**
- **Its two skills are used by Claude,** when you ask for a theme or a style. Claude then runs the scripts in this repository with Node.js, and saves your themes and styles in the data folder. That uses tokens like any other request.

You can check this yourself: `claude plugin validate` on a copy of this repository lists everything the mod listens to and calls.

## Where it works

| | State |
|---|---|
| Desktop app on Windows | Tested |
| Terminal on Windows | Tested. Colors only |
| macOS and Linux | Automated tests pass. Nobody has checked how it looks there yet |
| VS Code and phones | Not tested |

It should run on macOS and Linux as it is. If you try it there, please [open an issue](https://github.com/MarcusCrowellDev/claude-theme-hub/issues) and say how it looks, with a screenshot if you can.

Claude Code doesn't run mods in the desktop app's WSL sessions, or in its SSH sessions when they are installed only on your computer.

## Limits

- **The bundled themes are unchanged imports.** In most of them, some parts of the app are hard to tell apart. In the four Catppuccin themes and `vscode-light-modern`, thinking and tool text look like replies. Ask Claude to fix what bothers you: see [Make it yours](#make-it-yours).
- **Contrast warnings are normal.** Every bundled theme has some. They are the theme's own look, and nothing is broken.
- **One theme mod at a time.** When another mod sets or clears the theme, Theme Hub steps aside in that session and says so. `/theme-hub <id>` takes over again.
- **An accessibility font** that you chose in the app's settings wins over a style.

## If something is wrong

- **Nothing changed:** run `/theme-hub`. If the command doesn't exist, check that you have Claude Code 2.1.333 or later, and run `/reload-plugins`.
- **Your version:** in the desktop app, type `/status` in a session and read the **Claude Code** row. The app has its own copy of Claude Code, so `claude --version` tells you only the terminal's version.
- **A theme is invalid:** `/theme-hub check <id>` says why.
- **The terminal kept its colors:** see [In the terminal](#in-the-terminal).

## Update or remove

In your shell:

```
claude plugin update theme-hub@marcusmods
claude plugin disable theme-hub@marcusmods
claude plugin uninstall theme-hub@marcusmods --keep-data
```

**Uninstalling deletes the themes and styles you made,** unless you pass `--keep-data`. The terminal's theme file stays behind: pick another theme in `/theme`, then delete `themes/theme-hub.json` from your Claude config folder. If the desktop app keeps the colors in a new session, open its **Settings**, search for `code appearance`, open the result and select **Remove colors**.

An update loads in your next session, or in an open one after `/reload-plugins`. Updates don't come by themselves unless you turn on auto-update for `marcusmods`, under **Marketplaces** in `/plugin`.

## For mod authors

Your mod can use the colors of the active theme. Theme Hub may be missing or off, so keep colors of your own to fall back on:

```ts
let colors = MY_COLORS
try {
  // @ts-expect-error theme-hub is optional, so it has no types here
  const published = await $.themeHub.published({})
  if (published !== undefined) colors = { ...colors, accent: published.colors.accent }
} catch {
  // Theme Hub is missing or off: keep my own colors.
}
```

The whole interface, and how to follow a switch, is in [`types/index.d.ts`](types/index.d.ts).

## Inspired by

- **[Claude Themes](https://claude-themes.skynettheone.me) by Skynettheone:** a library of over 900 color themes for Claude Code. The 17 bundled themes come from it, and so does every theme you import.

## My other mods

- **[holodeck](https://github.com/MarcusCrowellDev/claude-holodeck):** a live dashboard of your context, limits, permission checks and subagents.
- **[bck](https://github.com/MarcusCrowellDev/claude-bck):** what each turn cost, and how long your prompt cache stays warm.

Both take their colors from Theme Hub, and work without it.

## License

[MIT](LICENSE), copyright (c) 2026 Marcus G Crowell. The bundled themes and the color helper are other people's work: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

This is an unofficial project. Anthropic didn't make it and doesn't endorse it.
