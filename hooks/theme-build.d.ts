import type { ThemeColors } from 'claude-code'

import type { makeColors } from './make-colors.js'
import type { ThemeFile, ThemeFileBubbles, ThemeMode } from './theme-schema.js'

/** The `makeColors` argument for a colors-form theme. */
export function makeColorsInput(theme: ThemeFile): Parameters<typeof makeColors>[0]

/** Adds the bubble colors the theme gives to the mode's inputs, after makeColors. */
export function withBubbles(colors: ThemeColors, mode: ThemeMode, bubbles: ThemeFileBubbles | undefined): ThemeColors

/** The `ThemeColors` for a theme of either form, bubbles included. Throws when makeColors refuses a color. */
export function buildColors(theme: ThemeFile): ThemeColors
