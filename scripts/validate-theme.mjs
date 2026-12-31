// Validates theme-hub theme files: one file, or every .json file in a folder.
//
//   node validate-theme.mjs <file-or-folder> [--check-name] [--summary]
//
// It asks the shared verdict module (hooks/theme-verdict.js) for each file's errors and
// warnings, the same verdict the mod gives, and prints them. --summary keeps each file's
// head line and its error lines and drops the warning lines; the "Checked N files" line
// and the exit codes stay.
//
// Exit code: 0 valid with no warnings, 1 errors or no verdict (missing path, bad JSON,
// empty folder), 2 warnings only, 64 bad usage, 70 the script crashed (script-run.mjs).

import { textVerdict, themeVerdictReport } from '../hooks/theme-verdict.js'
import { filesToCheck } from './script-files.mjs'
import { EXIT_OK, EXIT_REFUSED, EXIT_WARNINGS, UsageError, count, runMain } from './script-run.mjs'

const USAGE = 'usage: node validate-theme.mjs <theme file or folder> [--check-name] [--summary]'

/** The path and the flags. Throws a UsageError with no message, so only the usage text prints. */
function parseArgs(argv) {
  const paths = argv.filter(arg => !arg.startsWith('--'))
  const flags = argv.filter(arg => arg.startsWith('--'))

  if (paths.length !== 1 || flags.some(flag => flag !== '--check-name' && flag !== '--summary')) {
    throw new UsageError()
  }

  return { path: paths[0], isCheckName: flags.includes('--check-name'), isSummary: flags.includes('--summary') }
}

function main(argv) {
  const args = parseArgs(argv)
  const { reason, files } = filesToCheck(args.path, args.isCheckName)

  if (reason !== undefined) {
    console.log(`${args.path}: no verdict, 1 error\n  error: ${reason}`)

    return EXIT_REFUSED
  }
  const results = files.map(({ label, name, text, readFault }) =>
    readFault === undefined ? { label, ...textVerdict(text, name) } : { label, errors: [`cannot read the file: ${readFault}`], warnings: [] },
  )
  const failed = results.filter(result => result.errors.length > 0).length
  const warned = results.filter(result => result.errors.length === 0 && result.warnings.length > 0).length

  console.log(results.map(result => themeVerdictReport(result.label, result, args.isSummary)).join('\n\n'))
  console.log(`\nChecked ${count(results.length, 'file')}: ${failed} invalid, ${warned} with warnings only, ${results.length - failed - warned} ok.`)

  return failed > 0 ? EXIT_REFUSED : warned > 0 ? EXIT_WARNINGS : EXIT_OK
}

runMain('validate-theme', USAGE, () => main(process.argv.slice(2)))
