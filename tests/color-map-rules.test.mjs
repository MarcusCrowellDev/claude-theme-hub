// Tests of the color map's data and rules: color-map.json, color-map-rules.mjs, the copy in
// token-graph.js, and slotReach in recolor-rules.mjs. No test starts a script; those are in
// color-map.test.mjs. Run: node --test tests/color-map-rules.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file.

import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { buildColors } from '../hooks/theme-build.js'
import { ANCHORS, GIT_KEYS, ROLE_NAMES, SLOT_NAMES } from '../hooks/theme-schema.js'
import { ANY_THEME, changedBy, elementTree, findElements, keysFor, keysOf, paintedColor, publishedRoles, slotOfKey, slotsOf, themeView, treeOf, treeText } from '../scripts/color-map-rules.mjs'
import { slotReach } from '../scripts/recolor-rules.mjs'
import { paintedSlots } from '../scripts/theme-reading.mjs'
import { THEME_GRAPH, THEME_PAIR_FORMS } from '../scripts/token-graph.js'
import { recolorWith } from './recolor-kit.mjs'
import { bundled, fixtureFile, readJson, temp } from './script-kit.mjs'

const map = readJson(fileURLToPath(new URL('../scripts/color-map.json', import.meta.url)))
const MODES = ['light', 'dark']
const element = id => map.elements.find(item => item.id === id)
const viewOf = theme => themeView(theme, paintedSlots(theme, buildColors(theme)))
const hexOf = (id, theme) => paintedColor(element(id), map, viewOf(theme)).hex

// ---- the token graph's copy ----

test('token-graph.js holds the same tokens and forms as make-colors.js', async () => {
  const source = readFileSync(fileURLToPath(new URL('../hooks/make-colors.js', import.meta.url)), 'utf8')
  const copy = join(temp(), 'make-colors-open.mjs')

  writeFileSync(copy, `${source}\nexport { THEME_GRAPH, THEME_PAIR_FORMS }\n`)
  const own = await import(pathToFileURL(copy).href)

  assert.deepEqual(THEME_GRAPH, own.THEME_GRAPH)
  assert.deepEqual(THEME_PAIR_FORMS, own.THEME_PAIR_FORMS)
})

// ---- the data ----

test('every element has a known set of keys, and an id of its own', () => {
  const known = ['id', 'area', 'label', 'aliases', 'paint', 'role', 'fixed', 'on', 'mixed', 'mix', 'bubble', 'codeTheme', 'proof']
  const areas = ['sidebar', 'chat', 'composer', 'panes', 'menus', 'dialogs', 'holodeck', 'bck']

  assert.equal(new Set(map.elements.map(({ id }) => id)).size, map.elements.length)
  for (const item of map.elements) {
    assert.deepEqual(Object.keys(item).filter(key => !known.includes(key)), [], item.id)
    assert.match(item.id, /^[a-z][a-z0-9-]*$/)
    assert.ok(areas.includes(item.area), `${item.id}: ${item.area}`)
    assert.ok(item.label.length > 0 && Array.isArray(item.aliases), item.id)
    assert.ok(['live', 'css'].includes(item.proof), item.id)
    assert.equal(['paint', 'role', 'fixed'].filter(key => key in item).length, 1, `${item.id} has one of paint, role and fixed`)
    assert.equal('role' in item, item.area in map.mods, `${item.id}: the mods' elements, and no others, have a role`)
    assert.ok([undefined, 'replaces', 'mixes'].includes(item.codeTheme), item.id)
  }
})

test('every paint and role gives known slots in both modes, and every see-through color names what is behind it', () => {
  for (const item of map.elements) {
    for (const mode of MODES) {
      const tree = elementTree(item, mode)

      if (item.fixed !== undefined) {
        assert.equal(tree, undefined, item.id)
        continue
      }
      const slots = slotsOf(tree)

      assert.ok(slots.length > 0 && slots.every(slot => SLOT_NAMES.includes(slot)), `${item.id} ${mode}: ${slots}`)
      assert.ok(tree.of === undefined || item.on !== undefined, `${item.id} is see-through in ${mode} mode and has no "on"`)
    }
  }
})

test('every "on" names an element with a color, and no element lies on itself', () => {
  for (const item of map.elements.filter(({ on }) => on !== undefined)) {
    for (const mode of MODES) {
      const seen = [item.id]

      for (let on = item.on; on !== undefined; ) {
        const id = typeof on === 'string' ? on : on[mode]
        const under = element(id)

        assert.ok(under !== undefined && under.fixed === undefined, `${item.id}: ${id}`)
        assert.ok(!seen.includes(id), `${item.id} lies on itself: ${seen}`)
        seen.push(id)
        on = under.on
      }
    }
  }
})

test('the mods\' lift and roles name published color roles', () => {
  const published = Object.keys(publishedRoles(readJson(fixtureFile('clean-dark.json')), {}))

  assert.deepEqual(Object.keys(map.mods), ['holodeck', 'bck'])
  for (const { toward, surfaces } of Object.values(map.mods)) {
    assert.deepEqual([toward, ...surfaces].filter(role => !published.includes(role)), [])
  }
  for (const { id, role, mix } of map.elements.filter(item => item.role !== undefined)) {
    assert.ok(published.includes(role) && (mix === undefined || published.includes(mix.with)), id)
  }
})

// ---- the colors ----

test('a mod\'s color moves toward the text until it reads on every surface, and a mix starts from the moved color', () => {
  // The two mods' own code gives these colors for this theme.
  const theme = readJson(bundled('github-light-default.json'))
  const read = paintedColor(element('bck-read'), map, viewOf(theme))

  assert.deepEqual(read, { hex: '#036bda', liftedFrom: '#0073ee', isRough: false })
  assert.equal(hexOf('bck-added', theme), '#81b5ed')
  assert.equal(paintedColor(element('bck-write'), map, viewOf(theme)).liftedFrom, undefined)
})

test('a colors-form theme publishes its own hexes to the mods, and the painted color of each it leaves out', () => {
  const theme = readJson(fixtureFile('clean-dark.json'))
  const slots = paintedSlots(theme, buildColors(theme))
  const roles = publishedRoles(theme, slots)

  assert.deepEqual([roles.accent, roles['surface-1']], [theme.colors.accent, theme.colors['surface-1']])
  assert.notEqual(slots['role-accent-fill'], theme.colors.accent, 'the fill is another shade, so the test can tell them apart')
  assert.equal(roles['git-added'], slots['text-git-added'])
})

test('a hex is rough when the codeTheme or a blend has a part in it, and exact when it has none', () => {
  const plain = readJson(fixtureFile('computed-ok.json'))
  const rough = (id, theme) => paintedColor(element(id), map, viewOf(theme)).isRough
  const themed = { ...plain, codeTheme: 'github-dark' }

  assert.deepEqual(['diff-header', 'diff-added', 'chat-ground', 'pane-title', 'jump-button-arrow'].map(id => rough(id, plain)), [false, false, false, false, true])
  assert.deepEqual(['diff-header', 'diff-added', 'chat-ground', 'pane-title', 'title-line'].map(id => rough(id, themed)), [true, true, false, false, false])
})

test('a bubble color in the theme replaces the paint of that bubble alone, and no key changes it', () => {
  const theme = { ...readJson(fixtureFile('computed-ok.json')), bubbles: { 'bg-user-message': '#ABCDEF' } }

  assert.equal(hexOf('user-message-ground', theme), '#abcdef')
  assert.equal(hexOf('user-message-text', theme), theme.computed['gray-50'])
  assert.equal(changedBy(map, 'text-primary', 'dark', viewOf(theme)).has('user-message-ground'), false)
})

// ---- reading a form ----

test('a form reads as a tree through the tokens, per mode, and prints as text', () => {
  const text = (form, mode) => treeText(treeOf(form, mode))

  assert.equal(text('text-primary', 'dark'), 'gray-50')
  assert.equal(text('text-primary', 'light'), 'gray-900')
  assert.equal(text('fill-ghost-hover', 'dark'), 'gray-0 at 7.5%')
  assert.equal(text('segmented-control-thumb', 'dark'), 'gray-0 at 20%')
  assert.equal(text('color-mix(in srgb, {surface-1} 80%, black)', 'dark'), '80% gray-850 + 20% black')
  assert.equal(text('color-mix(in srgb, {surface-3} 80%, transparent)', 'light'), 'gray-0 at 80%')
  assert.equal(text('gray-300', 'dark'), 'gray-300')
})

test('a name or a form the map cannot read is an error that quotes it', () => {
  assert.throws(() => treeOf('no-such-token', 'dark'), /"no-such-token", which is neither a design token nor a slot/)
  assert.throws(() => treeOf('rgb(1 2 3)', 'dark'), /cannot read the form "rgb\(1 2 3\)"/)
})

// ---- which slots a key moves ----

/** `hex` with every channel moved by `by`. */
const nudged = (hex, by) => `#${[1, 3, 5].map(at => Math.min(255, Math.max(0, parseInt(hex.slice(at, at + 2), 16) + by)).toString(16).padStart(2, '0')).join('')}`
const changedSlots = (before, after) => SLOT_NAMES.filter(slot => before[slot].toLowerCase() !== after[slot].toLowerCase())

test('on a computed-form theme slotReach names exactly the slots a Recolor changes, for each anchor, git color and slot', () => {
  for (const mode of MODES) {
    const base = readJson(bundled(`github-${mode}-default.json`))

    for (const key of [...ANCHORS, ...GIT_KEYS.map(name => `git.${name}`), 'gray-300', 'role-accent-300']) {
      const slot = slotOfKey(key, mode)
      // Far enough that the stop next to another anchor still moves by a whole step.
      const hex = nudged(base.computed[slot], parseInt(base.computed[slot].slice(3, 5), 16) > 127 ? -20 : 20)
      const { theme: after } = recolorWith(base, { [key]: hex })
      const reach = slotReach(key, mode)

      assert.equal(after.computed[slot], hex, `${mode} ${key} sets ${slot}`)
      assert.equal(reach.get(slot), 'whole')
      assert.deepEqual(changedSlots(base.computed, after.computed).filter(name => !reach.has(name)), [], `${mode} ${key} moves no other slot`)
      assert.deepEqual([...reach.keys()].filter(name => after.computed[name] === base.computed[name]), [], `${mode} ${key} moves each of them`)
    }
  }
})

test('on a computed-form theme a role moves its own slots and no others', () => {
  const theme = readJson(fixtureFile('computed-ok.json'))

  for (const role of ROLE_NAMES) {
    const { theme: after } = recolorWith(theme, { [role]: nudged(theme.computed[`role-${role}-fill`], -9) })
    const changed = changedSlots(theme.computed, after.computed)

    assert.ok(changed.includes(`role-${role}-fill`), role)
    assert.deepEqual(changed.filter(slot => !slotReach(role, 'dark').has(slot)), [], role)
  }
})

test('on a colors-form theme no key moves a slot that slotReach leaves out', () => {
  for (const name of ['clean-dark', 'ember-light', 'colors-dark-no-secondary']) {
    const theme = readJson(fixtureFile(`${name}.json`))
    const slotsWith = colors => buildColors({ ...theme, colors, bubbles: undefined }).inputs[theme.mode]
    let built = 0

    for (const key of [...ANCHORS, ...ROLE_NAMES]) {
      // An anchor the theme leaves out is first given the color it paints now.
      const given = { ...theme.colors, [key]: theme.colors[key] ?? slotsWith(theme.colors)[slotOfKey(key, theme.mode)] }
      const reach = slotReach(key, theme.mode, theme.colors)

      for (const by of [-6, -2, 2, 6]) {
        let after

        try {
          after = slotsWith({ ...given, [key]: nudged(given[key], by) })
        } catch {
          // The anchors' order of lightness does not allow this change.
          continue
        }
        built += 1
        assert.deepEqual(changedSlots(slotsWith(given), after).filter(slot => !reach.has(slot)), [], `${name}: ${key} by ${by}`)
      }
    }
    assert.ok(built >= 24, `${name}: ${built} changes could be built`)
  }
})

test('keysOf names the keys that set a slot, then the ones that move it along', () => {
  const colors = { modes: ['dark'], colors: readJson(fixtureFile('clean-dark.json')).colors }

  assert.deepEqual(keysOf('gray-850', 'dark', ANY_THEME), { sets: ['surface-1', 'gray-850'], whole: [], part: [] })
  assert.deepEqual(keysOf('gray-0', 'light', ANY_THEME).sets, ['surface-2', 'surface-3', 'gray-0'])
  assert.deepEqual(keysOf('gray-0', 'dark', ANY_THEME), { sets: ['gray-0'], whole: ['text-primary'], part: [] })
  assert.deepEqual(keysOf('gray-300', 'dark', ANY_THEME), { sets: ['gray-300'], whole: [], part: ['text-secondary', 'text-muted'] })
  assert.deepEqual(keysOf('role-accent-300', 'dark', ANY_THEME), { sets: ['role-accent-300'], whole: ['accent'], part: [] })
  assert.deepEqual(keysOf('text-git-added', 'dark', ANY_THEME).sets, ['git.added', 'text-git-added'])
  assert.deepEqual(keysOf('gray-850', 'dark', colors), { sets: ['surface-1'], whole: [], part: [] })
  assert.deepEqual(keysOf('gray-300', 'dark', colors), { sets: [], whole: [], part: ['text-secondary', 'text-muted'] })
  assert.deepEqual(keysOf('role-tooltip-bg', 'light', { modes: ['light'], colors: colors.colors }), { sets: [], whole: [], part: [] })
  assert.deepEqual([keysFor(ANY_THEME).length, keysFor(colors).length], [19 + 101, 19])
})

test('changedBy tells a key\'s own elements from those that move in part and those with a changed color behind them', () => {
  const surface = changedBy(map, 'surface-1', 'dark', ANY_THEME)

  assert.deepEqual(['chat-ground', 'sidebar-ground', 'sidebar-row-hover', 'reply-text', 'menu-ground'].map(id => surface.get(id)), ['whole', 'whole', 'behind', undefined, undefined])
  assert.equal(changedBy(map, 'text-muted', 'dark', ANY_THEME).get('shortcut-cap'), 'part')
  assert.equal(changedBy(map, 'accent', 'dark', ANY_THEME).get('bck-read'), 'whole')
  assert.equal(changedBy(map, 'gray-820', 'dark', ANY_THEME).size, 0)
})

// ---- the search ----

test('a search for the name of an area finds that area, and an area counts as a word only when nothing matches without it', () => {
  const found = findElements(map, 'Dialogs')

  assert.ok(found.length > 0)
  assert.deepEqual(found, map.elements.filter(({ area }) => area === 'dialogs'))
  assert.ok(findElements(map, 'chat background').every(({ label, aliases }) => /chat/i.test([label, ...aliases].join(' '))))
  assert.deepEqual(findElements(map, 'menus tick').map(({ id }) => id), ['menu-check'])
})

test('a search finds the elements that hold every word, at the start of a word, in any case, with a plural s or without', () => {
  const ids = text => findElements(map, text).map(({ id }) => id)

  assert.ok(ids('side bar background').includes('sidebar-ground'))
  assert.deepEqual(ids('SIDE BAR background'), ids('side bar background'))
  assert.deepEqual(ids('tooltips'), ids('tooltip'))
  assert.ok(ids('hyperlinks').includes('reply-link'), 'an alias counts')
  assert.deepEqual(ids('side banana'), [])
  assert.deepEqual(ids('ooltip'), [], 'only the start of a word')
  assert.deepEqual(ids('...'), [])
})
