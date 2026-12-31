// Tests for scripts/script-files.mjs, called directly on files in a temp folder.
// Run: node --test tests/script-files.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file. Each
// fault of a read, the output path check or the write checks the whole message and that it
// is a Refusal.

import assert from 'node:assert/strict'
import { cpSync, existsSync, linkSync, mkdirSync, readFileSync, readdirSync, rmdirSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { BUNDLED_THEMES, checkOutputPath, filesToCheck, readJson, readText, writeTheme } from '../scripts/script-files.mjs'
import { Refusal } from '../scripts/script-run.mjs'
import { DENIED, NEEDS_DENY, WINDOWS_ONLY, withDenied } from './deny-kit.mjs'
import { bundledDir, jsonFile, temp } from './script-kit.mjs'

const BOM_ADVICE = 'the file starts with a byte order mark; save it as UTF-8 without BOM'
const FOLDER_REASON = 'EISDIR: illegal operation on a directory, read'

const root = temp()

/** Writes `text` as it is to a file in the temp folder; answers the path. */
const fileOf = (name, text) => jsonFile(text, name, root)

/** Asserts that `read` throws a Refusal whose whole message is `message`. */
function assertRefuses(read, message) {
  assert.throws(read, error => {
    assert.ok(error instanceof Refusal, error.stack)
    assert.equal(error.message, message)

    return true
  })
}

// ---- readText ----

test('readText answers the text of a file as it is', () => {
  assert.equal(readText(fileOf('good.ts', 'const a = 1\r\n// \u00e9\n'), 'the theme file'), 'const a = 1\r\n// \u00e9\n')
  assert.equal(readText(fileOf('empty.ts', ''), 'the theme file'), '')
})

test('readText refuses a missing file as one that does not exist', () => {
  const path = join(root, 'no-such-file.ts')

  assertRefuses(() => readText(path, 'the theme file'), `the theme file ${path} does not exist`)
})

test('readText refuses a folder as a file it cannot read', () => {
  assertRefuses(() => readText(root, 'the theme file'), `cannot read the theme file ${root}: ${FOLDER_REASON}`)
})

test('readText refuses a file that starts with a byte order mark as one it cannot read', () => {
  const path = fileOf('marked.ts', '\uFEFFconst a = 1\n')

  assertRefuses(() => readText(path, 'the theme file'), `cannot read the theme file ${path}: ${BOM_ADVICE}`)
})

// ---- readJson ----

test('readJson answers the parsed value of a JSON file', () => {
  assert.deepEqual(readJson(fileOf('good.json', '{ "id": "x", "list": [1, null] }\n'), 'the edit file'), { id: 'x', list: [1, null] })
  assert.equal(readJson(fileOf('null.json', 'null'), 'the edit file'), null)
})

test('readJson refuses a missing file as one that does not exist', () => {
  const path = join(root, 'no-such-file.json')

  assertRefuses(() => readJson(path, 'the edit file'), `the edit file ${path} does not exist`)
})

test('readJson refuses a folder as a file it cannot read', () => {
  assertRefuses(() => readJson(root, 'the edit file'), `cannot read the edit file ${root}: ${FOLDER_REASON}`)
})

test('readJson refuses bad JSON with the parse reason', () => {
  const text = '{ not json'
  const path = fileOf('bad.json', text)
  let reason

  // The reason is Node's own text, which changes between versions.
  try {
    JSON.parse(text)
  } catch (error) {
    reason = error.message
  }
  assertRefuses(() => readJson(path, 'the edit file'), `the edit file ${path} is not valid JSON: ${reason}`)
})

test('readJson puts a parse reason that quotes line breaks on one line', () => {
  const text = '{\n  "a": x\n}'
  const path = fileOf('lines.json', text)
  let reason

  try {
    JSON.parse(text)
  } catch (error) {
    reason = error.message
  }
  assert.match(reason, /\n/, 'Node quotes the line breaks around the fault')
  assertRefuses(() => readJson(path, 'the edit file'), `the edit file ${path} is not valid JSON: ${reason.replace(/\s+/g, ' ')}`)
})

// Node quotes only a few characters around a fault, so no file here gives a reason long enough
// to cut: the parse is replaced.
test('readJson cuts a long parse reason to 157 characters and "..."', t => {
  const path = fileOf('long.json', '{}')

  t.mock.method(JSON, 'parse', () => {
    throw new SyntaxError('x'.repeat(161))
  })
  assertRefuses(() => readJson(path, 'the edit file'), `the edit file ${path} is not valid JSON: ${'x'.repeat(157)}...`)
})

test('readJson refuses a file that starts with a byte order mark as JSON that is not valid', () => {
  const path = fileOf('marked.json', '\uFEFF{ "id": "x" }\n')

  assertRefuses(() => readJson(path, 'the edit file'), `the edit file ${path} is not valid JSON: ${BOM_ADVICE}`)
})

// ---- checkOutputPath ----
// These tests only call the check: none writes to the bundled themes folder.

const insideMessage = out => `${out} is inside the mod's bundled-themes folder, which theme-hub's scripts never write to`
const bundledBare = bundledDir.replace(/[\\/]+$/, '')

test('BUNDLED_THEMES is the mod bundled-themes folder', () => {
  assert.equal(BUNDLED_THEMES, bundledDir)
})

test('checkOutputPath answers <out>/<id>.json for a free path: a missing folder and a sibling of the bundled themes folder included', () => {
  for (const out of [root, join(root, 'not', 'there', 'yet'), `${bundledBare}-2`, join(bundledDir, '..', '..x')]) {
    for (const force of [false, true]) {
      assert.equal(checkOutputPath(out, 'free', force), join(out, 'free.json'))
    }
  }
  assert.equal(existsSync(join(root, 'not')), false)
})

// The drive need not exist.
test('checkOutputPath allows an output folder on another drive than the bundled themes folder', () => {
  const drive = bundledDir.toUpperCase().startsWith('Z:') ? 'Y:' : 'Z:'
  const out = `${drive}\\theme-hub-other-drive`

  assert.equal(checkOutputPath(out, 'free', false), join(out, 'free.json'))
})

test('checkOutputPath refuses an existing file without --force, and answers its path with it', () => {
  const path = fileOf('taken.json', '{}')

  assertRefuses(() => checkOutputPath(root, 'taken', false), `${path} already exists; pass --force to replace it`)
  assert.equal(checkOutputPath(root, 'taken', true), path)
})

test('checkOutputPath refuses the bundled themes folder and what is inside it, with or without --force', () => {
  // A folder whose name starts with ".." is inside too, though its relative path starts like the parent's.
  const folders = [bundledDir, join(bundledDir, 'sub'), join(bundledDir, '..x'), [bundledBare, '..', 'bundled-themes'].join(sep)]
  const inCapitals = bundledDir.toUpperCase()

  // On Linux, capitals name another folder.
  if (existsSync(inCapitals)) {
    folders.push(inCapitals)
  }

  for (const out of folders) {
    for (const force of [false, true]) {
      assertRefuses(() => checkOutputPath(out, 'new-theme', force), insideMessage(out))
    }
  }
})

test('checkOutputPath refuses the \\\\?\\ spelling of the bundled themes folder and of what is inside it', WINDOWS_ONLY, () => {
  for (const out of [`\\\\?\\${bundledBare}`, `\\\\?\\${join(bundledDir, 'sub', 'deeper')}`]) {
    for (const force of [false, true]) {
      assertRefuses(() => checkOutputPath(out, 'new-theme', force), insideMessage(out))
    }
  }
})

test('checkOutputPath refuses a link to the bundled themes folder, and new folders under that link, with or without --force', t => {
  const holder = temp()
  const link = join(holder, 'link')

  // A junction needs no elevation on Windows; other systems ignore the type.
  symlinkSync(bundledDir, link, 'junction')
  // The link alone is removed, never what it points to: rmdirSync fails on a folder that is not empty.
  t.after(() => {
    unlinkSync(link)
    rmdirSync(holder)
  })
  for (const out of [link, join(link, 'newsub'), join(link, 'newsub', 'deeper')]) {
    for (const force of [false, true]) {
      assertRefuses(() => checkOutputPath(out, 'new-theme', force), insideMessage(out))
    }
  }
})

/**
 * A copy of the script files module and the hooks it imports, in a new temp folder, with a
 * folder `sub` inside its own bundled themes folder. The mod's own folder stays untouched.
 * `scripts` holds the copy's exports and the `Refusal` of the copy's run module.
 */
async function modCopy() {
  const mod = temp()
  const sub = join(mod, 'bundled-themes', 'sub')

  mkdirSync(sub, { recursive: true })
  for (const part of ['scripts', 'hooks']) {
    cpSync(fileURLToPath(new URL(`../${part}`, import.meta.url)), join(mod, part), { recursive: true })
  }
  const load = name => import(pathToFileURL(join(mod, 'scripts', name)).href)
  const scripts = { ...(await load('script-files.mjs')), Refusal: (await load('script-run.mjs')).Refusal }

  return { mod, sub, scripts }
}

/** Asserts that the copy's check refuses `out` as inside its bundled themes folder. */
function assertInside(scripts, out, id = 'new-theme') {
  for (const force of [false, true]) {
    assert.throws(() => scripts.checkOutputPath(out, id, force), { constructor: scripts.Refusal, message: insideMessage(out) })
  }
}

// Only a resolved link shows that this one is inside: what holds the link is outside.
test('checkOutputPath refuses a link to a folder inside the bundled themes folder', async () => {
  const { mod, sub, scripts } = await modCopy()
  const link = join(mod, 'link')

  symlinkSync(sub, link, 'junction')
  for (const out of [link, join(link, 'newsub')]) {
    assertInside(scripts, out)
  }
})

const leadsMessage = path => `${path} leads to a file in the mod's bundled-themes folder, which theme-hub's scripts never write to`

/** Asserts that the copy's check refuses the theme file `<out>/<id>.json` as one that leads into its bundled themes folder. */
function assertLeadsInside(scripts, out, id) {
  for (const force of [false, true]) {
    assert.throws(() => scripts.checkOutputPath(out, id, force), { constructor: scripts.Refusal, message: leadsMessage(join(out, `${id}.json`)) })
  }
}

test('checkOutputPath refuses a theme file that is a hard link to a file in the bundled themes folder', async () => {
  const { mod, sub, scripts } = await modCopy()
  const bundled = join(sub, 'theme.json')

  writeFileSync(bundled, '{}')
  linkSync(bundled, join(mod, 'x.json'))
  assertLeadsInside(scripts, mod, 'x')
})

// A junction at the file's own path stands in for a file link, which needs elevation or
// Developer Mode on Windows: both are read with readlink.
test('checkOutputPath refuses a theme file that is a link to a new file in the bundled themes folder, through a second link too', async () => {
  const { mod, scripts } = await modCopy()

  symlinkSync(join(mod, 'bundled-themes', 'new.json'), join(mod, 'one.json'), 'junction')
  symlinkSync(join(mod, 'one.json'), join(mod, 'two.json'), 'junction')
  for (const id of ['one', 'two']) {
    assertLeadsInside(scripts, mod, id)
  }
})

test('checkOutputPath allows a theme file that is a link or a hard link to a file elsewhere', async () => {
  const { mod, scripts } = await modCopy()

  symlinkSync(join(mod, 'elsewhere'), join(mod, 'linked.json'), 'junction')
  writeFileSync(join(mod, 'mine.json'), '{}')
  linkSync(join(mod, 'mine.json'), join(mod, 'twin.json'))
  assert.equal(scripts.checkOutputPath(mod, 'linked', false), join(mod, 'linked.json'))
  assert.equal(scripts.checkOutputPath(mod, 'twin', true), join(mod, 'twin.json'))
})

test('checkOutputPath reports the bundled themes folder for a path that also names an existing file', () => {
  assert.ok(existsSync(join(bundledDir, 'catppuccin-latte.json')))
  assertRefuses(() => checkOutputPath(bundledDir, 'catppuccin-latte', false), insideMessage(bundledDir))
})

// ---- writeTheme ----

const THEME = { id: 'x', list: [1] }
const WRITTEN = '{\n  "id": "x",\n  "list": [\n    1\n  ]\n}\n'

test('writeTheme writes the JSON text with two-space indents and a closing newline, over a file that is there', () => {
  const path = fileOf('written.json', 'old')

  writeTheme(path, THEME)
  assert.equal(readFileSync(path, 'utf8'), WRITTEN)
})

test('writeTheme makes a missing folder', () => {
  const path = join(root, 'deep', 'er', 'x.json')

  writeTheme(path, THEME)
  assert.equal(readFileSync(path, 'utf8'), WRITTEN)
})

test('writeTheme refuses a write that fails because the output folder path is a file', () => {
  const folder = fileOf('a-file', '')
  const path = join(folder, 'x.json')
  let reason

  // The reason is Node's own text for making a folder where a file is.
  try {
    mkdirSync(folder, { recursive: true })
  } catch (error) {
    reason = error.message
  }
  assertRefuses(() => writeTheme(path, THEME), `cannot write ${path}: ${reason}`)
})

// ---- filesToCheck ----

/** A new temp folder holding `files`, each name with its text. */
function folderOf(files) {
  const folder = temp()

  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(folder, name), text)
  }

  return folder
}

/** Node's own text for the error `call` throws, which changes between versions and paths. */
function reasonOf(call) {
  try {
    call()
  } catch (error) {
    return error.message
  }
  assert.fail('the call did not throw')
}

test('filesToCheck answers the .json files of a folder sorted by name, a byte order mark kept', () => {
  const folder = folderOf({ 'a.json': '\uFEFF{}', 'B.json': '{ nope' })

  assert.deepEqual(filesToCheck(folder, false), {
    files: [
      { label: 'B.json', name: 'B', text: '{ nope' },
      { label: 'a.json', name: 'a', text: '\uFEFF{}' },
    ],
  })
})

test('filesToCheck skips other files and folders, a folder named *.json among them', () => {
  const folder = folderOf({ 'one.json': '1', 'notes.txt': 'x', 'one.json.bak': 'x', 'UPPER.JSON': 'x' })

  mkdirSync(join(folder, 'sub.json'))
  writeFileSync(join(folder, 'sub.json', 'inner.json'), '2')
  assert.deepEqual(filesToCheck(folder, false), { files: [{ label: 'one.json', name: 'one', text: '1' }] })
})

test('filesToCheck gives no verdict for a missing path, and for a folder with no .json files', () => {
  const textOnly = folderOf({ 'notes.txt': 'x' })

  mkdirSync(join(textOnly, 'sub.json'))
  assert.deepEqual(filesToCheck(join(root, 'no-such-file.json'), false), { reason: 'the path does not exist' })
  assert.deepEqual(filesToCheck(folderOf({}), false), { reason: 'the folder holds no .json files' })
  assert.deepEqual(filesToCheck(textOnly, true), { reason: 'the folder holds no .json files' })
})

test('filesToCheck names a single file only when asked to check its name, and labels it with the path given', () => {
  const path = fileOf('single.json', '{}')

  assert.deepEqual(filesToCheck(path, false), { files: [{ label: path, name: undefined, text: '{}' }] })
  assert.deepEqual(filesToCheck(path, true), { files: [{ label: path, name: 'single', text: '{}' }] })
})

test('filesToCheck takes only .json off the name of a single file: any other ending stays', () => {
  const path = fileOf('single.txt', '{}')

  assert.deepEqual(filesToCheck(path, true), { files: [{ label: path, name: 'single.txt', text: '{}' }] })
})

test('filesToCheck names the files of a folder with or without the check of their names', () => {
  const folder = folderOf({ 'in-folder.json': '{}' })

  for (const isCheckName of [false, true]) {
    assert.deepEqual(filesToCheck(folder, isCheckName), { files: [{ label: 'in-folder.json', name: 'in-folder', text: '{}' }] })
  }
})

// Node refuses a path with a zero byte: an error from the look at the path that is not "missing".
test('filesToCheck answers a path the system will not look at as one file it cannot read', () => {
  const path = join(root, 'zero\0byte.json')
  const readFault = reasonOf(() => statSync(path))

  assert.deepEqual(filesToCheck(path, true), { files: [{ label: path, readFault }] })
})

test('filesToCheck answers a file it cannot read with the reason, beside one it can', NEEDS_DENY, () => {
  const folder = folderOf({ 'locked.json': '{}', 'open.json': '{}' })
  const locked = join(folder, 'locked.json')

  withDenied(locked, '(R)', () => {
    const readFault = reasonOf(() => readFileSync(locked))

    assert.match(readFault, DENIED)
    assert.deepEqual(filesToCheck(folder, false), {
      files: [
        { label: 'locked.json', name: 'locked', readFault },
        { label: 'open.json', name: 'open', text: '{}' },
      ],
    })
    assert.deepEqual(filesToCheck(locked, false), { files: [{ label: locked, name: undefined, readFault }] })
  })
})

test('filesToCheck answers a folder it cannot list as one file it cannot read', NEEDS_DENY, () => {
  const folder = folderOf({ 'one.json': '{}' })

  withDenied(folder, '(RD)', () => {
    const readFault = reasonOf(() => readdirSync(folder))

    assert.match(readFault, DENIED)
    assert.deepEqual(filesToCheck(folder, false), { files: [{ label: folder, readFault }] })
  })
})
