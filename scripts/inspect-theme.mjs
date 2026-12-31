// Shows what a theme paints: one theme, or two side by side. Read-only.
//
//   node inspect-theme.mjs <theme> [<other theme>] --data <folder>
//
// Each theme is a path or an id. An argument with a path separator or a .json ending is a
// path; anything else is an id, looked up as <id>.json in the user themes folder, then in the
// bundled themes folder. The user themes folder is the themes folder in --data, theme-hub's
// data folder (<Claude config folder>/plugins/data/<plugin id>). Only an id needs --data.
//
// One theme prints its id, label, mode and form; the seven anchors, each with its stop in
// the theme's mode and its painted hex; the five roles' painted fills; the seven git text
// colors; and the contrast of text-primary, text-secondary and text-muted on surface-0.
// Two themes print the same rows, one column each, and mark a row whose painted values
// differ with "*". Values are read through buildColors, so both forms show what the app
// paints. A theme with Flat text gets a note. A theme that builds but has Verdict errors
// still prints, under a line that says so.
//
// Exit code: 0 printed, 1 a theme is not found, not valid JSON, fails the schema or its
// colors cannot be built, 64 bad usage (an id with no --data included), 70 the script crashed (script-run.mjs).

import { paintedColors } from '../hooks/theme-schema.js'
import { ratio } from '../hooks/theme-verdict.js'
import { EXIT_OK, TEXT, UsageError, count, readOptions, runMain } from './script-run.mjs'
import { flatTextNote, paintedSlots, readTheme } from './theme-reading.mjs'

const USAGE = 'usage: node inspect-theme.mjs <theme> [<other theme>] --data <folder>'

const TEXTS = ['text-primary', 'text-secondary', 'text-muted']
const MISSING = '(missing)'

const isHex = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
const rgb = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16))

/** The one or two theme arguments, and the data folder when it is given. Throws UsageError. */
function parseArgs(argv) {
  const { positional, options } = readOptions(argv, { '--data': TEXT })

  if (positional.length < 1 || positional.length > 2) {
    throw new UsageError('give one theme, or two to compare')
  }

  return { targets: positional, data: options.data }
}

/** The contrast text of `fg` on `bg`, such as `12.10:1`, or `(missing)` when either is not a hex color. */
function contrastText(fg, bg) {
  return isHex(fg) && isHex(bg) ? `${ratio(rgb(fg), rgb(bg)).toFixed(2)}:1` : MISSING
}

/** The rows of one group of painted colors: each hex in lower case, after `prefix(slot)` when given. */
function rowsOf(group, prefix = () => '') {
  return Object.fromEntries(
    Object.entries(group).map(([name, { slot, hex }]) => {
      const key = hex?.toLowerCase()

      return [name, { key, text: `${prefix(slot)}${key ?? MISSING}` }]
    }),
  )
}

/**
 * Everything one theme shows. Each section maps a row's name to `text`, what a column
 * prints, and `key`, the value two columns are compared by (the painted hex, or the ratio).
 */
function describe({ theme, verdict }) {
  const { anchors, roles, git } = paintedColors(paintedSlots(theme, verdict.colors), theme.mode)
  const ratios = Object.fromEntries(TEXTS.map(text => [text, contrastText(anchors[text].hex, anchors['surface-0'].hex)]))

  return {
    theme,
    verdict,
    form: theme.computed === undefined ? 'colors' : 'computed',
    anchors: rowsOf(anchors, slot => `${slot} `),
    roles: rowsOf(roles),
    git: rowsOf(git),
    contrast: Object.fromEntries(Object.entries(ratios).map(([text, value]) => [text, { key: value, text: value }])),
  }
}

/** The names of one section across the described themes: the first theme's, then any the others add. */
const namesOf = (described, section) => [...new Set(described.flatMap(item => Object.keys(item[section])))]

/** The report lines: a "* " or "  " mark, the row name, then one cell per theme. */
function report(described) {
  const isPair = described.length > 1
  const blocks = [
    {
      title: undefined,
      rows: [
        ['id', described.map(item => item.theme.id)],
        ['label', described.map(item => item.theme.label)],
        ['mode', described.map(item => item.theme.mode)],
        ['form', described.map(item => item.form)],
      ].map(([name, cells]) => ({ name, cells, differs: false })),
    },
    ...[
      ['anchors (stop, painted hex):', 'anchors'],
      ['roles (painted fill):', 'roles'],
      ['git (painted text):', 'git'],
      ['contrast on surface-0:', 'contrast'],
    ].map(([title, section]) => ({
      title,
      rows: namesOf(described, section).map(name => {
        const entries = described.map(item => item[section][name])
        const keys = entries.map(entry => entry?.key)

        return { name, cells: entries.map(entry => entry?.text ?? MISSING), differs: isPair && new Set(keys).size > 1 }
      }),
    })),
  ]
  const nameWidth = Math.max(...blocks.flatMap(block => block.rows.map(row => row.name.length)))
  const widths = described.map((_, at) => Math.max(...blocks.flatMap(block => block.rows.map(row => row.cells[at].length))))
  const lines = []

  for (const block of blocks) {
    if (block.title !== undefined) {
      lines.push(block.title)
    }
    for (const row of block.rows) {
      const cells = row.cells.map((cell, at) => cell.padEnd(widths[at]))

      lines.push(`${row.differs ? '*' : ' '} ${row.name.padEnd(nameWidth)}  ${cells.join('  ')}`.trimEnd())
    }
  }

  return lines
}

/** The lines about a theme's Verdict errors and its Flat text, after the table. */
function extraLines(described) {
  const isPair = described.length > 1
  const lines = []

  for (const item of described) {
    const { errors } = item.verdict
    const who = isPair ? `${item.theme.id}: ` : ''

    if (errors.length > 0) {
      lines.push(`errors: ${who}this theme has ${count(errors.length, 'error')} and the app will not apply it:`)
      lines.push(...errors.map(line => `    error: ${line}`))
    }
  }
  for (const item of described) {
    const note = flatTextNote(item.theme, item.verdict.colors)

    if (note !== undefined) {
      lines.push(`note: ${isPair ? `${item.theme.id}: ` : ''}${note}`)
    }
  }

  return lines
}

function main(argv) {
  const { targets, data } = parseArgs(argv)
  const described = targets.map(target => describe(readTheme(target, data)))

  console.log(report(described).join('\n'))
  const extra = extraLines(described)

  if (extra.length > 0) {
    console.log(extra.join('\n'))
  }

  return EXIT_OK
}

runMain('inspect-theme', USAGE, () => main(process.argv.slice(2)))
