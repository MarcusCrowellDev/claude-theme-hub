# Contributing

Issues and pull requests are welcome. For a larger change, please open an issue first.

## Try your copy

```
git clone https://github.com/MarcusCrowellDev/claude-theme-hub
cd claude-theme-hub
claude --plugin-dir .
```

This loads your copy for one session, in place of an installed Theme Hub. It uses a data folder of its own, so the themes you made don't show in it. After a change, run `/reload-plugins`.

## Before a pull request

These must pass:

```
claude plugin validate --strict .
claude plugin test .
node --test "tests/*.test.mjs"
```

[CI](.github/workflows/ci.yml) runs them on Windows, macOS and Linux. It also runs the tests on the oldest Claude Code version that Theme Hub supports.

## Good to know

- **[`MAP.md`](MAP.md)** says what each file does. Update it when you add or change one.
- **Bundled themes** are unchanged imports from the claude-themes-library. A new one also needs its source and license in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
- **`hooks/make-colors.js`** is Anthropic's. Never edit it.
- **The oldest supported version** is in two places: `engines` in `.claude-plugin/plugin.json`, which CI reads, and the README. Change them together.
- **The README** says what the mod can reach. Update it when a change adds a hook or a call.
- **`CHANGELOG.md`:** add a line for anything a user would notice, under **Unreleased** at the top. Add that heading if it is missing.
