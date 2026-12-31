# Security

## Report a problem

Please report security problems in private, through [GitHub's report form](https://github.com/MarcusCrowellDev/claude-theme-hub/security/advisories/new), and not in a public issue. One person maintains this project, so there is no promised response time.

Only the latest release is supported.

## What this mod can do

Mods aren't sandboxed: Theme Hub runs inside Claude Code with your permissions. It reads and writes theme files, and its skills have Claude run the scripts in this repository with Node.js. It makes no network requests and doesn't see Claude's replies or tool calls.

The full list is in the README, under [What it can reach](README.md#what-it-can-reach). To check it yourself, run `claude plugin validate` on a copy of this repository.
