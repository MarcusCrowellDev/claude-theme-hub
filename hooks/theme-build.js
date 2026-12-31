// Builds the colors a theme sends to $.theme.set: the colors-to-makeColors
// mapping and the bubble merge. It only builds; theme-verdict.js judges the result.
// A plain ES module, so the mod and the Node scripts load the same file.

import { makeColors } from './make-colors.js'
import { ANCHORS, ROLE_NAMES } from './theme-schema.js'

// The values of `from` that are set, for the keys in `keys`. Absent keys stay
// out: $.theme.set refuses an undefined value.
function pick(from, keys) {
  const picked = {}

  for (const key of keys) {
    if (from[key] !== undefined) {
      picked[key] = from[key]
    }
  }

  return picked
}

// The mode-wide extras both forms carry: `codeTheme` as `{ [mode]: name }` and `contrast`.
// Absent keys stay out.
function modeExtras(theme) {
  return {
    ...(theme.codeTheme === undefined ? {} : { codeTheme: { [theme.mode]: theme.codeTheme } }),
    ...(theme.contrast === undefined ? {} : { contrast: theme.contrast }),
  }
}

/**
 * The `makeColors` argument for a colors-form theme: the five roles, the
 * mode's gray anchors and git colors, `codeTheme` as `{ [mode]: name }`,
 * `contrast`, and `only` set to the theme's mode.
 */
export function makeColorsInput(theme) {
  const colors = theme.colors ?? {}
  const git = colors.git === undefined ? {} : pick(colors.git, Object.keys(colors.git))
  const half = {
    gray: { anchors: pick(colors, ANCHORS) },
    ...(Object.keys(git).length === 0 ? {} : { git }),
  }

  return {
    label: theme.label,
    id: theme.id,
    roles: pick(colors, ROLE_NAMES),
    [theme.mode]: half,
    ...modeExtras(theme),
    only: theme.mode,
  }
}

/**
 * Adds the theme's bubble colors to the mode's inputs, after makeColors, which
 * doesn't take them. Adds only the keys the theme gives; returns `colors`
 * itself when it gives none.
 */
export function withBubbles(colors, mode, bubbles) {
  const given = bubbles === undefined ? {} : pick(bubbles, Object.keys(bubbles))

  if (Object.keys(given).length === 0) {
    return colors
  }

  return { ...colors, inputs: { ...colors.inputs, [mode]: { ...colors.inputs[mode], ...given } } }
}

/**
 * The `ThemeColors` for a theme of either form, with its bubble colors.
 * Throws when makeColors refuses a color; the message says what to change.
 */
export function buildColors(theme) {
  const base =
    theme.computed === undefined
      ? makeColors(makeColorsInput(theme)).theme
      : {
          v: 1,
          id: theme.id,
          label: theme.label,
          inputs: { [theme.mode]: { ...theme.computed } },
          ...modeExtras(theme),
        }

  return withBubbles(base, theme.mode, theme.bubbles)
}
