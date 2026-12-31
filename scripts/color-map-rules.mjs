// The rules of the color map (color-map.json): the slots each element reads, the Recolor keys that
// change it, and the color a theme gives it. A plain ES module among the scripts, and pure:
// color-map.mjs reads the files, takes the command line and prints. color-map.json holds only what
// cannot be worked out; the slots come from token-graph.js, and what a key moves from slotReach
// (recolor-rules.mjs), so no rule of a Recolor is written twice.
//
// An element's paint is read as a tree, one of:
//   { slot }                            a slot
//   { hex, name }                       black or white
//   { of, percent }                     a tree, see-through at that percent
//   { first, percent, second, space }   that percent of `first`, the rest `second`, mixed in srgb or lab
//
// A view says what the answers are about: `{ modes, colors, theme }`. With no theme it is a
// computed-form theme in both modes. `colors` is the `colors` of a colors-form theme, and `theme`
// what paintedTheme answers.

import { ratio } from '../hooks/theme-verdict.js'
import { ANCHORS, GIT_KEYS, ROLE_NAMES, SLOT_NAMES, paintedColors } from '../hooks/theme-schema.js'
import { COLOR_ROLES, slotReach } from './recolor-rules.mjs'
import { THEME_GRAPH, THEME_PAIR_FORMS } from './token-graph.js'

const TOKENS = { ...THEME_GRAPH, ...THEME_PAIR_FORMS }
const PLAIN = { black: '#000000', white: '#ffffff' }
const NAME = /^[a-z][a-z0-9-]*$/
const SEE_THROUGH = /^@([a-z][a-z0-9-]*)\/([\d.]+)$/
const MIX = /^color-mix\(in (srgb|lab), \{([^}]+)\} ([\d.]+)%, (?:\{([^}]+)\}|(black|white|transparent))\)$/

/** The view with no theme: a computed-form theme, in both modes. */
export const ANY_THEME = { modes: ['dark', 'light'] }

/** `value` itself, or its half for `mode` when it is a `{ light, dark }` pair. */
const inMode = (value, mode) => (typeof value === 'object' ? value[mode] : value)

// ---- what an element reads ----

/** The tree of a form in the notation of token-graph.js. Throws on a name or a form it cannot read, a fault in the map. */
export function treeOf(form, mode) {
  const alpha = SEE_THROUGH.exec(form)

  if (alpha !== null) {
    return { of: treeOf(alpha[1], mode), percent: Number(alpha[2]) }
  }
  const mix = MIX.exec(form)

  if (mix !== null) {
    const [, space, first, percent, second, plain] = mix

    if (plain === 'transparent') {
      return { of: treeOf(first, mode), percent: Number(percent) }
    }

    return {
      first: treeOf(first, mode),
      percent: Number(percent),
      second: plain === undefined ? treeOf(second, mode) : { hex: PLAIN[plain], name: plain },
      space,
    }
  }
  if (!NAME.test(form)) {
    throw new Error(`the color map cannot read the form ${JSON.stringify(form)}`)
  }
  if (Object.hasOwn(TOKENS, form)) {
    const token = TOKENS[form]

    return treeOf(Array.isArray(token) ? token[mode === 'dark' ? 1 : 0] : token, mode)
  }
  if (!SLOT_NAMES.includes(form)) {
    throw new Error(`the color map names ${JSON.stringify(form)}, which is neither a design token nor a slot`)
  }

  return { slot: form }
}

/** The slot each key of COLOR_ROLES sets in `mode`, as `[key, slot]` pairs. */
function keySlots(mode) {
  const { anchors, roles, git } = paintedColors({}, mode)

  return [...Object.entries({ ...anchors, ...roles }), ...Object.entries(git).map(([name, color]) => [`git.${name}`, color])].map(([key, { slot }]) => [key, slot])
}

/** The slot that shows a published color role, such as `accent` or `git-added`. */
const slotOfRole = (role, mode) => keySlots(mode).find(([key]) => key.replace('.', '-') === role)[1]

/** What an element reads in `mode`, as a tree; `undefined` for one that no theme color changes. */
export function elementTree(element, mode) {
  if (element.role !== undefined) {
    const second = { slot: slotOfRole(element.role, mode) }

    return element.mix === undefined
      ? second
      : { first: { slot: slotOfRole(element.mix.with, mode) }, percent: element.mix.share * 100, second, space: 'srgb' }
  }

  return element.paint === undefined ? undefined : treeOf(inMode(element.paint, mode), mode)
}

/** The slots in a tree, each once, in the order they are written. */
export function slotsOf(tree) {
  if (tree === undefined || tree.hex !== undefined) {
    return []
  }
  if (tree.slot !== undefined) {
    return [tree.slot]
  }

  return tree.of === undefined ? [...new Set([...slotsOf(tree.first), ...slotsOf(tree.second)])] : slotsOf(tree.of)
}

/** A tree as text, such as `gray-0 at 7.5%` or `80% gray-850 + 20% black`. */
export function treeText(tree) {
  if (tree.slot !== undefined || tree.hex !== undefined) {
    return tree.slot ?? tree.name
  }
  if (tree.of !== undefined) {
    return `${treeText(tree.of)} at ${tree.percent}%`
  }

  return `${tree.percent}% ${treeText(tree.first)} + ${100 - tree.percent}% ${treeText(tree.second)}`
}

/** The bubble color a theme gives for this element, in place of its paint, else `undefined`. */
export const ownBubble = (element, view) => (element.bubble === undefined ? undefined : view.theme?.bubbles?.[element.bubble])

/** True when the theme's codeTheme sets this element, and its paint is not used. */
export const isReplaced = (element, view) => element.codeTheme === 'replaces' && view.theme?.hasCodeTheme === true

/** The slots an element reads in `mode` under `view`: none when something else than a slot sets its color. */
const readSlots = (element, mode, view) =>
  isReplaced(element, view) || ownBubble(element, view) !== undefined ? [] : slotsOf(elementTree(element, mode))

// ---- the keys ----

/**
 * The Recolor keys that change `slot`: `sets`, the keys that give it the color named, and
 * `whole` and `part`, the other keys that move it along, whole or part of the way. A slot by its
 * name is a key only on a computed-form theme.
 */
export function keysOf(slot, mode, view) {
  const sets = [...keySlots(mode).filter(([, own]) => own === slot).map(([key]) => key), ...(view.colors === undefined ? [slot] : [])]
  const along = COLOR_ROLES.filter(key => !sets.includes(key)).map(key => [key, slotReach(key, mode, view.colors).get(slot)])
  const withReach = reach => along.filter(([, moves]) => moves === reach).map(([key]) => key)

  return { sets, whole: withReach('whole'), part: withReach('part') }
}

/** Every key that a theme of this view takes. */
export const keysFor = view => (view.colors === undefined ? [...COLOR_ROLES, ...SLOT_NAMES] : COLOR_ROLES)

/** The slot that `key` sets in `mode`. */
export const slotOfKey = (key, mode) => keySlots(mode).find(([name]) => name === key)?.[1] ?? key

/**
 * What an edit of `key` changes in `mode`, as a Map of element id to `whole` or `part` (how far the
 * nearest of its slots moves), or `behind` for a see-through color that shifts only because what
 * is behind it changes.
 */
export function changedBy(map, key, mode, view) {
  const reach = slotReach(key, mode, view.colors)
  const byId = new Map(map.elements.map(element => [element.id, element]))
  const changed = new Map()

  for (const element of map.elements) {
    const moves = readSlots(element, mode, view).map(slot => reach.get(slot))
    const how = ['whole', 'part'].find(value => moves.includes(value))

    if (how !== undefined) {
      changed.set(element.id, how)
    }
  }
  const isBehindChanged = element => {
    if (element.on === undefined || ownBubble(element, view) !== undefined || elementTree(element, mode)?.of === undefined) {
      return false
    }
    const behind = inMode(element.on, mode)

    return changed.has(behind) || isBehindChanged(byId.get(behind))
  }
  const shifted = map.elements.filter(element => !changed.has(element.id) && isBehindChanged(element))

  shifted.forEach(element => changed.set(element.id, 'behind'))

  return changed
}

// ---- the search ----

const wordsOf = text => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

/**
 * The elements `text` names: a whole area by its name, else those that hold every word of it in
 * their label, aliases or id, else those that do when the name of their area counts too. A word
 * matches the start of one, with or without its plural `s`, in any case.
 */
export function findElements(map, text) {
  const wanted = wordsOf(text)

  if (wanted.length === 0) {
    return []
  }

  const inArea = map.elements.filter(({ area }) => area === wanted.join(' '))
  const holds = textOf => element => {
    const held = wordsOf(textOf(element))

    return wanted.every(word => held.some(have => have.startsWith(word) || (word.length > 3 && word.endsWith('s') && have.startsWith(word.slice(0, -1)))))
  }
  const ownText = ({ id, label, aliases }) => [id, label, ...aliases].join(' ')
  const byOwnText = map.elements.filter(holds(ownText))

  return [inArea, byOwnText].find(found => found.length > 0) ?? map.elements.filter(holds(element => `${element.area} ${ownText(element)}`))
}

// ---- a theme's colors ----

const rgb = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16))
const toHex = color => `#${color.map(value => Math.round(value).toString(16).padStart(2, '0')).join('')}`
const blend = (a, b, share) => a.map((value, i) => value * share + b[i] * (1 - share))

// CIE Lab with a D50 white, the space of CSS's color-mix(in lab): sRGB to XYZ and back.
const TO_XYZ = [[0.4360747, 0.3850649, 0.1430804], [0.2225045, 0.7168786, 0.0606169], [0.0139322, 0.0971045, 0.7141733]]
const FROM_XYZ = [[3.1338561, -1.6168667, -0.4906146], [-0.9787684, 1.9161415, 0.033454], [0.0719453, -0.2289914, 1.4052427]]
const D50 = [0.96422, 1, 0.82521]
const EPSILON = 216 / 24389
const KAPPA = 24389 / 27
const times = (matrix, vector) => matrix.map(row => row.reduce((sum, value, i) => sum + value * vector[i], 0))

function toLab(color) {
  const linear = color.map(value => value / 255).map(value => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
  const [x, y, z] = times(TO_XYZ, linear)
    .map((value, i) => value / D50[i])
    .map(value => (value > EPSILON ? Math.cbrt(value) : (KAPPA * value + 16) / 116))

  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

function fromLab([l, a, b]) {
  const y = (l + 16) / 116
  const xyz = [y + a / 500, y, y - b / 200].map((value, i) => D50[i] * (value ** 3 > EPSILON ? value ** 3 : (116 * value - 16) / KAPPA))

  return times(FROM_XYZ, xyz)
    .map(value => Math.min(1, Math.max(0, value)))
    .map(value => 255 * (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055))
}

/** A tree's color with a theme's `slots`, as `{ color, alpha }`: three numbers to 255 and a share of 1. */
function colorOf(tree, slots) {
  if (tree.slot !== undefined || tree.hex !== undefined) {
    return { color: rgb(tree.hex ?? slots[tree.slot]), alpha: 1 }
  }
  if (tree.of !== undefined) {
    const { color, alpha } = colorOf(tree.of, slots)

    return { color, alpha: (alpha * tree.percent) / 100 }
  }
  const [first, second] = [tree.first, tree.second].map(part => colorOf(part, slots).color)
  const share = tree.percent / 100

  return { color: tree.space === 'lab' ? fromLab(blend(toLab(first), toLab(second), share)) : blend(first, second, share), alpha: 1 }
}

/** The color roles theme-hub publishes for a theme, as `colorRoles` in ../hooks/provider.ts works them out: a colors-form theme's own hexes win. */
export function publishedRoles(theme, slots) {
  const { anchors, roles, git } = paintedColors(slots, theme.mode)
  const own = theme.colors

  return Object.fromEntries([
    ...[...ANCHORS, ...ROLE_NAMES].map(name => [name, own?.[name] ?? { ...anchors, ...roles }[name].hex]),
    ...GIT_KEYS.map(name => [`git-${name}`, own?.git?.[name] ?? git[name].hex]),
  ])
}

/** The view of one theme, from the parsed file and the slots it paints. */
export const themeView = (theme, slots) => ({
  modes: [theme.mode],
  colors: theme.colors,
  theme: { slots, published: publishedRoles(theme, slots), bubbles: theme.bubbles, hasCodeTheme: theme.codeTheme !== undefined },
})

/**
 * `hex` as a mod draws it: moved toward `lift.toward` in tenths, only as far as it takes to read
 * at the ratio `lift.lift` on each of `lift.surfaces`. The same steps as `readable` in holodeck and bck.
 */
function liftedHex(hex, lift, published) {
  const toward = published[lift.toward]

  for (let step = 0; step < 10; step++) {
    const moved = toHex(blend(rgb(toward), rgb(hex), step / 10))

    if (lift.surfaces.every(surface => ratio(rgb(moved), rgb(published[surface])) >= lift.lift)) {
      return moved
    }
  }

  return toward
}

/** The color of an element of holodeck or bck. A surface is never lifted: the mods lift only what must read as text. */
function modColor(element, map, published) {
  const own = published[element.role].toLowerCase()
  const lifted = element.role.startsWith('surface-') ? own : liftedHex(own, map.mods[element.area], published)

  return {
    hex: element.mix === undefined ? lifted : toHex(blend(rgb(published[element.mix.with]), rgb(lifted), element.mix.share)),
    liftedFrom: lifted === own ? undefined : own,
  }
}

/**
 * The color `view.theme` gives an element, as `{ hex, isRough, liftedFrom }`; `undefined` when no
 * theme color sets it. A see-through color is laid over what is behind it. `isRough` marks a hex
 * that is only near the painted one: the app blends it, or the codeTheme has a part in it.
 * `liftedFrom` is the theme's own color, when a mod moved it to make it readable.
 */
export function paintedColor(element, map, view) {
  if (element.role !== undefined) {
    return { ...modColor(element, map, view.theme.published), isRough: false }
  }
  const { color, isRough } = shownColor(element, map, view)

  return color === undefined ? undefined : { hex: toHex(color), isRough }
}

/** An element's color as three exact numbers, so that layers over it are rounded once, at the end. */
function shownColor(element, map, view) {
  const [mode] = view.modes
  const tree = elementTree(element, mode)
  const bubble = ownBubble(element, view)

  if (bubble !== undefined) {
    return { color: rgb(bubble), isRough: false }
  }
  if (tree === undefined) {
    return { isRough: false }
  }
  const { color, alpha } = colorOf(tree, view.theme.slots)
  const isRough = (element.codeTheme !== undefined && view.theme.hasCodeTheme) || element.mixed !== undefined

  if (alpha === 1) {
    return { color, isRough }
  }
  const under = shownColor(map.elements.find(({ id }) => id === inMode(element.on, mode)), map, view)

  return { color: blend(color, under.color, alpha), isRough: isRough || under.isRough }
}
