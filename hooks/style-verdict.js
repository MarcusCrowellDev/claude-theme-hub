// The one verdict on a style file: can it apply. A plain ES module, so the mod and the
// Node scripts load the same file. It reads no file and makes no host call. Four
// exports: checkStyleDocument (value to problems), styleVerdict (value to verdict),
// styleTextVerdict (text to verdict) and styleVerdictReport (the Verdict report, which
// `/theme-hub style check` and the Validator print). A style has errors only: no colors,
// no warnings.
// The rules of the header a style file shares with a theme file are checkHeader, in
// theme-schema.js.

import { checkStyle, RESERVED_STYLE_IDS } from './style-schema.js'
import { checkHeader } from './theme-schema.js'
import { parseThemeText } from './theme-verdict.js'

const TOP_KEYS = ['schema', 'id', 'label', 'description', 'author', 'source', 'parts']

const isRecord = value => typeof value === 'object' && value !== null && !Array.isArray(value)
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key)

/**
 * Every rule of the style file type. Returns the problems as plain lines, each starting
 * with the path it concerns; an empty list means valid. `fileName` is the file's name
 * without `.json`, when known: the id must match it.
 */
export function checkStyleDocument(value, fileName) {
  if (!isRecord(value)) {
    return ['a style file must be a JSON object']
  }
  const problems = []

  for (const key of Object.keys(value)) {
    if (key === 'mode') {
      problems.push('mode is not allowed: a style has no mode')
    } else if (!TOP_KEYS.includes(key)) {
      problems.push(`${key} is not a known key`)
    }
  }

  checkHeader(value, fileName, RESERVED_STYLE_IDS, problems)

  if (!has(value, 'parts')) {
    problems.push('parts is required')
  } else {
    checkStyle(value.parts, 'parts', problems)
  }

  return problems
}

/** The verdict on a parsed style file: `{ errors }`. `fileName` makes the id match it when given. */
export function styleVerdict(value, fileName) {
  return { errors: checkStyleDocument(value, fileName) }
}

/** The verdict on a style file's text: the parse step, then the value verdict. */
export function styleTextVerdict(text, fileName) {
  const parsed = parseThemeText(text)

  return 'error' in parsed ? { errors: [parsed.error] } : styleVerdict(parsed.value, fileName)
}

/**
 * The Verdict report of one style: a head line, then the error lines, with no newline at the
 * end. `name` is printed as given. A style's report never mentions warnings.
 */
export function styleVerdictReport(name, { errors }) {
  const head = errors.length > 0 ? `invalid, ${errors.length} error${errors.length === 1 ? '' : 's'}` : 'ok, 0 errors'

  return [`${name}: ${head}`, ...errors.map(line => `  error: ${line}`)].join('\n')
}
