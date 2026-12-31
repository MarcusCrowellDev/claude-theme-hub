# Third-party notices

theme-hub's own code is under the MIT license in `LICENSE`. The files below hold other people's work.


## Themes

The colors of these themes come from open-source VS Code themes, by way of the claude-themes-library. All of them are under the MIT license, whose text is at the end of this file.

- **claude-themes-library:** https://github.com/Skynettheone/claude-themes, Copyright (c) 2026 Claude Themes contributors. Every file in `bundled-themes/` is an unchanged import from it. So are the files in `tests/fixtures/` named below, and `tests/fixtures/library/` holds a small part of it.
- **Catppuccin:** https://github.com/catppuccin/vscode, Copyright (c) 2021 Catppuccin.
  - Bundled: `catppuccin-frappe.json`, `catppuccin-latte.json`, `catppuccin-macchiato.json`, `catppuccin-mocha.json`.
  - For the tests: `tests/fixtures/catppuccin-mocha.json` and `tests/fixtures/library/themes/catppuccin/`.
- **GitHub Theme:** https://github.com/primer/github-vscode-theme, Copyright (c) 2020 Primer.
  - Bundled: `github-dark-colorblind.json`, `github-dark-default.json`, `github-light-colorblind.json`, `github-light-default.json`.
  - For the tests: `tests/fixtures/library/themes/github/`.
- **Visual Studio Code:** https://github.com/microsoft/vscode, Copyright (c) 2015 - present Microsoft Corporation.
  - Bundled: `vscode-abyss.json`, `vscode-dark-modern.json`, `vscode-kimbie-dark.json`, `vscode-light-modern.json`, `vscode-monokai.json`, `vscode-quiet-light.json`, `vscode-solarized-dark.json`, `vscode-solarized-light.json`, `vscode-tomorrow-night-blue.json`.
- **Colorsublime Themes:** https://github.com/Colorsublime/Colorsublime-Themes, Copyright (c) 2015 Colorsublime.com. Visual Studio Code took the seven of its themes above from there: all but Dark Modern and Light Modern.
- **Night Coder:** https://github.com/a5hk/night-coder, Copyright (c) 2023 a5hk.
  - For the tests: `tests/fixtures/night-coder-ember.json`, `tests/fixtures/library/themes/community/` and, changed, `tests/fixtures/library/themes/broken/` and the `tests/fixtures/computed-*.json` files.


## make-colors

`hooks/make-colors.js` and `hooks/make-colors.d.ts` are Anthropic's. They are unchanged copies of the color helper in Claude Code's `plugin-authoring` skill, which [Anthropic's docs](https://code.claude.com/docs/en/plugins/mods/interface) tell mod authors to copy into a mod. They carry no license of their own, and theme-hub's MIT license does not cover them.

`scripts/token-graph.js` is Anthropic's too: it is a copy of the two token tables in `make-colors.js`, on the same terms.


## The MIT license

This text applies to each of the themes above, with its own copyright line.

> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.
