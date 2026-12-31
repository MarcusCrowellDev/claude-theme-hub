// What the script tests share: the program run, a data folder path, temp folders with their cleanup, JSON files, the
// message of a refusal, and the paths of the fixtures, the fixture library, the bundled themes
// and the theme Validator. It holds no tests, and its name keeps it out of both runners.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after } from 'node:test'
import { fileURLToPath } from 'node:url'

import { Refusal } from '../scripts/script-run.mjs'

export const validator = fileURLToPath(new URL('../scripts/validate-theme.mjs', import.meta.url))
export const fixtureFile = name => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))
export const library = fileURLToPath(new URL('./fixtures/library/', import.meta.url))
export const bundled = name => fileURLToPath(new URL(`../bundled-themes/${name}`, import.meta.url))
export const bundledDir = fileURLToPath(new URL('../bundled-themes/', import.meta.url))

// Every folder temp() makes, removed when the test file's tests end.
const made = []
export const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'theme-hub-test-'))

  made.push(dir)

  return dir
}

after(() => {
  for (const dir of made) {
    rmSync(dir, { recursive: true, force: true })
  }
})

/**
 * The path of a data folder as Claude Code lays one out, `<config>/plugins/data/<plugin id>`, in
 * a new temp config folder. Only the config folder is made. The id's marketplace is no real one.
 */
export const newDataFolder = () => join(temp(), 'plugins', 'data', 'theme-hub-any-market')

export const readJson = path => JSON.parse(readFileSync(path, 'utf8'))
export const files = dir => readdirSync(dir).sort()

/** The message of the Refusal that `work` throws; fails with `none` when it throws none, and fails on any other error. */
export function refusal(work, none = 'no refusal') {
  try {
    work()
  } catch (error) {
    assert.ok(error instanceof Refusal, error.stack)

    return error.message
  }

  return assert.fail(none)
}

/**
 * Writes `value` to the file `name` in `folder`, a new temp folder by default, and answers the
 * path. A string is written as it is, and anything else as JSON.
 */
export function jsonFile(value, name = 'file.json', folder = temp()) {
  const path = join(folder, name)

  writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value, null, 2))

  return path
}

/**
 * Runs the Node script at `path` with `home` as its home folder and `cwd` as its working
 * folder. Every run gets an empty home unless the test gives one, so it never reads or writes
 * the person's own themes. The working folder is the system's temp folder by default, so the
 * script cannot lean on it. The project path has a space, so `args` is an array. Answers the
 * exit code, stdout, stderr and the working folder, as `{ status, out, err, cwd }`.
 */
export function runScript(path, args, { home = temp(), cwd = tmpdir() } = {}) {
  const env = { ...process.env, USERPROFILE: home, HOME: home }
  const result = spawnSync(process.execPath, [path, ...args], { encoding: 'utf8', cwd, env })

  return { status: result.status, out: result.stdout, err: result.stderr, cwd }
}
