import assert from 'node:assert/strict'
import test from 'node:test'
import { LEGACY_RULE_VERSION, MAX_SEED, plantsForDay, starter } from '../src/engine/config.js'
import {
  availableTrialSettings, trialOutcome, trialSeeds, trialSetups, trialStatistics,
} from '../src/repeatable-trials.js'

test('trial seeds preserve order and reject duplicates, partial numbers, and overflow', () => {
  assert.deepEqual(trialSeeds({ mode: 'range', first: 18, count: 3 }), [18, 19, 20])
  assert.deepEqual(trialSeeds({ mode: 'list', list: `90, 18\n${MAX_SEED}` }), [90, 18, MAX_SEED])
  assert.throws(() => trialSeeds({ mode: 'list', list: '18 018' }), /only once/)
  assert.throws(() => trialSeeds({ mode: 'list', list: '18, 2e3' }), /whole numbers/)
  assert.throws(() => trialSeeds({ mode: 'list', list: '18' }), /2–20/)
  assert.throws(() => trialSeeds({ mode: 'range', first: MAX_SEED, count: 2 }), /Each seed/)
  assert.throws(() => trialSeeds({ mode: 'range', first: 1, count: 21 }), /2–20/)
})

test('trials preserve the rules version, later food anchors, and every shared setting', () => {
  const setup = { ...starter(), scheduleMode: 'ramp', schedule: [{ day: 40, food: 300 }] }
  const [baseline, variant] = trialSetups(setup, 'placement', 'patches', 30)
  assert.deepEqual(baseline, setup)
  assert.deepEqual(variant, { ...baseline, foodPlacement: 'patches' })
  assert.equal(plantsForDay(baseline, 30), plantsForDay(setup, 30))
  assert.throws(() => trialSetups(setup, 'placement', 'scattered', 30), /different value/)
  assert.throws(() => trialSetups(setup, 'placement', 'designed', 30), /available variant/)
  assert.throws(() => trialSetups(setup, 'supply', 9, 30), /Variant.*Starting plants/)
  assert.throws(() => trialSetups(setup, 'hunting', false, 101), /end day/)

  const older = starter(LEGACY_RULE_VERSION)
  assert.deepEqual(availableTrialSettings(older), ['supply', 'hunting'])
  const pair = trialSetups(older, 'hunting', false, 60)
  assert.deepEqual(pair, [{ ...older, days: 60 }, { ...older, days: 60, predation: false }])
})

test('enabling a saved habitat layout for the variant leaves patch geometry and food types intact', () => {
  const setup = starter()
  setup.habitatDesigner.patches = [{ x: 160, y: 150, radius: 25, types: ['berries'] }]
  const [baseline, variant] = trialSetups(setup, 'placement', 'designed', 30)
  assert.deepEqual(variant, { ...baseline, habitatDesigner: { ...baseline.habitatDesigner, enabled: true } })
  assert.equal(baseline.habitatDesigner.enabled, false)
})

test('trial statistics use completed pairs and include early or target-day extinctions', () => {
  function outcome(populations) {
    const summaries = populations.map((population, index) => ({ day: index + 1, rows: { all: { population } } }))
    return trialOutcome({ id: 'sample', summaries }, 3)
  }
  const early = outcome([8, 0])
  const atTarget = outcome([5, 5, 0])
  const survived = outcome([10, 12, 13])
  assert.deepEqual(early, { runId: 'sample', replayDay: 2, population: 0, extinctDay: 2 })
  assert.equal(atTarget.extinctDay, 3)
  assert.equal(survived.extinctDay, null)
  const rows = [{ results: [early, survived] }, { results: [atTarget, early] }]
  assert.equal(trialStatistics([], 0), null)
  assert.deepEqual(trialStatistics(rows, 0), { survived: 0, percent: 0, min: 0, median: 0, max: 0 })
  assert.deepEqual(trialStatistics(rows, 1), { survived: 1, percent: 50, min: 0, median: 6.5, max: 13 })
})
