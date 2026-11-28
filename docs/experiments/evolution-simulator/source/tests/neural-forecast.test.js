import assert from 'node:assert/strict'
import test from 'node:test'
import { rulesFor, starter } from '../src/engine/config.js'
import { dawn, founders, step } from '../src/engine/simulation.js'
import { MIN_NEURAL_HISTORY } from '../src/forecast.js'
import { simulateNeuralForecast } from '../src/neural-forecast.js'

function history(count = 18) {
  const rows = []
  let population = 48
  let previousFood = 18
  for (let day = 1; day <= count; day++) {
    const food = 18 + (day * 13) % 80
    const opening = population
    const births = Math.max(0, Math.round(1 + previousFood * 0.075 + population * 0.012))
    const deaths = Math.max(0, Math.round(4 + (90 - previousFood) * 0.035))
    population = Math.max(0, opening + births - deaths)
    const sample = (n, mean) => ({ n, mean, min: mean - 1, p25: mean - 0.4, p75: mean + 0.4, max: mean + 1, sd: 0.8 })
    rows.push({ day, rows: { all: {
      day, opening, population, births, deaths, net: births - deaths, food,
      plantsLeft: Math.round(food * 0.55), plants: Math.round(food * 0.4), hunts: Math.floor(day / 5),
      causes: { Starvation: Math.floor((90 - food) / 35), Predation: 0, 'Energy depletion': deaths },
      age: sample(population, 4 + day * 0.06), deathAge: sample(deaths, 3 + day * 0.03),
      speed: sample(population, 10 + day * 0.015), size: sample(population, 9.5 + day * 0.025),
      sense: sample(population, 20 - day * 0.01),
    } }, preyMeals: { blue: { orange: Math.floor(day / 7) } } })
    previousFood = food
  }
  return rows
}

function assertFiniteTree(value) {
  if (typeof value === 'number') assert.ok(Number.isFinite(value))
  else if (value && typeof value === 'object') Object.values(value).forEach(assertFiniteTree)
}

function foodFindingHistory(foraging) {
  const base = starter()
  const setup = { ...base, seed:118, food:1000, days:10, predation:false,
    endMode:'timed', duration:20, foraging,
    species:base.species.map((species, index) => index === 0 ? { ...species, count:10 } : species) }
  const latest = founders(setup)
  let checkpoint = latest
  const summaries = []
  for (let day = 1; day <= setup.days && checkpoint.roster.length; day++) {
    const rules = rulesFor(setup, [], day)
    const state = dawn(rules, day, checkpoint)
    let result
    do { result = step(state, rules, 1) } while (!result)
    checkpoint = result.checkpoint
    summaries.push(result.summary)
  }
  return { setup, summaries }
}

test('neural predictions need enough consecutive observations and are deterministic', () => {
  const rows = history()
  assert.deepEqual(simulateNeuralForecast({ history: rows.slice(-MIN_NEURAL_HISTORY + 1), end: 18, target: 20 }), {
    summaries: [], through: 18,
  })

  const first = simulateNeuralForecast({ history: rows, end: 18, target: 24 })
  const second = simulateNeuralForecast({ history: rows, end: 18, target: 24 })
  assert.deepEqual(first, second)
  assert.deepEqual(first.summaries.map(row => row.day), [19, 20, 21, 22, 23, 24])
  first.summaries.forEach(assertFiniteTree)
})

test('neural forecasts keep generation counts valid and use food context', () => {
  const rows = history(24)
  const baseline = simulateNeuralForecast({ history: rows, end: 24, target: 25 }).summaries[0]
  const changedFoodContext = structuredClone(rows)
  changedFoodContext.at(-1).rows.all.food = 0
  changedFoodContext.at(-1).rows.all.plantsLeft = 0
  const lowFood = simulateNeuralForecast({ history: changedFoodContext, end: 24, target: 25 }).summaries[0]

  assert.notEqual(lowFood.rows.all.births, baseline.rows.all.births)
  for (const summary of [baseline, lowFood]) {
    const row = summary.rows.all
    assert.equal(row.population, Math.max(0, row.opening + row.net))
    assert.ok(Number.isInteger(row.births) && row.births >= 0)
    assert.ok(Number.isInteger(row.deaths) && row.deaths >= 0)
    assert.ok(row.age.min <= row.age.p25 && row.age.p25 <= row.age.mean && row.age.mean <= row.age.p75 && row.age.p75 <= row.age.max)
    assert.ok(Number.isInteger(summary.preyMeals.blue.orange) && summary.preyMeals.blue.orange >= 0)
  }
})

test('neural forecasts use real food-finding histories from Standard and Video experiment runs', () => {
  const outputs = []
  for (const foraging of [undefined, 'walkthrough']) {
    const { setup, summaries } = foodFindingHistory(foraging)
    assert.equal(summaries.length, setup.days)
    assert.ok(summaries.some(summary => summary.rows.all.plants > 0))

    const result = simulateNeuralForecast({ history:summaries, end:setup.days,
      target:setup.days + 2, setup, revisions:[] })
    assert.deepEqual(result.summaries.map(summary => summary.day), [11, 12])
    const observedFood = summaries.at(-1).rows.all
    const predictedFood = result.summaries[0].rows.all
    assert.ok(['plants', 'plantsLeft', 'causes.Starvation'].some(path => {
      const valueAt = (record, key) => key.split('.').reduce((value, part) => value?.[part], record)
      return valueAt(observedFood, path) !== valueAt(predictedFood, path)
    }), 'the neural model should predict food-finding outcomes rather than copy the last generation')
    outputs.push(result.summaries)
    for (const summary of result.summaries) {
      const field = summary.rows.all
      for (const value of [field.food, field.plantsLeft, field.plants, field.hunts,
        field.causes.Starvation, field.causes['Energy depletion']]) {
        assert.ok(Number.isInteger(value) && value >= 0)
      }
      assert.ok(field.plantsLeft <= field.food)
      for (const name of ['age', 'deathAge', 'speed', 'size', 'sense']) {
        const distribution = field[name]
        if (distribution) {
          for (const bound of ['min', 'p25', 'mean', 'p75', 'max']) {
            if (Number.isFinite(distribution[bound])) assert.ok(distribution[bound] >= 0, `${name}.${bound} must not be negative`)
          }
        }
      }
    }
  }
  assert.notDeepEqual(outputs[0], outputs[1], 'the mode supplied to the neural model should affect its food-finding forecast')
})
