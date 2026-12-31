// The one schema check for a theme-hub theme file. A plain ES module with no imports,
// so the mod and the Node validator load the same file. Every rule of the theme file
// type lives here, for both forms. A theme holds colors only: text
// settings live in style files (style-schema.js). The rules of the header that theme
// files and style files share live here too (checkHeader), and style-verdict.js calls
// them. This module also holds the names a theme's colors go by (the seed roles, the
// git keys, the anchors and each anchor's gray stop) and the one rule for which computed
// slot shows each color role (paintedColors), which the hooks and the scripts import. It
// holds the list of a theme file's keys too (THEME_KEYS), which gives new theme files their
// order.

// The 101 slot names of the computed form, as makeColors writes them for one
// mode. A test checks this copy against make-colors.js.
export const SLOT_NAMES = Object.freeze([
  'gray-0', 'gray-10', 'gray-20', 'gray-30', 'gray-40', 'gray-50', 'gray-60', 'gray-70', 'gray-80', 'gray-90',
  'gray-100', 'gray-150', 'gray-200', 'gray-250', 'gray-300', 'gray-350', 'gray-400', 'gray-450', 'gray-500',
  'gray-550', 'gray-600', 'gray-650', 'gray-700', 'gray-750', 'gray-800', 'gray-810', 'gray-820', 'gray-830',
  'gray-840', 'gray-850', 'gray-860', 'gray-870', 'gray-880', 'gray-890', 'gray-900',
  'role-accent-50', 'role-accent-100', 'role-accent-250', 'role-accent-300', 'role-accent-400', 'role-accent-450',
  'role-accent-600', 'role-accent-700', 'role-accent-800', 'role-accent-850', 'role-accent-fill',
  'role-accent-fill-hover', 'role-accent-on',
  'role-danger-100', 'role-danger-250', 'role-danger-300', 'role-danger-400', 'role-danger-450', 'role-danger-600',
  'role-danger-700', 'role-danger-800', 'role-danger-fill', 'role-danger-fill-hover', 'role-danger-on',
  'role-success-100', 'role-success-250', 'role-success-400', 'role-success-450', 'role-success-600',
  'role-success-700', 'role-success-800', 'role-success-fill', 'role-success-fill-hover', 'role-success-on',
  'role-warning-100', 'role-warning-200', 'role-warning-250', 'role-warning-300', 'role-warning-600',
  'role-warning-700', 'role-warning-800', 'role-warning-fill', 'role-warning-fill-hover', 'role-warning-on',
  'role-pro-100', 'role-pro-250', 'role-pro-300', 'role-pro-400', 'role-pro-450', 'role-pro-600', 'role-pro-700',
  'role-pro-800', 'role-pro-fill', 'role-pro-fill-hover', 'role-pro-on',
  'role-tooltip-bg', 'role-tooltip-fg',
  'fill-git-added', 'fill-git-modified',
  'text-git-added', 'text-git-removed', 'text-git-modified', 'text-git-merged', 'text-git-closed',
  'text-git-conflicting', 'text-git-draft',
])

// The five seed roles: the role colors a colors-form theme gives and makeColors
// seeds each role's ramp from. A test checks this copy against SLOT_NAMES.
export const ROLE_NAMES = Object.freeze(['accent', 'danger', 'success', 'warning', 'pro'])

// The seven git colors a colors-form theme may give. A test checks this copy
// against SLOT_NAMES.
export const GIT_KEYS = Object.freeze(['added', 'removed', 'modified', 'merged', 'closed', 'conflicting', 'draft'])

// The gray stop each anchor paints, per mode: a copy of ANCHOR_STOPS in
// make-colors.js, which does not export it. A test checks this copy against it.
export const ANCHOR_STOPS = Object.freeze({
  light: Object.freeze({ 'surface-0': 20, 'surface-1': 10, 'surface-2': 0, 'surface-3': 0, 'text-primary': 900, 'text-secondary': 600, 'text-muted': 400 }),
  dark: Object.freeze({ 'surface-0': 900, 'surface-1': 850, 'surface-2': 830, 'surface-3': 800, 'text-primary': 50, 'text-secondary': 200, 'text-muted': 400 }),
})

// The seven anchors, in table order.
export const ANCHORS = Object.freeze(Object.keys(ANCHOR_STOPS.dark))

/**
 * The slot that shows each color role in `mode`, and the hex `slots` (a computed slot
 * map) holds there, as `{ slot, hex }`: the seven anchors at their gray stops, the five
 * seed roles at their fill, and the seven git colors at their text slot, each group in
 * the order of its list. A hex comes back as stored, its case kept; it is `undefined`
 * when the slot is missing or holds no text.
 */
export function paintedColors(slots, mode) {
  const group = (names, slotOf) =>
    Object.fromEntries(
      names.map(name => {
        const slot = slotOf(name)
        const value = slots[slot]

        return [name, { slot, hex: typeof value === 'string' ? value : undefined }]
      }),
    )

  return {
    anchors: group(ANCHORS, anchor => `gray-${ANCHOR_STOPS[mode][anchor]}`),
    roles: group(ROLE_NAMES, role => `role-${role}-fill`),
    git: group(GIT_KEYS, key => `text-git-${key}`),
  }
}

// The host's rule for colors.id; theme-hub uses the theme id as colors.id.
export const ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/

// Ids the commands use as words.
export const RESERVED_IDS = Object.freeze(['check', 'reload', 'style'])

// The six bases the CLI theme file accepts.
export const TERMINAL_BASES = Object.freeze([
  'dark', 'light', 'dark-daltonized', 'light-daltonized', 'dark-ansi', 'light-ansi',
])

const HEX = /^#[0-9a-f]{6}$/i

// A theme file's keys, the only ones it may have. New theme files are written in this order.
export const THEME_KEYS = Object.freeze([
  'schema', 'id', 'label', 'mode', 'description', 'author', 'source',
  'colors', 'computed', 'codeTheme', 'contrast', 'bubbles', 'terminal',
])
const COLORS_REQUIRED = ['surface-0', 'text-primary']
const BUBBLE_KEYS = ['bg-user-message', 'text-user-message', 'bg-assistant-message', 'text-assistant-message']
const COLOR_KEY_SET = new Set([...ANCHORS, ...ROLE_NAMES])
const SLOT_SET = new Set(SLOT_NAMES)

const isRecord = value => typeof value === 'object' && value !== null && !Array.isArray(value)
const isHex = value => typeof value === 'string' && HEX.test(value)

// A map whose every value is six-digit hex and whose keys are all in `allowed`.
function hexMap(value, path, allowed, problems) {
  if (!isRecord(value)) {
    problems.push(`${path} must be an object`)
    return
  }
  for (const [key, item] of Object.entries(value)) {
    if (!allowed.includes(key)) {
      problems.push(`${path}.${key} is not a known key`)
    } else if (!isHex(item)) {
      problems.push(`${path}.${key} must be six-digit hex such as #1a2b3c`)
    }
  }
}

function checkColorsForm(colors, problems) {
  if (!isRecord(colors)) {
    problems.push('colors must be an object')
    return
  }
  for (const key of COLORS_REQUIRED) {
    if (!Object.hasOwn(colors, key)) {
      problems.push(`colors.${key} is required`)
    }
  }
  for (const [key, item] of Object.entries(colors)) {
    if (key === 'git') {
      hexMap(item, 'colors.git', GIT_KEYS, problems)
    } else if (!COLOR_KEY_SET.has(key)) {
      problems.push(`colors.${key} is not a known key`)
    } else if (!isHex(item)) {
      problems.push(`colors.${key} must be six-digit hex such as #1a2b3c`)
    }
  }
  // The five roles have no default, so the colors form needs all of them.
  for (const key of ROLE_NAMES) {
    if (!Object.hasOwn(colors, key)) {
      problems.push(`colors.${key} is required`)
    }
  }
}

function checkComputedForm(computed, problems) {
  if (!isRecord(computed)) {
    problems.push('computed must be an object')
    return
  }
  for (const name of SLOT_NAMES) {
    if (!Object.hasOwn(computed, name)) {
      problems.push(`computed.${name} is missing: the host fills a missing slot from stock colors with no warning`)
    }
  }
  for (const [key, item] of Object.entries(computed)) {
    if (!SLOT_SET.has(key)) {
      problems.push(`computed.${key} is not a host slot name, so it paints nothing`)
    } else if (!isHex(item)) {
      problems.push(`computed.${key} must be six-digit hex such as #1a2b3c`)
    }
  }
}

function checkTerminal(terminal, problems) {
  if (!isRecord(terminal)) {
    problems.push('terminal must be an object with base and overrides')
    return
  }
  for (const key of Object.keys(terminal)) {
    if (key !== 'base' && key !== 'overrides') {
      problems.push(`terminal.${key} is not a known key`)
    }
  }
  if (typeof terminal.base !== 'string' || !TERMINAL_BASES.includes(terminal.base)) {
    problems.push(`terminal.base must be one of ${TERMINAL_BASES.join(', ')}`)
  }
  if (!isRecord(terminal.overrides)) {
    problems.push('terminal.overrides must be an object')
    return
  }
  for (const [key, item] of Object.entries(terminal.overrides)) {
    if (!isHex(item)) {
      problems.push(`terminal.overrides.${key} must be six-digit hex such as #1a2b3c`)
    }
  }
}

/**
 * The header a theme file and a style file share: `schema`, `id`, `label`,
 * `description`, `author` and the optional `source`. Adds one line per fault to
 * `problems`, in that order. `value` is the parsed file, an object: the caller refuses
 * anything else first. `fileName` is as in `checkThemeFile`, and `reservedIds` are the
 * ids this kind of file may not take.
 */
export function checkHeader(value, fileName, reservedIds, problems) {
  if (value.schema !== 1) {
    problems.push('schema must be 1')
  }

  if (typeof value.id !== 'string' || !ID_PATTERN.test(value.id)) {
    problems.push('id must be lowercase letters, digits and hyphens, start with a letter, at most 32 characters')
  } else if (reservedIds.includes(value.id)) {
    problems.push(`id "${value.id}" is reserved for a command`)
  } else if (fileName !== undefined && value.id !== fileName) {
    problems.push(`id "${value.id}" must match the file name "${fileName}"`)
  }

  if (typeof value.label !== 'string' || value.label.length < 1 || value.label.length > 64) {
    problems.push('label must be 1 to 64 characters')
  }
  for (const key of ['description', 'author']) {
    if (typeof value[key] !== 'string') {
      problems.push(`${key} must be a string`)
    }
  }
  if (Object.hasOwn(value, 'source') && typeof value.source !== 'string') {
    problems.push('source must be a string')
  }
}

/**
 * Every rule of the theme file type, both forms. Returns the problems as plain
 * lines, each starting with the path it concerns; an empty list means valid.
 * `fileName` is the file's name without `.json`, when known: the id must match it.
 */
export function checkThemeFile(value, fileName) {
  const problems = []
  if (!isRecord(value)) {
    return ['a theme file must be a JSON object']
  }

  for (const key of Object.keys(value)) {
    if (key === 'style') {
      problems.push('style moved out of themes: put it in a style file')
    } else if (!THEME_KEYS.includes(key)) {
      problems.push(`${key} is not a known key (backdrop and sound are not supported)`)
    }
  }

  checkHeader(value, fileName, RESERVED_IDS, problems)
  if (value.mode !== 'dark' && value.mode !== 'light') {
    problems.push('mode must be "dark" or "light"')
  }

  const hasColors = Object.hasOwn(value, 'colors')
  const hasComputed = Object.hasOwn(value, 'computed')
  if (hasColors === hasComputed) {
    problems.push('give exactly one of colors and computed')
  } else if (hasColors) {
    checkColorsForm(value.colors, problems)
  } else {
    checkComputedForm(value.computed, problems)
  }

  if (Object.hasOwn(value, 'codeTheme') && (typeof value.codeTheme !== 'string' || value.codeTheme === '')) {
    problems.push('codeTheme must be a non-empty string')
  }
  if (Object.hasOwn(value, 'contrast') && value.contrast !== 'more') {
    problems.push('contrast must be "more"')
  }
  if (Object.hasOwn(value, 'bubbles')) {
    hexMap(value.bubbles, 'bubbles', BUBBLE_KEYS, problems)
  }
  if (Object.hasOwn(value, 'terminal')) {
    checkTerminal(value.terminal, problems)
  }

  return problems
}
