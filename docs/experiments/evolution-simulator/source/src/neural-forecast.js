import { MIN_NEURAL_HISTORY } from './forecast.js'
import { rulesFor, usesWalkthroughForaging } from './engine/config.js'

const hiddenCount = 6
const inputCount = 20
const trainingWindow = 42
const countFields = new Set([
  'opening', 'population', 'births', 'deaths', 'introduced', 'transferredIn', 'transferredOut',
  'plants', 'plantsLeft', 'hunts', 'n', 'Starvation', 'Missed home', 'Predation',
  'Energy depletion', 'Old age',
])

function lastConsecutiveRows(rows, end) {
  const eligible = rows.filter(row => row?.day <= end).slice(-trainingWindow)
  let start = eligible.length - 1
  while (start > 0 && eligible[start - 1].day === eligible[start].day - 1) start--
  return eligible.slice(start)
}

function numericLeaves(value, path = [], output = []) {
  if (Number.isFinite(value)) {
    output.push(path)
  } else if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) numericLeaves(child, [...path, key], output)
  }
  return output
}

function readPath(value, path) {
  return path.reduce((current, key) => current?.[key], value)
}

function writePath(value, path, next) {
  let parent = value
  for (const key of path.slice(0, -1)) parent = parent[key]
  parent[path.at(-1)] = next
}

function setDay(value, day) {
  if (!value || typeof value !== 'object') return
  for (const [key, child] of Object.entries(value)) {
    if (key === 'day' && Number.isFinite(child)) value[key] = day
    else setDay(child, day)
  }
}

function context(record, path) {
  const scope = path[0] === 'rows' ? path[1] : 'all'
  const all = record.rows?.all ?? {}
  const row = record.rows?.[scope] ?? all
  const safeLog = value => Math.log1p(Number.isFinite(value) ? Math.max(0, value) : 0)
  return [
    safeLog(all.population),
    safeLog(row.population),
    safeLog(Math.max(0, (all.population ?? 0) - (row.population ?? 0))),
    safeLog(all.food),
    safeLog(all.plantsLeft),
    safeLog(all.hunts),
    safeLog(row.hunts),
    safeLog(all.plants),
    safeLog(row.plants),
    safeLog(all.causes?.Starvation),
    safeLog(row.causes?.Starvation),
    safeLog(all.causes?.['Energy depletion']),
    safeLog(row.causes?.['Energy depletion']),
  ]
}

function foragingMode(day, setup, revisions) {
  if (!setup) return 0
  return usesWalkthroughForaging(rulesFor(setup, revisions ?? [], day)) ? 1 : 0
}

function meanAndScale(values) {
  const mean = values.reduce((sum, value) => sum + value / values.length, 0)
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length
  return { mean, scale: Math.max(Math.sqrt(variance), Math.abs(mean) * 0.025, 0.001) }
}

function seedFor(path) {
  let seed = 2166136261
  for (const character of path.join('/')) seed = Math.imul(seed ^ character.charCodeAt(0), 16777619)
  return seed >>> 0 || 1
}

function randomFor(seed) {
  let value = seed
  return () => {
    value ^= value << 13
    value ^= value >>> 17
    value ^= value << 5
    return (value >>> 0) / 0x100000000
  }
}

function featureVector(series, contextValues, index, previousMode = 0, targetMode = 0) {
  const before = series[index - 3]
  const middle = series[index - 2]
  const recent = series[index - 1]
  return [before, middle, recent, middle - before, recent - middle, ...contextValues, previousMode, targetMode]
}

function trainNetwork(path, history, modes) {
  const series = history.map(record => readPath(record, path))
  const contexts = history.map(record => context(record, path))
  const samples = []
  for (let index = 3; index < series.length; index++) {
    if (series.slice(index - 3, index + 1).every(Number.isFinite)) {
      samples.push({ input: featureVector(series, contexts[index - 1], index, modes[index - 1], modes[index]), target: series[index] })
    }
  }
  if (samples.length < 4 || samples.some(sample => sample.input.length !== inputCount ||
      !sample.input.every(Number.isFinite) || !Number.isFinite(sample.target))) return null

  const targetStats = meanAndScale(samples.map(sample => sample.target))
  const normalizedTargets = samples.map(sample => Math.max(-3, Math.min(3,
    (sample.target - targetStats.mean) / targetStats.scale)))
  const inputMeans = Array.from({ length: inputCount }, (_, index) =>
    samples.reduce((sum, sample) => sum + sample.input[index] / samples.length, 0))
  const inputScales = Array.from({ length: inputCount }, (_, index) => {
    const variance = samples.reduce((sum, sample) => sum + (sample.input[index] - inputMeans[index]) ** 2, 0) / samples.length
    return Math.max(Math.sqrt(variance), 0.05)
  })
  const inputs = samples.map(sample => sample.input.map((value, index) =>
    Math.max(-3, Math.min(3, (value - inputMeans[index]) / inputScales[index]))))

  const random = randomFor(seedFor(path))
  const weightsIn = Array.from({ length: hiddenCount }, () =>
    Array.from({ length: inputCount }, () => (random() * 2 - 1) * 0.16))
  const biasIn = Array(hiddenCount).fill(0)
  const weightsOut = Array.from({ length: hiddenCount }, () => (random() * 2 - 1) * 0.04)
  const weightsSkip = Array(inputCount).fill(0)
  let biasOut = normalizedTargets.reduce((sum, value) => sum + value / samples.length, 0)

  for (let epoch = 0; epoch < 110; epoch++) {
    const gradientIn = Array.from({ length: hiddenCount }, () => Array(inputCount).fill(0))
    const gradientBiasIn = Array(hiddenCount).fill(0)
    const gradientOut = Array(hiddenCount).fill(0)
    const gradientSkip = Array(inputCount).fill(0)
    let gradientBiasOut = 0
    for (let sampleIndex = 0; sampleIndex < inputs.length; sampleIndex++) {
      const input = inputs[sampleIndex]
      const hidden = weightsIn.map((weights, unit) => Math.tanh(
        weights.reduce((sum, weight, index) => sum + weight * input[index], biasIn[unit])))
      const error = hidden.reduce((sum, value, index) => sum + value * weightsOut[index], biasOut) +
        input.reduce((sum, value, index) => sum + value * weightsSkip[index], 0) - normalizedTargets[sampleIndex]
      gradientBiasOut += error
      for (let index = 0; index < inputCount; index++) gradientSkip[index] += error * input[index]
      for (let unit = 0; unit < hiddenCount; unit++) {
        gradientOut[unit] += error * hidden[unit]
        const gradient = error * weightsOut[unit] * (1 - hidden[unit] ** 2)
        gradientBiasIn[unit] += gradient
        for (let inputIndex = 0; inputIndex < inputCount; inputIndex++) {
          gradientIn[unit][inputIndex] += gradient * input[inputIndex]
        }
      }
    }
    const rate = 0.018 / samples.length
    biasOut -= rate * gradientBiasOut
    for (let index = 0; index < inputCount; index++) {
      weightsSkip[index] -= rate * (gradientSkip[index] + 0.0005 * weightsSkip[index])
    }
    for (let unit = 0; unit < hiddenCount; unit++) {
      weightsOut[unit] -= rate * (gradientOut[unit] + 0.0005 * weightsOut[unit])
      biasIn[unit] -= rate * gradientBiasIn[unit]
      for (let inputIndex = 0; inputIndex < inputCount; inputIndex++) {
        weightsIn[unit][inputIndex] -= rate * (gradientIn[unit][inputIndex] + 0.0005 * weightsIn[unit][inputIndex])
      }
    }
  }

  return {
    path, series, contexts, targetStats, inputMeans, inputScales, weightsIn, biasIn, weightsOut, weightsSkip, biasOut,
    minimum: Math.min(...samples.map(sample => sample.target)),
    maximum: Math.max(...samples.map(sample => sample.target)),
  }
}

function predict(model, history, previousMode, targetMode) {
  const series = history.map(record => readPath(record, model.path))
  const previous = series.at(-1)
  const before = series.at(-2)
  if (!Number.isFinite(previous)) return null

  let value
  if (Number.isFinite(before)) {
    const vector = featureVector(series, context(history.at(-1), model.path), series.length, previousMode, targetMode)
    const input = vector.map((item, index) => Math.max(-3, Math.min(3,
      (item - model.inputMeans[index]) / model.inputScales[index])))
    const hidden = model.weightsIn.map((weights, unit) => Math.tanh(
      weights.reduce((sum, weight, index) => sum + weight * input[index], model.biasIn[unit])))
    const normalized = hidden.reduce((sum, item, index) => sum + item * model.weightsOut[index], model.biasOut) +
      input.reduce((sum, item, index) => sum + item * model.weightsSkip[index], 0)
    const learned = model.targetStats.mean + Math.max(-3, Math.min(3, normalized)) * model.targetStats.scale
    const smoothContinuation = previous + Math.max(-model.targetStats.scale, Math.min(model.targetStats.scale, previous - before)) * 0.5
    value = learned * 0.8 + smoothContinuation * 0.2
  } else {
    value = previous
  }

  const allowance = model.targetStats.scale * 0.5
  return Math.max(model.minimum - allowance, Math.min(model.maximum + allowance, value))
}

function isCount(path) {
  return countFields.has(path.at(-1)) || path.includes('preyMeals')
}

function reconcile(summary) {
  for (const row of Object.values(summary.rows ?? {})) {
    for (const key of ['opening', 'births', 'deaths', 'introduced', 'transferredIn', 'transferredOut']) {
      if (Number.isFinite(row[key])) row[key] = Math.max(0, Math.round(row[key]))
    }
    if (Number.isFinite(row.opening) && Number.isFinite(row.births) && Number.isFinite(row.deaths)) {
      row.net = row.births - row.deaths + (row.introduced ?? 0) + (row.transferredIn ?? 0) - (row.transferredOut ?? 0)
      row.population = Math.max(0, row.opening + row.net)
    }
    for (const field of ['food', 'plantsLeft', 'plants', 'hunts']) {
      if (Number.isFinite(row[field])) row[field] = Math.max(0, Math.round(row[field]))
    }
    if (Number.isFinite(row.food) && Number.isFinite(row.plantsLeft)) row.plantsLeft = Math.min(row.food, row.plantsLeft)
    for (const [cause, count] of Object.entries(row.causes ?? {})) {
      if (Number.isFinite(count)) row.causes[cause] = Math.max(0, Math.round(count))
    }
    for (const key of ['age', 'deathAge', 'speed', 'size', 'sense']) {
      const distribution = row[key]
      if (!distribution) continue
      distribution.n = key === 'deathAge' ? row.deaths ?? distribution.n : row.population ?? distribution.n
      const values = ['min', 'p25', 'mean', 'p75', 'max']
        .map(name => distribution[name]).filter(Number.isFinite).map(value => Math.max(0, value)).sort((a, b) => a - b)
      if (values.length === 5) ['min', 'p25', 'mean', 'p75', 'max'].forEach((name, index) => { distribution[name] = values[index] })
      if (Number.isFinite(distribution.sd)) distribution.sd = Math.max(0, distribution.sd)
      if (distribution.n === 0) {
        for (const name of ['min', 'p25', 'mean', 'p75', 'max', 'sd']) distribution[name] = null
      }
    }
  }
}

export function simulateNeuralForecast({ history, end, target, setup, revisions = [] }) {
  const observed = lastConsecutiveRows(history, end)
  if (observed.length < MIN_NEURAL_HISTORY || observed.at(-1)?.day !== end) {
    return { summaries: [], through: end }
  }

  const modes = observed.map(record => foragingMode(record.day, setup, revisions))
  const paths = numericLeaves(observed.at(-1)).filter(path => path.at(-1) !== 'day')
  const models = paths.map(path => trainNetwork(path, observed, modes)).filter(Boolean)
  const summaries = []
  let sequence = [...observed]
  for (let day = end + 1; day <= target; day++) {
    const summary = structuredClone(sequence.at(-1))
    for (const model of models) {
      const value = predict(model, sequence, foragingMode(day - 1, setup, revisions), foragingMode(day, setup, revisions))
      if (Number.isFinite(value)) writePath(summary, model.path, isCount(model.path) ? Math.max(0, Math.round(value)) : value)
    }
    setDay(summary, day)
    reconcile(summary)
    summaries.push(summary)
    sequence.push(summary)
  }
  for (const summary of summaries) {
    for (const targets of Object.values(summary.preyMeals ?? {})) {
      for (const [target, count] of Object.entries(targets)) {
        if (Number.isFinite(count)) targets[target] = Math.max(0, Math.round(count))
      }
    }
  }
  return { summaries, through: summaries.at(-1)?.day ?? end }
}
