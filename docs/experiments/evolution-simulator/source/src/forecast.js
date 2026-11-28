import { rulesFor } from './engine/config.js'
import { dawnForRun, step } from './engine/simulation.js'

export const MIN_NEURAL_HISTORY = 8

export function forecastEndpoint(rows) {
  const end = rows.at(-1)?.day
  return rows.length >= 3 && rows.at(-2).day === end - 1 && rows.at(-3).day === end - 2 ? end : null
}

export function forecastHorizon(rows, maximum) {
  if (forecastEndpoint(rows) == null) return 0
  const observed = consecutiveHistoryLength(rows)
  return Math.min(maximum, Math.max(1, Math.floor(observed / 3)))
}

export function consecutiveHistoryLength(rows) {
  if (!rows.length) return 0
  let observed = 1
  for (let index = rows.length - 2; index >= 0 && rows[index + 1].day === rows[index].day + 1; index--) observed++
  return observed
}

export function forecastCheckpoint(run, end) {
  return end === run.summaries.at(-1)?.day
    ? { day: end, ...run.latest }
    : run.checkpoints.findLast(point => point.day <= end)
}

export function simulateForecast({ setup, revisions, checkpoint, start, end, target, traitAdjustments, speciesActions }, progress = () => {}) {
  // Continue the actual seeded engine so food pressure and all species interactions
  // shape every forecast stat; do not add an independent random walk to chart values.
  const summaries = []
  let through = start
  let lastProgress = performance.now()

  for (let day = start + 1; day <= target && checkpoint.roster.length; day++) {
    const rules = rulesFor(setup, revisions, day)
    const state = dawnForRun(setup, revisions, day, checkpoint, traitAdjustments, speciesActions)
    let result
    do {
      result = step(state, rules, 20, true)
      const now = performance.now()
      if (now - lastProgress >= 1000) {
        progress()
        lastProgress = now
      }
    } while (!result)
    checkpoint = result.checkpoint
    through = day
    if (day > end) summaries.push(result.summary)
  }
  return { summaries, through, checkpoint }
}

export function pairedForecastRows(left, right, map) {
  const length = Math.max(left.length, right.length)
  return Array.from({ length }, (_, index) => map(left[index], right[index]))
}
