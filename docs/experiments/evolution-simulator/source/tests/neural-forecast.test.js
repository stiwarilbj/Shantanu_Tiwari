import assert from 'node:assert/strict'
import test from 'node:test'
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
