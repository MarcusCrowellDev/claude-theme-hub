// Tells which color key changes a part of the desktop app's Code tab, of holodeck or of bck, and
// what else that key changes. Read-only. The data is color-map.json, the rules are in
// color-map-rules.mjs.
//
//   node color-map.mjs find <words> [--theme <theme>] [--data <folder>]
//   node color-map.mjs uses <key> [--theme <theme>] [--data <folder>]
//
// `find` searches the names of the elements for all of the words, or takes the name of an area. For each match it prints the
// slots it reads, the keys to give Recolor, and for up to MOST_WITH_REST matches what else changes
// with those keys. With no match it prints the areas. `uses` prints every element a Recolor key
// changes: an anchor, a role, a git color, or a slot by its name.
//
// --theme takes a path or an id, as inspect-theme.mjs does, and answers for that theme: its mode,
// the keys its form takes, and the hex each element gets. "about" marks a hex that is only near the
// painted one. Without --theme the answers are for a computed-form theme, in both modes. Only an
// id needs --data, theme-hub's data folder; without --theme it is not read.
//
// "not confirmed on screen" marks an entry read from the app's files only; a screenshot
// confirmed every other one, on the app version in color-map.json.
//
// Exit code: 0 printed, also when nothing matches, 1 a key the theme does not take or a theme that
// cannot be read, 64 bad usage, 70 the script crashed (script-run.mjs).

import { fileURLToPath } from 'node:url'

import { ANY_THEME, changedBy, elementTree, findElements, isReplaced, keysFor, keysOf, ownBubble, paintedColor, slotOfKey, slotsOf, themeView, treeText } from './color-map-rules.mjs'
import { COLOR_ROLES } from './recolor-rules.mjs'
import { readJson } from './script-files.mjs'
import { EXIT_OK, Refusal, TEXT, UsageError, count, readOptions, runMain } from './script-run.mjs'
import { paintedSlots, readTheme } from './theme-reading.mjs'

const USAGE = [
  'usage:',
  '  node color-map.mjs find <words> [--theme <theme>] [--data <folder>]',
  '  node color-map.mjs uses <key> [--theme <theme>] [--data <folder>]',
].join('\n')

const MAP_FILE = fileURLToPath(new URL('./color-map.json', import.meta.url))

// With more matches than this, `find` leaves out what else each key changes.
const MOST_WITH_REST = 6

/** The command, its text, and the theme argument with the data folder when they are given. Throws UsageError. */
function parseArgs(argv) {
  const { positional, options } = readOptions(argv, { '--theme': TEXT, '--data': TEXT })
  const [command, ...words] = positional

  if (command !== 'find' && command !== 'uses') {
    throw new UsageError(command === undefined ? '' : `unknown command "${command}"`)
  }
  if (command === 'find' && words.join('').trim() === '') {
    throw new UsageError('give find one or more words, such as: find side bar')
  }
  if (command === 'uses' && words.length !== 1) {
    throw new UsageError('give uses one key, such as: uses text-secondary')
  }

  return { command, text: words.join(' '), target: options.theme, data: options.data }
}

/** `text` with the modes it is for, when the view has more than one: `text (dark)`. */
const withModes = (text, modes, view) => (view.modes.length === 1 ? text : `${text} (${modes.join(', ')})`)

/** Maps each mode of the view through `answer`, and joins the modes that get the same text: `[text, modes]` pairs. */
function byMode(view, answer) {
  const texts = new Map()

  for (const mode of view.modes) {
    const text = answer(mode)

    texts.set(text, [...(texts.get(text) ?? []), mode])
  }

  return [...texts]
}

/** The hex a theme gives an element, such as ` #1a2b3c` or ` about #1a2b3c`, or nothing without a theme. */
function hexText(element, map, view) {
  const painted = view.theme === undefined ? undefined : paintedColor(element, map, view)

  return painted === undefined ? '' : ` ${painted.isRough ? 'about ' : ''}${painted.hex}`
}

// ---- find ----

/** How to change one slot: the keys that set it, then the keys that move it along. */
function keyLine(slot, mode, view) {
  const { sets, whole, part } = keysOf(slot, mode, view)
  const given = sets.filter(key => view.colors?.[key] !== undefined)
  const names = sets.map(key => (key === slot ? `${slot} alone` : key))
  const ways = [
    sets.length === 0 ? undefined : given.length > 1 ? `set ${given.join(' and ')} together, in one color` : `set ${names.join(' or ')}`,
    whole.length === 0 ? undefined : `moves with ${whole.join(', ')}`,
    part.length === 0 ? undefined : `moves in part with ${part.join(', ')}`,
  ].filter(way => way !== undefined)

  if (ways.length === 0) {
    return `${slot}: no key of this theme changes it`
  }

  return `${slot}: ${sets.length === 0 ? 'no key sets it alone; ' : ''}${ways.join('; ')}`
}

/** The lines of one element: its name, what it reads in each mode, the keys, and what else sets its color. */
function elementLines(element, map, view) {
  const title = `${element.label} [${element.id}]${element.proof === 'live' ? '' : ' - not confirmed on screen'}`

  if (element.fixed !== undefined) {
    return [title, `  no key changes it: ${element.fixed}`]
  }
  if (isReplaced(element, view)) {
    return [title, '  not used in this theme: its codeTheme sets this color']
  }
  if (ownBubble(element, view) !== undefined) {
    return [title, `  bubbles.${element.bubble} in the theme file sets it:${hexText(element, map, view)}. Recolor does not change that key.`]
  }
  const lines = byMode(view, mode => {
    const tree = elementTree(element, mode)

    return [`${treeText(tree)}${hexText(element, map, view)}`, ...slotsOf(tree).map(slot => `    ${keyLine(slot, mode, view)}`)].join('\n')
  }).map(([text, modes]) => `  ${modes.join(' and ')}: ${text}`)
  const from = view.theme === undefined ? undefined : paintedColor(element, map, view).liftedFrom
  const lift = map.mods[element.area]

  return [
    title,
    ...lines,
    ...(element.mixed === undefined ? [] : [`  note: ${element.mixed}`]),
    ...(element.bubble === undefined ? [] : [`  bubbles.${element.bubble} in the theme file changes it alone`]),
    ...(lift === undefined ? [] : [`  applies while ${lift.when}`]),
    ...(from === undefined ? [] : [`  note: ${element.area} moved ${element.role} from ${from} toward ${lift.toward}, to reach ${lift.lift}:1 on ${lift.surfaces.join(', ')}`]),
  ]
}

/** What else changes with the keys that set the found elements, or that move them where none does: one line for each different answer. */
function restLines(found, map, view) {
  const ids = new Set(found.map(({ id }) => id))
  const rests = new Map()

  for (const mode of view.modes) {
    const slots = new Set(found.filter(element => !isReplaced(element, view) && ownBubble(element, view) === undefined).flatMap(element => slotsOf(elementTree(element, mode))))

    const keys = [...slots].map(slot => keysOf(slot, mode, view)).flatMap(({ sets, whole }) => (sets.length === 0 ? whole : sets))

    for (const key of new Set(keys)) {
      const changed = changedBy(map, key, mode, view)
      const labels = how => map.elements.filter(({ id }) => !ids.has(id) && changed.get(id) === how).map(({ label }) => label)
      const [whole, part] = [labels('whole'), labels('part')]
      const text = [
        whole.length === 0 ? 'nothing else on the map' : `${whole.length} more: ${whole.join('; ')}`,
        ...(part.length === 0 ? [] : [`${part.length} in part: ${part.join('; ')}`]),
      ].join('. ')

      const name = slots.has(key) ? `${key} alone` : key
      const names = rests.get(text) ?? new Map()

      rests.set(text, names.set(name, [...(names.get(name) ?? []), mode]))
    }
  }

  return [...rests].map(([text, names]) => `  ${[...names].map(([name, modes]) => withModes(name, modes, view)).join(', ')}: ${text}`)
}

function find(text, map, view) {
  const found = findElements(map, text)

  if (found.length === 0) {
    const areas = [...new Set(map.elements.map(({ area }) => area))]

    return [
      `nothing on the map matches all of "${text}". Try fewer or other words, or an area by its name:`,
      ...areas.map(area => `  ${area}: ${count(map.elements.filter(element => element.area === area).length, 'element')}`),
    ]
  }
  const lines = [found.length === 1 ? '1 match' : `${found.length} matches`, '', ...found.flatMap(element => [...elementLines(element, map, view), ''])]

  if (found.length > MOST_WITH_REST) {
    return [...lines, 'To see what else a key changes, run: uses <key>']
  }
  const rest = restLines(found, map, view)

  return rest.length === 0 ? lines.slice(0, -1) : [...lines, 'What else changes with each key:', ...rest]
}

// ---- uses ----

const HOW = { whole: '', part: ' in part' }

function uses(key, map, view) {
  if (!keysFor(view).includes(key)) {
    throw new Refusal(
      `${JSON.stringify(key)} is not a key ${view.colors === undefined ? 'of Recolor' : 'that this theme takes: it is in the colors form'}. The keys: ${COLOR_ROLES.join(', ')}${view.colors === undefined ? ', or a slot by its name, such as gray-200' : ''}.`,
    )
  }
  const changes = view.modes.map(mode => [mode, changedBy(map, key, mode, view)])
  const slots = byMode(view, mode => slotOfKey(key, mode))
  const names = slots.length === 1 ? [slots[0][0]] : slots.map(([slot, modes]) => withModes(slot, modes, view))
  const lines = [names[0] === key ? `${key} sets that slot alone` : `${key} sets ${names.join(' and ')}`]
  const isChanged = ({ id }) => changes.some(([, changed]) => (changed.get(id) ?? 'behind') !== 'behind')

  for (const area of new Set(map.elements.filter(isChanged).map(({ area: name }) => name))) {
    lines.push('', `${area}:`)
    for (const element of map.elements.filter(item => item.area === area && isChanged(item))) {
      const hows = changes.map(([mode, changed]) => [mode, changed.get(element.id)]).filter(([, how]) => how in HOW)
      const isSame = hows.length === view.modes.length && new Set(hows.map(([, how]) => how)).size === 1
      const marks = isSame ? HOW[hows[0][1]].trim() : hows.map(([mode, how]) => `${mode}${HOW[how]}`).join(', ')

      lines.push(`  ${element.label} [${element.id}]${hexText(element, map, view)}${marks === '' ? '' : ` (${marks})`}${element.proof === 'live' ? '' : ' - not confirmed on screen'}`)
    }
  }
  if (lines.length === 1) {
    lines.push('It changes nothing on the map.')
  }
  const behind = map.elements.filter(element => !isChanged(element) && changes.some(([, changed]) => changed.has(element.id)))

  if (behind.length > 0) {
    lines.push('', `See-through, with something behind them that changes: ${behind.map(({ id }) => id).join(', ')}`)
  }
  const lifting = Object.entries(map.mods).filter(([, { toward, surfaces }]) => [toward, ...surfaces].includes(key))

  if (lifting.length > 0) {
    lines.push('', `${lifting.map(([mod]) => mod).join(' and ')} can shift other colors too: each mod moves its colors toward ${lifting[0][1].toward} until they read at ${lifting[0][1].lift}:1 on the surfaces.`)
  }

  return lines
}

// ---- the run ----

/** The lines about the theme itself: which one, and what keeps the hexes from being exact. */
function themeLines({ theme, verdict }) {
  return [
    `${theme.id}: ${theme.mode} mode, ${theme.computed === undefined ? 'colors' : 'computed'} form`,
    ...(verdict.errors.length === 0 ? [] : [`errors: this theme has ${count(verdict.errors.length, 'error')} and the app will not apply it`]),
    ...(theme.contrast === undefined ? [] : ['note: this theme asks for more contrast, so the app changes some of these colors a little']),
    '',
  ]
}

function main(argv) {
  const { command, text, target, data } = parseArgs(argv)
  const map = readJson(MAP_FILE, 'the color map')
  const read = target === undefined ? undefined : readTheme(target, data)
  const view = read === undefined ? ANY_THEME : themeView(read.theme, paintedSlots(read.theme, read.verdict.colors))
  const lines = (command === 'find' ? find : uses)(text, map, view)

  console.log([...(read === undefined ? [] : themeLines(read)), ...lines].join('\n'))

  return EXIT_OK
}

runMain('color-map', USAGE, () => main(process.argv.slice(2)))
