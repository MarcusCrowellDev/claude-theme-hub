// Tests of the text of theme-hub's skills: that it fits every system and every marketplace.
// Run: node --test tests/skills.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file.

import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const SKILLS = ['theme-maker', 'style-maker']
const textOf = skill => readFileSync(`${root}skills/${skill}/SKILL.md`, 'utf8')

test('a skill has no backslash, no home folder and no marketplace name in a path', () => {
  for (const skill of SKILLS) {
    const text = textOf(skill)

    assert.doesNotMatch(text, /\\/, `${skill}: a backslash path works on Windows only`)
    assert.doesNotMatch(text, /~\/|\.claude\//, `${skill}: the Claude config folder can be anywhere`)
    assert.doesNotMatch(text, /plugins\/data|theme-hub-[a-z]*(?:sandbox|mods)/, `${skill}: the data folder's name holds the marketplace's name`)
    assert.match(text, /\$\{CLAUDE_PLUGIN_DATA\}/, skill)
  }
})

test('every path a skill gives from the plugin folder exists', () => {
  for (const skill of SKILLS) {
    const paths = [...textOf(skill).matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]+)/g)].map(match => match[1])

    assert.ok(paths.length >= 2, skill)
    for (const path of paths) {
      assert.ok(existsSync(`${root}${path}`), `${skill}: ${path}`)
    }
  }
})

test('every command a skill gives quotes the script, which exists, and passes the data folder to each script that takes it', () => {
  for (const skill of SKILLS) {
    const commands = textOf(skill).match(/node "?<scripts>[^`\n]*/g) ?? []

    assert.ok(commands.length > 0, skill)
    for (const command of commands) {
      const script = /^node "<scripts>\/([a-z-]+\.mjs)" /.exec(command)?.[1]

      assert.ok(script !== undefined && existsSync(`${root}scripts/${script}`), command)
      assert.equal(command.includes(' --data "<data>"'), !script.startsWith('validate-'), command)
    }
  }
})
