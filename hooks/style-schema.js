// The one schema check for theme-hub style rules. A plain ES module with no imports, so
// the mod and the Node validators load the same file. A style file's header and id rules
// are checkHeader in theme-schema.js, which style-verdict.js calls.

// Ids the style commands use as words.
export const RESERVED_STYLE_IDS = Object.freeze(['off', 'check'])

// Typography only. Colors, boxes and rotation belong elsewhere or nowhere, so each is
// refused with a reason. The ranges are the host's (ThemeTypeRule in the types), checked
// here so a bad style is invalid instead of failing at $.theme.set.
const STYLE_PARTS = ['Text', 'Heading', 'UserMessage', 'AssistantMessage', 'ToolUse']
const STYLE_LISTS = ['UserMessage', 'AssistantMessage']
const GENERIC_FONTS = ['sans', 'serif', 'mono', 'code', 'cursive']
const FONT_WEIGHTS = ['regular', 'medium', 'semibold', 'bold']
const COLOR_KEYS = ['color', 'backgroundColor', 'borderColor', 'fill']
const BOX_KEYS = [
  'radius', 'borderWidth', 'shadow', 'padding', 'paddingX', 'paddingY',
  'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
]

const isRecord = value => typeof value === 'object' && value !== null && !Array.isArray(value)
const isNumber = value => typeof value === 'number' && Number.isFinite(value)
const inRange = (value, low, high) => isNumber(value) && value >= low && value <= high
const between = (low, high) => ({ accepts: value => inRange(value, low, high), fault: `must be a number from ${low} to ${high}` })

// Each typography field: the values it takes, and what to say of any other.
const TYPE_RULES = {
  fontFamily: {
    accepts: value => Array.isArray(value) && value.length === 1 && GENERIC_FONTS.includes(value[0]),
    fault: `must be a list of one generic font: ${GENERIC_FONTS.join(', ')}`,
  },
  fontSize: between(11, 28),
  fontWeight: { accepts: value => FONT_WEIGHTS.includes(value), fault: `must be one of ${FONT_WEIGHTS.join(', ')}` },
  italic: { accepts: value => typeof value === 'boolean', fault: 'must be true or false' },
  letterSpacing: between(-1, 4),
  lineHeight: between(12, 48),
}

// Why `key` and `item` fail on `part`, or undefined when valid.
function faultOf(part, key, item, rule) {
  if (COLOR_KEYS.includes(key)) {
    return "is a color: colors belong in the theme's colors, and style takes typography only"
  }
  if (BOX_KEYS.includes(key)) {
    return 'is a box property: style takes typography only'
  }
  if (key === 'rotate') {
    return 'is a rotation: style takes typography only'
  }
  if (!Object.hasOwn(TYPE_RULES, key)) {
    return 'is not a known key'
  }
  if (part === 'ToolUse' && key !== 'fontFamily') {
    return 'is not allowed: ToolUse takes fontFamily alone'
  }
  if (!TYPE_RULES[key].accepts(item)) {
    return TYPE_RULES[key].fault
  }
  if (key === 'lineHeight' && isNumber(rule.fontSize) && item < rule.fontSize) {
    return `must not be less than fontSize (${rule.fontSize})`
  }

  return undefined
}

// One rule of one part. `path` is the rule's own path, such as parts.UserMessage[1].
function checkRule(part, rule, path, problems) {
  if (!isRecord(rule)) {
    problems.push(`${path} must be an object`)
    return
  }
  for (const [key, item] of Object.entries(rule)) {
    const fault = faultOf(part, key, item, rule)

    if (fault !== undefined) {
      problems.push(`${path}.${key} ${fault}`)
    }
  }
}

/**
 * A parts object at `prefix` (such as `'parts'` in a style file).
 * Pushes one line per problem onto `problems`.
 */
export function checkStyle(style, prefix, problems) {
  if (!isRecord(style)) {
    problems.push(`${prefix} must be an object`)
    return
  }
  for (const [part, rule] of Object.entries(style)) {
    const path = `${prefix}.${part}`

    if (!STYLE_PARTS.includes(part)) {
      problems.push(`${path} is not a known part (${STYLE_PARTS.join(', ')})`)
    } else if (Array.isArray(rule)) {
      if (!STYLE_LISTS.includes(part) || rule.length < 1 || rule.length > 4) {
        problems.push(`${path} takes a list only for UserMessage and AssistantMessage, of 1 to 4 rules`)
      } else {
        rule.forEach((item, index) => checkRule(part, item, `${path}[${index}]`, problems))
      }
    } else {
      checkRule(part, rule, path, problems)
    }
  }
}
