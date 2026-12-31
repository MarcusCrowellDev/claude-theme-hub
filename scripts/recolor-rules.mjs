// The rules of a Recolor: checks and merges the edits, sets the colors they name, and answers a
// new theme in the base theme's form, with what the report says about it. A plain ES module among
// the scripts, and pure: recolor-theme.mjs does the file work, the command line and the printing.
//
// Each edit source (the edit file, a --set text, the donor theme) is one flat map of key to
// six-digit hex. A key is an anchor, a seed role or `git.<name>`; on a computed-form base it can
// also be any slot. A key given twice refuses the run.
//
// A colors-form base sets the color roles named, and nothing else moves. On a computed-form base,
// in this order:
//   - an anchor sets its gray stop, and its change fades out over the stops up to the next anchor;
//   - a git color takes the slots makeColors gives it;
//   - a seed role takes the slots makeColors gives it, with the seed itself as the fill. When the
//     app would not paint that, the fill is the nearest shade of the seed that it paints;
//   - a slot is set as given, over all of the above.
// Every other slot of the base stays byte for byte.
//
// slotReach tells which slots a key can move, by these same rules, for the color map's script.

import { makeColors } from '../hooks/make-colors.js'
import { ANCHORS, ANCHOR_STOPS, GIT_KEYS, ROLE_NAMES, SLOT_NAMES, checkThemeFile, paintedColors } from '../hooks/theme-schema.js'
import { themeVerdict } from '../hooks/theme-verdict.js'
import { newTheme, newThemeVerdict } from './new-theme.mjs'
import { Refusal, indented } from './script-run.mjs'
import { flatTextNote, paintedSlots } from './theme-reading.mjs'

const HEX = /^#[0-9a-f]{6}$/i
const GIT_PREFIX = 'git.'
/** The keys that both forms take: the anchors, the seed roles and the git colors. */
export const COLOR_ROLES = [...ANCHORS, ...ROLE_NAMES, ...GIT_KEYS.map(name => `${GIT_PREFIX}${name}`)]
const GRAY_STOPS = SLOT_NAMES.filter(slot => slot.startsWith('gray-')).map(slot => Number(slot.slice('gray-'.length)))

// ---- which slots a key moves ----

/** True for a slot of the seed role `role`. */
const isRoleSlot = role => slot => slot.startsWith(`role-${role}-`)
/** True for a slot of the git color `name`: its text, and its fill where it has one. */
const isGitSlot = name => slot => slot.endsWith(`-git-${name}`)

/**
 * The two `marks` a gray stop lies between, and its `share` of the way from `below` to `above`.
 * On a mark, and past an end mark, both are that mark. `marks` is a list of `{ stop }`, sorted.
 */
function between(stop, marks) {
  const below = marks.findLast(mark => mark.stop <= stop) ?? marks[0]
  const above = marks.find(mark => mark.stop >= stop) ?? marks.at(-1)

  return { below, above, share: above === below ? 0 : (stop - below.stop) / (above.stop - below.stop) }
}

/** How far the gray slots follow `anchor`, as slotReach answers it. */
function grayReach(anchor, mode, colors) {
  const own = ANCHOR_STOPS[mode][anchor]
  const placed = ANCHORS.filter(name => colors === undefined || name === anchor || colors[name] !== undefined)
  const marks = [...new Set(placed.map(name => ANCHOR_STOPS[mode][name]))].sort((a, b) => a - b).map(stop => ({ stop }))

  return GRAY_STOPS.flatMap(stop => {
    const { below, above } = between(stop, marks)
    const isPastEnd = below === above && stop !== below.stop
    // makeColors carries the line through the last two anchors on past the end one.
    const sources = isPastEnd && colors !== undefined ? (stop < below.stop ? marks.slice(0, 2) : marks.slice(-2)) : [below, above]

    if (!sources.some(mark => mark.stop === own)) {
      return []
    }

    return [[`gray-${stop}`, stop === own || (isPastEnd && colors === undefined) ? 'whole' : 'part']]
  })
}

/**
 * The slots that an edit of `key` can move in `mode`, as a Map of slot to `whole` (it takes the
 * key's color or its whole change, or belongs to the key's role) or `part` (it moves some of the
 * way). `colors` is the `colors` of a colors-form theme, where only the anchors it gives hold
 * their stops; leave it out for a computed-form theme.
 */
export function slotReach(key, mode, colors) {
  if (ROLE_NAMES.includes(key)) {
    return new Map(SLOT_NAMES.filter(isRoleSlot(key)).map(slot => [slot, 'whole']))
  }
  if (key.startsWith(GIT_PREFIX)) {
    return new Map(SLOT_NAMES.filter(isGitSlot(key.slice(GIT_PREFIX.length))).map(slot => [slot, 'whole']))
  }
  if (!ANCHORS.includes(key)) {
    return new Map([[key, 'whole']])
  }
  const reach = new Map(grayReach(key, mode, colors))

  if (colors !== undefined) {
    // makeColors picks the text on a role's fill from the ends of the gray ramp, and in dark mode
    // takes the tooltip's colors from them.
    if (reach.has('gray-0') || reach.has('gray-900')) {
      ROLE_NAMES.forEach(role => reach.set(`role-${role}-on`, 'part'))
    }
    for (const [slot, gray] of mode === 'dark' ? [['role-tooltip-bg', 'gray-900'], ['role-tooltip-fg', 'gray-0']] : []) {
      if (reach.has(gray)) {
        reach.set(slot, reach.get(gray))
      }
    }
  }

  return reach
}

// ---- the edits ----

/**
 * One edit map, every hex in lower case, from checked sources: `[where, edits]` pairs, where
 * `where` names the source in a refusal. Throws a Refusal for a bad source, or for a key two
 * sources give.
 */
function mergeEdits(sources, isColorsForm) {
  const known = isColorsForm ? COLOR_ROLES : [...COLOR_ROLES, ...SLOT_NAMES]
  const takes = `It takes: ${COLOR_ROLES.join(', ')}${isColorsForm ? '' : ', or a slot by its name, such as gray-200'}.`
  const merged = {}
  const owner = {}

  for (const [where, edits] of sources) {
    if (typeof edits !== 'object' || edits === null || Array.isArray(edits) || Object.keys(edits).length === 0) {
      throw new Refusal(`${where} must be a JSON object with at least one key. ${takes}`)
    }
    for (const [key, hex] of Object.entries(edits)) {
      if (!known.includes(key)) {
        throw new Refusal(`${where} has ${JSON.stringify(key)}, which is not something it can set. ${takes}`)
      }
      if (typeof hex !== 'string' || !HEX.test(hex)) {
        throw new Refusal(`${where}: ${key} is ${JSON.stringify(hex)}; it has to be six-digit hex such as #1a2b3c.`)
      }
      if (owner[key] !== undefined) {
        throw new Refusal(`${key} is given twice, by ${owner[key]} and by ${where}. Give each key once.`)
      }
      owner[key] = where
      merged[key] = hex.toLowerCase()
    }
  }

  return merged
}

/** One --set text, which holds an `=`, as an edit source. */
function setSource(text) {
  const at = text.indexOf('=')

  return [`--set ${text}`, { [text.slice(0, at)]: text.slice(at + 1) }]
}

/** The donor's painted value of each anchor asked for. Throws a Refusal when its mode is not the base's. */
function donorEdits({ theme, verdict, anchors }, base) {
  if (theme.mode !== base.mode) {
    throw new Refusal(
      `the donor ${theme.id} is a ${theme.mode} theme and the base ${base.id} is a ${base.mode} theme; anchors copy only between themes of one mode.`,
    )
  }
  const painted = paintedColors(paintedSlots(theme, verdict.colors), theme.mode).anchors

  return Object.fromEntries(anchors.map(anchor => [anchor, painted[anchor].hex?.toLowerCase()]))
}

/** `hex` when it changes `old`, else `old` as the base wrote it, whatever its case. */
const settled = (old, hex) => (hex === undefined || hex.toLowerCase() === old?.toLowerCase() ? old : hex)

// ---- a computed-form base ----

const rgb = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16))
const toHex = color => `#${color.map(value => Math.min(255, Math.max(0, Math.round(value))).toString(16).padStart(2, '0')).join('')}`
const minus = (a, b) => a.map((value, i) => value - b[i])

/**
 * The gray slots after the anchor edits. Between two anchors a stop moves by a mix of their
 * changes, by stop number, so the theme's own gray curve stays; past an end anchor it moves by
 * that anchor's whole change. Throws a Refusal when two anchors want one stop in two colors.
 */
function graySlots(was, mode, edits) {
  const placed = new Map()

  for (const anchor of ANCHORS) {
    const stop = ANCHOR_STOPS[mode][anchor]
    const given = edits[anchor]
    const other = placed.get(stop)

    if (given !== undefined && other?.given !== undefined && other.given !== given) {
      throw new Refusal(
        `In ${mode} mode the design system paints ${other.anchor} and ${anchor} with the same gray (gray-${stop}), so they need the same color; got ${other.given} and ${given}. Give them one color, or leave one out.`,
      )
    }
    if (other?.given === undefined) {
      const old = rgb(was[`gray-${stop}`])

      placed.set(stop, { stop, anchor, given, change: given === undefined ? [0, 0, 0] : minus(rgb(given), old) })
    }
  }
  const knots = [...placed.values()].sort((a, b) => a.stop - b.stop)

  return Object.fromEntries(
    GRAY_STOPS.map(stop => {
      const { below, above, share } = between(stop, knots)
      const moved = rgb(was[`gray-${stop}`]).map((value, i) => value + below.change[i] * (1 - share) + above.change[i] * share)

      return [`gray-${stop}`, toHex(moved)]
    }),
  )
}

/** The slots that `isMine` picks from what makeColors gives for `parts` (its `roles` and `git`) on the grays in `slots`. */
function madeSlots(slots, mode, { roles, git }, isMine) {
  const stops = Object.fromEntries(GRAY_STOPS.map(stop => [stop, slots[`gray-${stop}`]]))
  const made = makeColors({ label: 'recolor', only: mode, roles, [mode]: { gray: { stops }, git } }).theme.inputs[mode]

  return Object.fromEntries(Object.entries(made).filter(([slot]) => isMine(slot)))
}

/**
 * A role's slots with `seed` as its fill, at the held stop whose color is nearest the seed. When
 * the app would not paint `theme` with them, the slots of the nearest shade it paints; when it
 * paints none, the first ones, so the refusal is about the color asked for.
 */
function roleSlots(theme, role, seed) {
  const prefix = `role-${role}-`
  const slotsFor = spec => madeSlots(theme.computed, theme.mode, { roles: { [role]: spec } }, isRoleSlot(role))
  const doesPaint = slots => themeVerdict({ ...theme, computed: { ...theme.computed, ...slots } }).errors.length === 0
  const distance = hex => Math.hypot(...minus(rgb(hex), rgb(seed)))
  const shades = Object.entries(slotsFor(seed))
    .filter(([slot]) => /\d$/.test(slot))
    .sort(([, a], [, b]) => distance(a) - distance(b))
    .map(([slot]) => Number(slot.slice(prefix.length)))
  const exact = slotsFor({ seed, fillShade: shades[0], stops: { [shades[0]]: seed } })

  return doesPaint(exact) ? exact : (shades.map(fillShade => slotsFor({ seed, fillShade })).find(doesPaint) ?? exact)
}

/** A computed-form base's edits. Answers the new slots, in slot order, and a note for each seed that is not the fill. */
function recolorSlots(source, edits) {
  const { computed: was, mode } = source
  const fillOf = role => `role-${role}-fill`
  let now = { ...was, ...graySlots(was, mode, edits) }

  for (const name of GIT_KEYS.filter(key => edits[`${GIT_PREFIX}${key}`] !== undefined)) {
    now = { ...now, ...madeSlots(now, mode, { git: { [name]: edits[`${GIT_PREFIX}${name}`] } }, isGitSlot(name)) }
  }
  for (const role of ROLE_NAMES.filter(name => settled(was[fillOf(name)], edits[name]) !== was[fillOf(name)])) {
    now = { ...now, ...roleSlots({ ...source, computed: now }, role, edits[role]) }
  }
  const slots = Object.fromEntries(SLOT_NAMES.map(slot => [slot, settled(was[slot], edits[slot] ?? now[slot])]))
  const shifted = ROLE_NAMES.filter(role => edits[role] !== undefined && edits[fillOf(role)] === undefined && slots[fillOf(role)].toLowerCase() !== edits[role])

  return {
    slots,
    notes: shifted.map(role => `${fillOf(role)} is ${slots[fillOf(role)]}, not ${edits[role]}: the app won't paint this theme with that color, so the fill is the nearest shade of it that paints.`),
  }
}

// ---- a colors-form base ----

/** A colors form as one flat map of color role to hex, each git color under `git.<name>`. */
const flatRoles = ({ git = {}, ...roles }) => ({ ...roles, ...Object.fromEntries(Object.entries(git).map(([name, hex]) => [`${GIT_PREFIX}${name}`, hex])) })

/** A colors-form base's edits: the new `colors`, with the color roles in order and `git` last. */
function recolorRoles(colors, edits) {
  const was = flatRoles(colors)
  const pick = (keys, prefix = '') =>
    Object.fromEntries(keys.map(key => [key, settled(was[`${prefix}${key}`], edits[`${prefix}${key}`])]).filter(([, hex]) => hex !== undefined))
  const git = pick(GIT_KEYS, GIT_PREFIX)

  return { ...pick([...ANCHORS, ...ROLE_NAMES]), ...(Object.keys(git).length === 0 ? {} : { git }) }
}

// ---- the run ----

/**
 * A warning's slot pair: its text before " is ", such as `border on surface-1`. A default bubble
 * color drops out, so a bubble pair whose default moves stays one pair.
 */
const warningPair = warning => warning.split(' is ')[0].replace(/ \(default #[0-9a-f]{6}\)/g, '')

/** The new theme's warnings against the base's, matched by slot pair: `added`, `gone` and the `kept` count. */
function warningDiff(before, after) {
  const without = (list, other) => {
    const pairs = new Set(other.map(warningPair))

    return list.filter(warning => !pairs.has(warningPair(warning)))
  }
  const added = without(after, before)

  return { added, gone: without(before, after), kept: after.length - added.length }
}

/**
 * One Recolor, from parsed values. Takes `{ base: { path, theme }, id, label, editFile:
 * { path, value }, set, donor: { arg, theme, verdict, anchors } }`: `label`, `editFile` and
 * `donor` are optional, `set` lists the raw --set texts, each holding an `=`, and `donor` is
 * the theme and Verdict readTheme answers, with the --from-theme argument and the anchors to
 * copy. Each path or argument is only named in refusals. An `editFile` whose value is `null`
 * is still an edit file. Answers `{ theme, copied, unit, changes, warningDiff, notes, flatText }`,
 * with `copied` undefined when there is no donor. Throws a Refusal; never changes its input.
 */
export function recolorTheme({ base: { path, theme: source }, id, label, editFile, set, donor }) {
  const problems = checkThemeFile(source)

  if (problems.length > 0) {
    throw new Refusal(`${path} is not a valid theme file:\n${indented(problems)}`)
  }
  const isColorsForm = source.computed === undefined
  const copied = donor === undefined ? undefined : donorEdits(donor, source)
  const edits = mergeEdits(
    [
      ...(editFile === undefined ? [] : [[`the edit file ${editFile.path}`, editFile.value]]),
      ...set.map(setSource),
      ...(donor === undefined ? [] : [[`--from-theme ${donor.arg}`, copied]]),
    ],
    isColorsForm,
  )
  const { slots, notes } = isColorsForm ? { notes: [] } : recolorSlots(source, edits)
  const colors = isColorsForm ? recolorRoles(source.colors, edits) : undefined
  const [was, now] = isColorsForm ? [flatRoles(source.colors), flatRoles(colors)] : [source.computed, slots]
  const changed = Object.keys(now).filter(key => now[key] !== was[key])

  if (changed.length === 0) {
    throw new Refusal('the edit changes nothing: every color it names is already the theme\'s own.')
  }
  const theme = newTheme({ ...source, id, label: label ?? source.label, colors, computed: slots })
  const verdict = newThemeVerdict(theme, 'recolored')

  return {
    theme,
    copied: donor === undefined ? undefined : { id: donor.theme.id, pairs: Object.entries(copied) },
    unit: isColorsForm ? 'color role' : 'slot',
    changes: changed.map(key => `${key}: ${was[key] ?? '(unset)'} -> ${now[key]}`),
    warningDiff: warningDiff(themeVerdict(source).warnings, verdict.warnings),
    notes: source.terminal === undefined ? notes : [...notes, `${id} has a terminal block, and this recolor did not change it.`],
    flatText: flatTextNote(theme, verdict.colors),
  }
}
