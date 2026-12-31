export type ThemeMode = 'dark' | 'light'

export type ThemeFileColors = {
  'surface-0': string
  'surface-1'?: string
  'surface-2'?: string
  'surface-3'?: string
  'text-primary': string
  'text-secondary'?: string
  'text-muted'?: string
  accent: string
  danger: string
  success: string
  warning: string
  pro: string
  git?: {
    added?: string
    removed?: string
    modified?: string
    merged?: string
    closed?: string
    conflicting?: string
    draft?: string
  }
}

export type ThemeFileBubbles = {
  'bg-user-message'?: string
  'text-user-message'?: string
  'bg-assistant-message'?: string
  'text-assistant-message'?: string
}

/** A theme file. Exactly one of `colors` and `computed` is present. */
export type ThemeFile = {
  schema: 1
  id: string
  label: string
  mode: ThemeMode
  description: string
  author: string
  source?: string
  colors?: ThemeFileColors
  computed?: Record<string, string>
  codeTheme?: string
  contrast?: 'more'
  bubbles?: ThemeFileBubbles
  terminal?: { base: string; overrides: Record<string, string> }
}

/** A theme file's keys, the only ones it may have. New theme files are written in this order. */
export const THEME_KEYS: readonly (keyof ThemeFile)[]

/** The 101 host slot names of the computed form. */
export const SLOT_NAMES: readonly string[]

/** The surface and text colors of the colors form, each painted at one gray stop. */
export type Anchor = 'surface-0' | 'surface-1' | 'surface-2' | 'surface-3' | 'text-primary' | 'text-secondary' | 'text-muted'

/** The seven anchors, in table order. */
export const ANCHORS: readonly Anchor[]

/** The gray stop each anchor paints, per mode. */
export const ANCHOR_STOPS: Readonly<Record<ThemeMode, Readonly<Record<Anchor, number>>>>

/** The five seed roles. */
export const ROLE_NAMES: readonly ('accent' | 'danger' | 'success' | 'warning' | 'pro')[]

/** The seven git colors a colors-form theme may give. */
export const GIT_KEYS: readonly (keyof NonNullable<ThemeFileColors['git']>)[]

/**
 * One color role as the app shows it: the computed slot that shows it, and the hex that slot
 * holds, as stored. `hex` is `undefined` when the slot is missing or holds no text.
 */
export type PaintedColor = { readonly slot: string; readonly hex: string | undefined }

/**
 * Which computed slot shows each color role in `mode`, and with which hex: the anchors at
 * their gray stops, the seed roles at their fill, the git colors at their text slot. `slots`
 * is a computed slot map. Each group is in the order of its list, and no hex changes case.
 */
export function paintedColors(
  slots: Readonly<Record<string, unknown>>,
  mode: ThemeMode,
): {
  anchors: Record<Anchor, PaintedColor>
  roles: Record<'accent' | 'danger' | 'success' | 'warning' | 'pro', PaintedColor>
  git: Record<keyof NonNullable<ThemeFileColors['git']>, PaintedColor>
}

/** The host's rule for colors.id. */
export const ID_PATTERN: RegExp

/** Ids the commands use as words. */
export const RESERVED_IDS: readonly string[]

/** The six bases the CLI theme file accepts. */
export const TERMINAL_BASES: readonly string[]

/**
 * The header a theme file and a style file share: `schema`, `id`, `label`, `description`,
 * `author` and the optional `source`. Adds one line per fault to `problems`, in that order.
 * `value` is the parsed file, which the caller has found to be an object.
 */
export function checkHeader(value: unknown, fileName: string | undefined, reservedIds: readonly string[], problems: string[]): void

/**
 * Every rule of the theme file type, for both forms. Returns the problems as
 * plain lines; an empty list means valid. `fileName` is the file's name without
 * `.json`, when known: the id must match it.
 */
export function checkThemeFile(value: unknown, fileName?: string): string[]
