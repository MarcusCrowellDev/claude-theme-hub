// Apply, the rule start, the poll and the switch share: the cause matrix, the published style.

import { expect, test } from 'claude-code/testing'

import { warningCount } from '../hooks/apply.js'
import { switchText } from '../hooks/command-text.js'
import { errorText } from '../hooks/error-text.js'
import { publishedOf } from '../hooks/provider.js'
import { createSession, makeSessionState } from '../hooks/session.js'
import type { SwitchResult } from '../hooks/session.js'
import type { ThemeFile } from '../hooks/theme-schema.js'

import { darkColors, mocha, lightColors } from './fixture'
import { memoryHost } from './memory-host'
import {
  BAD_STYLES,
  BROKEN,
  CATALOGUE,
  CLEAN,
  COMPACT,
  MOCHA,
  OTHER,
  OTHER_LINE,
  OTHER_ORIGIN,
  READING,
  STYLES,
  argsOf,
  catalogueOf,
  cleanDark,
  driven,
  entryOf,
  expectRefused,
  expectStyleSwitched,
  expectSwitched,
  made,
  make,
  priorOf,
  startWith,
  styledArgs,
  stylePolled,
} from './session-kit'
import type { Cause, Ran } from './session-kit'

// Apply, through the three operations that call it.

const CAUSES: Cause[] = ['start', 'poll', 'switch']

/** The label each cause logs under. */
const labelOf = (cause: Cause, id: string): string => (cause === 'switch' ? id : `${id}.json`)

/** Narrows a `run` answer to a switch result; throws on start's or the poll's answer. */
function asSwitch(result: Ran): SwitchResult {
  if (result === undefined || typeof result === 'string' || !('kind' in result)) {
    throw new Error('expected a switch result')
  }

  return result
}

/** What the operation adds around a good apply of `id`: start's count line, the poll's debug line. */
function around(cause: Cause, id: string, warnings: readonly string[]) {
  return {
    transcript: cause === 'start' && warnings.length > 0 ? [`${id} applied with ${warningCount(warnings)}`] : [],
    debug: cause === 'poll' ? [`theme-hub: followed a switch to ${id} made in another session`] : [],
  }
}

/** Clean-dark with one bubble pair under 3:1 (the colors of tests\fixtures\bubbles-low.json): its only warning is the bubble line. */
const BUBBLY = entryOf({ ...cleanDark, id: 'bubbly', label: 'Bubbly', bubbles: { 'bg-user-message': '#303030', 'text-user-message': '#383838' } })

test('apply: one low bubble pair counts in "applied with N contrast warnings" and in the switch reply', async () => {
  const entries = [...CATALOGUE, BUBBLY]
  const start = await driven('start', 'bubbly', entries)

  await start.run()
  expect(argsOf(BUBBLY).warnings.length).toBe(1)
  expect(argsOf(BUBBLY).warnings[0]).toMatch(/bubble/i)
  expect(start.held.logs.transcript).toEqual(['bubbly applied with 1 contrast warning'])

  const switched = await driven('switch', 'bubbly', entries)
  const result = expectSwitched(asSwitch(await switched.run()))

  expect(result.warnings.length).toBe(1)
  expect(warningCount(result.warnings)).toBe('1 contrast warning')
  expect(switchText(entries, 'bubbly', result)).toContain('1 contrast warning')
})

test('warningCount: two contrast warnings are plural', async () => {
  expect(warningCount(['one', 'two'])).toBe('2 contrast warnings')
})

test('the clean-dark colors give no contrast warnings, and every fixture theme gives some', async () => {
  expect(argsOf(CLEAN).warnings).toEqual([])
  expect(argsOf(MOCHA).warnings.length).toBeGreaterThan(0)
  expect(argsOf(entryOf(darkColors)).warnings.length).toBeGreaterThan(0)
  expect(argsOf(entryOf(lightColors)).warnings.length).toBeGreaterThan(0)
})

for (const cause of CAUSES) {
  test(`apply (${cause}): applied with contrast warnings sets, publishes, records and writes the contrast list`, async () => {
    const { session, held, run } = await driven(cause, 'catppuccin-mocha', CATALOGUE, { seed: { applied: { entry: CLEAN } } })
    const checked = argsOf(MOCHA)
    const extra = around(cause, 'catppuccin-mocha', checked.warnings)
    const result = await run()

    expect(held.sets).toEqual([checked.args])
    expect(held.published).toEqual([publishedOf(mocha, checked.args.colors, null)])
    expect(session.view.appliedId).toBe('catppuccin-mocha')
    expect(session.view.appliedSignature).toBe(MOCHA.signature)
    expect(session.view.styleWarnings).toEqual([])
    expect(held.logs.transcript).toEqual(extra.transcript)
    // The id, not the file name, for every cause.
    expect(held.logs.debug).toEqual([`theme-hub: catppuccin-mocha ${warningCount(checked.warnings)}:\n${checked.warnings.join('\n')}`, ...extra.debug])
    // Start and a switch write the terminal file, the poll does not; only a switch writes the store.
    expect(held.terminalWrites).toEqual(cause === 'poll' ? [] : [checked.theme])
    expect(held.store.writes).toBe(cause === 'switch' ? 1 : 0)
    if (cause === 'switch') {
      const switched = expectSwitched(asSwitch(result))

      expect(switched.entry).toBe(MOCHA)
      expect(switched.theme.id).toBe('catppuccin-mocha')
      expect(switched.warnings).toEqual(checked.warnings)
      expect(switched.styleWarnings).toEqual([])
    } else if (cause === 'poll') {
      expect(result).toBe('reapplied')
    } else {
      expect(result).toBe(held.catalogue)
    }
  })

  test(`apply (${cause}): applied without contrast warnings writes no debug line of its own`, async () => {
    const { session, held, run } = await driven(cause, 'clean-dark', CATALOGUE)
    const result = await run()

    expect(held.published).toEqual([publishedOf(cleanDark, argsOf(CLEAN).args.colors, null)])
    expect(session.view.appliedId).toBe('clean-dark')
    expect(session.view.appliedSignature).toBe(CLEAN.signature)
    expect(held.logs.debug).toEqual(around(cause, 'clean-dark', []).debug)
    expect(held.logs.transcript).toEqual([])
    if (cause === 'switch') {
      const switched = expectSwitched(asSwitch(result))

      expect(switched.warnings).toEqual([])
      expect(switched.entry).toBe(CLEAN)
    }
  })

  test(`apply (${cause}): no theme.set carries a style, and no style line reaches a log or a reply`, async () => {
    const { session, held, run } = await driven(cause, 'clean-dark', CATALOGUE)
    const result = await run()

    expect(held.sets.length).toBe(1)
    expect(held.sets.some(args => 'style' in args)).toBe(false)
    expect(session.view.styleWarnings).toEqual([])
    expect(held.logs.transcript).toEqual([])
    if (cause === 'switch') {
      expect(expectSwitched(asSwitch(result)).styleWarnings).toEqual([])
    }
  })

  test(`apply (${cause}): a failed publish goes to the debug log and the apply stands`, async () => {
    const { session, held, run } = await driven(cause, 'clean-dark', CATALOGUE, { setup: { publishThrows: { reason: 'state busy' } } })
    const result = await run()

    expect(held.published).toEqual([])
    expect(session.view.appliedId).toBe('clean-dark')
    expect(held.logs.debug).toEqual([`theme-hub: ${labelOf(cause, 'clean-dark')}: could not publish the active theme: state busy`, ...around(cause, 'clean-dark', []).debug])
    if (cause === 'switch') {
      expect(expectSwitched(asSwitch(result)).entry).toBe(CLEAN)
    }
  })

  test(`apply (${cause}): an unknown id applies nothing`, async () => {
    const { session, held, run } = await driven(cause, 'nope', CATALOGUE, { seed: { applied: { entry: CLEAN } } })
    const before = session.view.styleWarnings
    const result = await run()
    // Start and the poll show the not-found warning; a switch answers unknown and shows nothing.
    const shown = cause === 'switch' ? [] : ['nope.json not found. No theme applied.']

    expect(before).toEqual([])
    expect(held.sets).toEqual([])
    expect(held.published).toEqual([])
    expect(held.statuses).toEqual(shown)
    expect(held.logs).toEqual({ transcript: shown, debug: [] })
    expect(session.view.appliedId).toBe('clean-dark')
    expect(session.view.styleWarnings).toEqual(before)
    if (cause === 'switch') {
      expect(result).toEqual({ kind: 'unknown' })
    }
  })

  test(`apply (${cause}): an invalid entry answers the entry and the reason, and applies nothing`, async () => {
    const { session, held, run } = await driven(cause, 'broken', CATALOGUE)
    const result = await run()
    const reason = BROKEN.problems[0] ?? ''
    const shown = cause === 'switch' ? [] : [`broken.json invalid. No theme applied: ${reason}`]

    expect(held.sets).toEqual([])
    expect(held.published).toEqual([])
    expect(held.statuses).toEqual(shown)
    expect(held.logs.transcript).toEqual(shown)
    // A poll's session applied another theme before the tick, and keeps it.
    expect(session.view.appliedId).toBe(cause === 'poll' ? priorOf('broken').id : undefined)
    if (cause === 'switch') {
      expect(result).toEqual({ kind: 'invalid', entry: BROKEN, reason })
    }
  })

  // The tests that moved behind `start` and `pollOnce` add the "could not apply" line those operations show.
  test(`apply (${cause}): a set that throws fails, with nothing recorded or published`, async () => {
    const { session, held, run } = await driven(cause, 'clean-dark', [CLEAN], {
      setup: { setThrows: { reason: 'refused' } },
      seed: { applied: { entry: MOCHA }, hasWarning: true },
    })
    const before = session.view.styleWarnings
    const result = await run()
    const shown = cause === 'switch' ? [] : ['could not apply clean-dark.json: refused']

    expect(before).toEqual([])
    expect(held.sets.length).toBe(1)
    expect(held.published).toEqual([])
    expect(held.statuses).toEqual(shown)
    expect(held.logs).toEqual({ transcript: shown, debug: [] })
    expect(session.view.appliedId).toBe('catppuccin-mocha')
    expect(session.view.appliedSignature).toBe(MOCHA.signature)
    expect(session.view.styleWarnings).toEqual(before)
    expect(session.view.hasWarning).toBe(true)
    expect(held.terminalWrites).toEqual([])
    expect(held.store.writes).toBe(0)
    if (cause === 'switch') {
      const refused = asSwitch(result)

      expect(refused).toMatchObject({ kind: 'refused', entry: CLEAN })
      expect(errorText(refused.kind === 'refused' ? refused.error : undefined)).toBe('refused')
    } else if (cause === 'poll') {
      expect(result).toBe('failed')
    } else {
      expect(result).toEqual(catalogueOf([CLEAN]))
    }
  })

  test(`apply (${cause}): the app refusing the theme with its style and then without it shows the second error`, async () => {
    // Each set throws an error of its own, so the text shows which one the person sees.
    const { session, held, run } = await driven(cause, 'clean-dark', CATALOGUE, {
      setup: {
        catalogue: catalogueOf(CATALOGUE, STYLES),
        storedStyle: 'reading',
        onSet: args => {
          throw new Error(args.style === undefined ? 'no such colors' : 'no serif here')
        },
      },
      seed: { applied: { entry: MOCHA } },
    })
    const result = await run()
    const shown = cause === 'switch' ? [] : ['could not apply clean-dark.json: no such colors']

    expect(held.sets).toEqual([styledArgs(CLEAN, READING), argsOf(CLEAN).args])
    expect(held.published).toEqual([])
    expect(held.statuses).toEqual(shown)
    expect(held.logs).toEqual({ transcript: shown, debug: [] })
    expect(session.view.appliedId).toBe('catppuccin-mocha')
    if (cause === 'switch') {
      const refused = asSwitch(result)

      expect(errorText(refused.kind === 'refused' ? refused.error : undefined)).toBe('no such colors')
      expect(switchText(CATALOGUE, 'clean-dark', refused)).toContain('no such colors')
      expect(switchText(CATALOGUE, 'clean-dark', refused)).not.toContain('no serif here')
    }
  })
}

test('apply (switch): one won\'t-paint line is enough to refuse a theme, and of several the first is the reason', async () => {
  // Muted text on the clean-dark surfaces: #707070 is under 3:1 on one of them, #404040 on all.
  const refusal = "Desktop won't paint this theme, because this text is under 3:1: text-placeholder"
  const cases = [
    { muted: '#707070', reason: `${refusal} on fill-field over surface-2 is 2.93:1 in dark mode; it needs 3.9:1 (the design system's own pair is 3.94:1, itself under 4.5:1).` },
    { muted: '#404040', reason: `${refusal} on surface-0 is 1.87:1 in dark mode; it needs 4.5:1 (the design system's own pair: 5.48:1).` },
  ]

  for (const { muted, reason } of cases) {
    const faint = entryOf({ ...cleanDark, id: 'faint', colors: { ...cleanDark.colors, 'text-muted': muted } } as ThemeFile)
    const { session, held } = make()
    const result = await session.switchTheme('faint', catalogueOf([faint]))

    expect(faint.problems).toEqual([])
    expect(result.kind === 'invalid' ? result.reason : result.kind).toBe(reason)
    expect(held.sets).toEqual([])
  }
})

test('apply (switch): a theme with one contrast warning gets its list in the debug log', async () => {
  const { held, run } = await driven('switch', 'bubbly', [BUBBLY])

  await run()
  expect(held.logs.debug).toEqual([`theme-hub: bubbly 1 contrast warning:\n${argsOf(BUBBLY).warnings[0]}`])
})

test('apply (switch): publishes, records the style, logs its warning, records the theme, clears the status line, leaves the step-aside, then lists the contrast', async () => {
  // Each host call after the set notes itself and what the session's view shows at that moment.
  const { host, state } = await made(
    { storedStyle: 'reading', styledSetThrows: { reason: 'no serif here' } },
    { applied: { entry: CLEAN }, appliedStyle: COMPACT, steppedAside: OTHER },
  )
  const steps: unknown[] = []
  const note = (step: string): void => {
    const { appliedId, appliedStyle, styleWarnings, steppedAside } = session.view

    steps.push([step, appliedId, appliedStyle?.id ?? 'none', styleWarnings?.length, steppedAside === undefined ? 'here' : 'aside'])
  }
  const session = createSession(
    {
      ...host,
      publish: value => {
        note('publish')

        return host.publish(value)
      },
      log: (text, to) => {
        note(to === 'debug' ? 'debug line' : 'transcript line')
        host.log(text, to)
      },
      setStatus: text => {
        note('status line')
        host.setStatus(text)
      },
      writeOverride: value => {
        note('step-aside cleared')

        return host.writeOverride(value)
      },
    },
    state,
  )

  expectSwitched(await session.switchTheme('catppuccin-mocha', catalogueOf(CATALOGUE, STYLES)))
  expect(steps).toEqual([
    ['publish', 'clean-dark', 'compact', 0, 'aside'],
    ['transcript line', 'clean-dark', 'none', 1, 'aside'],
    ['status line', 'catppuccin-mocha', 'none', 1, 'aside'],
    ['step-aside cleared', 'catppuccin-mocha', 'none', 1, 'here'],
    ['debug line', 'catppuccin-mocha', 'none', 1, 'here'],
  ])
})

// The step-aside rule by cause.

test('apply (start): a stepped-aside session applies nothing, and shows the step-aside line', async () => {
  const { session, held } = await made({ stored: 'clean-dark', catalogue: catalogueOf(CATALOGUE) }, { steppedAside: OTHER })

  expect(await session.start()).toBeUndefined()
  expect(held.scans).toBe(0)
  expect(held.sets).toEqual([])
  expect(held.published).toEqual([])
  expect(held.statuses).toEqual([OTHER_LINE])
  expect(held.overriddenBy).toBeUndefined()
  expect(session.view.appliedId).toBeUndefined()
  expect(session.view.steppedAside).toEqual(OTHER)
})

test('apply (poll): a stepped-aside session applies nothing', async () => {
  const { session, held, run } = await driven('poll', 'clean-dark', CATALOGUE, { seed: { steppedAside: OTHER } })

  expect(await run()).toBe('stepped-aside')
  expect(held.scans).toBe(0)
  expect(held.sets).toEqual([])
  expect(held.published).toEqual([])
  expect(held.statuses).toEqual([])
  expect(held.overriddenBy).toBeUndefined()
  expect(session.view.appliedId).toBe('catppuccin-mocha')
  expect(session.view.steppedAside).toEqual(OTHER)
})

// While another mod's theme stands, nothing warns on screen. A step-aside during start's scan leaves
// no line at all, since start looks no theme up; a refused set goes to the debug log only.

for (const id of ['nope', 'broken']) {
  test(`apply (start): the id "${id}" shows no warning when another mod stood aside during the scan`, async () => {
    const state = makeSessionState()
    const rival = make({}, state)
    const { session, held } = make({ stored: id, catalogue: catalogueOf(CATALOGUE), onScan: () => rival.session.noticeThemeCall(OTHER_ORIGIN, {}, 'set') }, state)

    expect(await session.start()).toBe(held.catalogue)
    expect(held.statuses).toEqual([])
    expect(held.logs).toEqual({ transcript: [], debug: [] })
    expect(held.sets).toEqual([])
    expect(session.view.steppedAside).toEqual(OTHER)
    expect(session.view.hasWarning).toBe(false)
  })
}

for (const cause of ['start', 'poll'] as const) {
  test(`apply (${cause}): a refused set shows no warning when another mod stood aside during it`, async () => {
    const state = makeSessionState()
    const rival = make({}, state)
    const { session, held, run } = await driven(cause, 'clean-dark', CATALOGUE, {
      state,
      setup: { onSet: () => rival.session.noticeThemeCall(OTHER_ORIGIN, {}, 'set'), setThrows: { reason: 'refused' } },
    })

    await run()
    expect(held.sets.length).toBe(1)
    expect(held.statuses).toEqual([])
    expect(held.logs).toEqual({ transcript: [], debug: ['theme-hub: stepped aside, so this warning is not shown: could not apply clean-dark.json: refused'] })
    expect(session.view.steppedAside).toEqual(OTHER)
    expect(session.view.hasWarning).toBe(false)
  })
}

test('apply (poll): a missing stored id shows no warning when another mod stood aside during the store read', async () => {
  const state = makeSessionState()
  const rival = make({}, state)
  const { host, held } = memoryHost({ stored: '' })
  const session = createSession(
    {
      ...host,
      readActive: async () => {
        await rival.session.noticeThemeCall(OTHER_ORIGIN, {}, 'set')

        return host.readActive()
      },
    },
    state,
  )

  expect(await session.pollOnce()).toBe('invalid')
  expect(held.statuses).toEqual([])
  expect(held.logs.transcript).toEqual([])
  expect(held.logs.debug.length).toBe(1)
  expect(session.view.steppedAside).toEqual(OTHER)
  expect(session.view.hasWarning).toBe(false)
})

for (const cause of ['start', 'poll'] as const) {
  test(`apply (${cause}): a step-aside during the set is not checked again, so the apply stands`, async () => {
    // Another session over the same handle stands aside during the set.
    const state = makeSessionState()
    const rival = createSession(memoryHost().host, state)
    const { session, held, run } = await driven(cause, 'clean-dark', CATALOGUE, { state, setup: { onSet: async () => { await rival.noticeThemeCall(OTHER_ORIGIN, {}, 'set') } } })

    await run()
    expect(held.sets.length).toBe(1)
    expect(held.published.length).toBe(1)
    expect(session.view.appliedId).toBe('clean-dark')
    expect(session.view.steppedAside).toEqual(OTHER)
  })
}

test('apply (switch): applies while stepped aside, and leaves step-aside on success', async () => {
  const { session, held } = await made({ overriddenBy: OTHER }, { steppedAside: OTHER })
  const result = expectSwitched(await session.switchTheme('clean-dark', catalogueOf(CATALOGUE)))

  expect(result.entry).toBe(CLEAN)
  expect(held.sets.length).toBe(1)
  expect(session.view.steppedAside).toBeUndefined()
  expect(held.overriddenBy).toBeNull()
  expect(held.logs.debug).toEqual([])
})

test('apply (switch): a failed apply keeps step-aside', async () => {
  const { session, held } = await made({ overriddenBy: OTHER, setThrows: { reason: 'refused' } }, { steppedAside: OTHER })

  expect((await session.switchTheme('clean-dark', catalogueOf(CATALOGUE))).kind).toBe('refused')
  expect(session.view.steppedAside).toEqual(OTHER)
  expect(held.overriddenBy).toEqual(OTHER)
})

test('apply (switch): an unknown or invalid id keeps step-aside', async () => {
  const { session, held } = await made({ overriddenBy: OTHER }, { steppedAside: OTHER })

  expect((await session.switchTheme('nope', catalogueOf(CATALOGUE))).kind).toBe('unknown')
  expect((await session.switchTheme('broken', catalogueOf(CATALOGUE))).kind).toBe('invalid')
  expect(session.view.steppedAside).toEqual(OTHER)
  expect(held.overriddenBy).toEqual(OTHER)
})

// The warning-clearing rule by cause.

test('apply (switch): clears the status line and the flag every time', async () => {
  const flagged = await made({}, { hasWarning: true })
  const clear = make()

  await flagged.session.switchTheme('clean-dark', catalogueOf(CATALOGUE))
  await clear.session.switchTheme('clean-dark', catalogueOf(CATALOGUE))
  expect(flagged.held.statuses).toEqual([undefined])
  expect(flagged.session.view.hasWarning).toBe(false)
  expect(clear.held.statuses).toEqual([undefined])
  expect(clear.session.view.hasWarning).toBe(false)
})

test('apply (poll): clears the status line and the flag only when the flag is set', async () => {
  const flagged = await driven('poll', 'clean-dark', CATALOGUE, { seed: { hasWarning: true } })
  const clear = await driven('poll', 'clean-dark', CATALOGUE)

  await flagged.run()
  await clear.run()
  expect(flagged.held.statuses).toEqual([undefined])
  expect(flagged.session.view.hasWarning).toBe(false)
  expect(clear.held.statuses).toEqual([])
})

test('apply (start): clears the warning an earlier copy of the module left, which the lost flag no longer marks', async () => {
  const { session, held } = make({ stored: 'clean-dark', catalogue: catalogueOf(CATALOGUE) })

  held.status = 'clean-dark.json not found. No theme applied.'
  expect(session.view.hasWarning).toBe(false)
  await session.start()
  expect(session.view.appliedId).toBe('clean-dark')
  expect(held.statuses).toEqual([undefined])
  expect(held.status).toBeUndefined()
})

test('apply (start): a step-aside during the set keeps its status line', async () => {
  const { session, held } = make({
    stored: 'clean-dark',
    catalogue: catalogueOf(CATALOGUE),
    onSet: async () => {
      await session.noticeThemeCall(OTHER_ORIGIN, {}, 'set')
    },
  })

  await session.start()
  expect(session.view.appliedId).toBe('clean-dark')
  expect(held.statuses).toEqual([OTHER_LINE])
})

for (const cause of ['switch', 'poll'] as const) {
  test(`apply (${cause}): a status clear that throws after a good set goes to the debug log, and the apply stands`, async () => {
    const { session, held, run } = await driven(cause, 'clean-dark', CATALOGUE, { setup: { statusThrows: { reason: 'no status line' } }, seed: { hasWarning: true } })

    await run()
    expect(session.view.appliedId).toBe('clean-dark')
    expect(held.published.length).toBe(1)
    expect(held.logs.debug).toEqual([`theme-hub: ${labelOf(cause, 'clean-dark')}: could not clear the warning status line: no status line`, ...around(cause, 'clean-dark', []).debug])
  })
}

test('apply (start): a transcript line that throws after a good set goes to the debug log', async () => {
  const { session, held } = startWith('clean-dark', {
    storedStyle: 'reading',
    catalogue: catalogueOf(CATALOGUE, STYLES),
    styledSetThrows: { reason: 'no serif here' },
    transcriptLogThrows: { reason: 'transcript closed', once: true },
  })

  await session.start()
  expect(held.logs.transcript).toEqual([])
  expect(held.logs.debug).toEqual(['theme-hub: clean-dark.json: could not write a transcript line: transcript closed'])
  // The apply stands.
  expect(session.view.appliedId).toBe('clean-dark')
})

// The published style: what each apply hands the provider.

/** What the apply published, as `published().style` would show it. */
const READING_PUBLISHED = { id: 'reading', label: 'Reading', parts: { Text: { fontFamily: ['serif'], fontSize: 18 } } }
const COMPACT_PUBLISHED = { id: 'compact', label: 'Compact', parts: { Text: { fontFamily: ['sans'], fontSize: 12 } } }

test('published style: start, a theme switch, a style switch and a poll reapply each publish the style that drew', async () => {
  const start = startWith('clean-dark', { storedStyle: 'reading', catalogue: catalogueOf(CATALOGUE, STYLES) })

  await start.session.start()
  expect(start.held.published.map(value => value?.style)).toEqual([READING_PUBLISHED])

  const theme = make({ stored: 'clean-dark', storedStyle: 'reading' })

  expectSwitched(await theme.session.switchTheme('catppuccin-mocha', catalogueOf(CATALOGUE, STYLES)))
  expect(theme.held.published.map(value => [value?.id, value?.style])).toEqual([['catppuccin-mocha', READING_PUBLISHED]])

  const style = await made({ catalogue: catalogueOf(CATALOGUE) }, { applied: { entry: CLEAN } })

  expectStyleSwitched(await style.session.switchStyle('reading', catalogueOf(CATALOGUE, STYLES)))
  expectStyleSwitched(await style.session.switchStyle('compact', catalogueOf(CATALOGUE, STYLES)))
  expect(style.held.published.map(value => value?.style)).toEqual([READING_PUBLISHED, COMPACT_PUBLISHED])

  const poll = await stylePolled('reading', COMPACT)

  expect(await poll.session.pollOnce()).toBe('reapplied')
  expect(poll.held.published.map(value => value?.style)).toEqual([READING_PUBLISHED])
})

test('published style: it carries a copy of the parts, so the session\'s own style is not shared', async () => {
  const { session, held } = startWith('clean-dark', { storedStyle: 'reading', catalogue: catalogueOf(CATALOGUE, STYLES) })

  await session.start()
  const parts = held.published[0]?.style?.parts as { Text: { fontSize: number } }

  parts.Text.fontSize = 99
  expect(session.view.appliedStyle?.parts).toEqual(READING.value?.parts)
  expect(READING.value?.parts).toEqual({ Text: { fontFamily: ['serif'], fontSize: 18 } })
})

test('published style: null with no active style, after off, after a bad stored style and after the bare retry', async () => {
  const none = startWith('clean-dark', { catalogue: catalogueOf(CATALOGUE, STYLES) })

  await none.session.start()
  expect(none.held.published.map(value => value?.style)).toEqual([null])

  const off = await made({ catalogue: catalogueOf(CATALOGUE) }, { applied: { entry: CLEAN }, appliedStyle: READING })

  expectStyleSwitched(await off.session.switchStyle(null, catalogueOf(CATALOGUE, STYLES)))
  expect(off.held.published.map(value => value?.style)).toEqual([null])

  for (const bad of BAD_STYLES) {
    const { session, held } = startWith('clean-dark', { catalogue: catalogueOf(CATALOGUE, STYLES), ...bad.setup })

    await session.start()
    expect({ name: bad.name, styles: held.published.map(value => value?.style) }).toEqual({ name: bad.name, styles: [null] })
  }

  // The app refuses the style at start, on a theme switch and on a poll; the bare retry draws none.
  const start = startWith('clean-dark', { storedStyle: 'reading', catalogue: catalogueOf(CATALOGUE, STYLES), styledSetThrows: { reason: 'no serif here' } })

  await start.session.start()
  expect(start.held.published.map(value => value?.style)).toEqual([null])

  const switched = make({ stored: 'catppuccin-mocha', storedStyle: 'reading', styledSetThrows: { reason: 'no serif here' } })

  expectSwitched(await switched.session.switchTheme('clean-dark', catalogueOf(CATALOGUE, STYLES)))
  expect(switched.held.published.map(value => value?.style)).toEqual([null])

  const poll = await stylePolled('reading', COMPACT, { styledSetThrows: { reason: 'no serif here' } })

  expect(await poll.session.pollOnce()).toBe('reapplied')
  expect(poll.held.published.map(value => value?.style)).toEqual([null])
})

test('published style: a refused style switch publishes nothing, so the old style stays published', async () => {
  const { session, held } = await made({ styledSetThrows: { reason: 'no serif here' } }, { applied: { entry: CLEAN }, appliedStyle: COMPACT })

  expectRefused(await session.switchStyle('reading', catalogueOf(CATALOGUE, STYLES)))
  expect(held.published).toEqual([])
})
