import {
  MAX_SEED, setupWithRuleDefaults, supportsHabitatDesign, usesFoodSeasonsRules,
  usesHabitatDesign, usesHabitatRules, validate,
} from './engine/config.js'
import { validHabitatDesign } from './engine/habitat-design.js'

export const MIN_TRIAL_SEEDS = 2
export const MAX_TRIAL_SEEDS = 20
export const DEFAULT_TRIAL_SEEDS = 10
export const DEFAULT_TRIAL_DAY = 30

const placementChoices = [
  { value: 'scattered', label: 'Scattered food' },
  { value: 'patches', label: 'Clustered food' },
  { value: 'designed', label: 'Habitat Designer layout' },
]
const toggleChoices = label => [{ value: true, label: `${label} on` }, { value: false, label: `${label} off` }]

export const trialSettings = {
  placement: {
    label: 'Food placement',
    read: setup => usesHabitatDesign(setup) ? 'designed' : setup.foodPlacement,
    choices: setup => supportsHabitatDesign(setup) &&
      validHabitatDesign({ ...setup.habitatDesigner, enabled: true }, setup.refugePercent)
      ? placementChoices : placementChoices.slice(0, 2),
    write: (setup, value) => ({
      ...setup,
      foodPlacement: value === 'designed' ? setup.foodPlacement : value,
      ...(supportsHabitatDesign(setup) && setup.habitatDesigner.enabled !== (value === 'designed') && {
        habitatDesigner: { ...setup.habitatDesigner, enabled: value === 'designed' },
      }),
    }),
  },
  supply: {
    label: 'Starting plant supply',
    read: setup => setup.food,
    write: (setup, value) => ({ ...setup, food: value }),
  },
  hunting: {
    label: 'Hunting',
    read: setup => setup.predation,
    choices: () => toggleChoices('Hunting'),
    write: (setup, value) => ({ ...setup, predation: value }),
  },
  seasons: {
    label: 'Food seasons',
    read: setup => setup.foodSeasons.enabled,
    choices: () => toggleChoices('Food seasons'),
    write: (setup, value) => ({ ...setup, foodSeasons: { ...setup.foodSeasons, enabled: value } }),
  },
}

export function availableTrialSettings(setup) {
  return [
    ...(usesHabitatRules(setup) ? ['placement'] : []),
    'supply', 'hunting',
    ...(usesFoodSeasonsRules(setup) ? ['seasons'] : []),
  ]
}

export function trialValueLabel(key, setup) {
  const { read, choices } = trialSettings[key]
  const value = read(setup)
  return choices?.(setup).find(choice => choice.value === value)?.label ?? `${value} plants`
}

export function trialSeeds({ mode, first, count, list }) {
  let seeds
  if (mode === 'list') {
    const entries = list.trim().split(/[\s,]+/).filter(Boolean)
    if (entries.some(entry => !/^\d+$/.test(entry))) throw new Error('Enter whole numbers separated by commas or spaces.')
    seeds = entries.map(Number)
  } else {
    if (!Number.isInteger(count) || count < MIN_TRIAL_SEEDS || count > MAX_TRIAL_SEEDS) {
      throw new Error('Choose 2–20 seeds.')
    }
    if (!Number.isInteger(first)) throw new Error('Enter a whole number for the first seed.')
    seeds = Array.from({ length: count }, (_, index) => first + index)
  }
  if (seeds.length < MIN_TRIAL_SEEDS || seeds.length > MAX_TRIAL_SEEDS) throw new Error('Choose 2–20 seeds.')
  if (seeds.some(seed => seed < 1 || seed > MAX_SEED)) throw new Error(`Each seed must be between 1 and ${MAX_SEED}.`)
  if (new Set(seeds).size !== seeds.length) throw new Error('Enter each seed only once.')
  return seeds
}

export function trialSetups(source, key, value, target) {
  if (!Number.isInteger(target) || target < 10 || target > 100) throw new Error('Choose an end day from 10 to 100.')
  if (!availableTrialSettings(source).includes(key)) throw new Error('Choose a setting supported by this run.')
  // Preserve later schedule anchors when the trial ends before the source run limit.
  const baseline = setupWithRuleDefaults(JSON.parse(JSON.stringify({ ...source, days: Math.max(source.days, target) })))
  const setting = trialSettings[key]
  if (value === setting.read(baseline)) throw new Error('Choose a different value for the variant.')
  if (setting.choices && !setting.choices(baseline).some(choice => choice.value === value)) {
    throw new Error('Choose an available variant value.')
  }
  const variant = setting.write(baseline, value)
  for (const [index, setup] of [baseline, variant].entries()) {
    const issue = Object.values(validate(setup))[0]
    if (issue) throw new Error(`${index === 0 ? 'Baseline' : 'Variant'}: ${issue}`)
  }
  return [baseline, variant]
}

export function trialOutcome(run, target) {
  const final = run.summaries.at(-1)
  return {
    runId: run.id,
    replayDay: final.day,
    population: run.summaries[target - 1]?.rows.all.population ?? 0,
    extinctDay: final.rows.all.population === 0 ? final.day : null,
  }
}

export function trialStatistics(rows, side) {
  if (!rows.length) return null
  const values = rows.map(row => row.results[side].population).sort((a, b) => a - b)
  const survived = values.filter(value => value > 0).length
  return {
    survived,
    percent: Math.round(100 * survived / values.length),
    min: values[0],
    median: (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2,
    max: values.at(-1),
  }
}
