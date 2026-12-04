import assert from 'node:assert/strict'
import test from 'node:test'
import { PLANT_FOOD_RULE_VERSION, plantsForDay, setupForNewRun, starter, validate, validateRevisions } from '../src/engine/config.js'
import { openingHabitat } from '../src/engine/habitat.js'
import { dawnForRun, founders } from '../src/engine/simulation.js'
import { setupFromLink, setupLink } from '../src/export.js'

function setupWithPatches() {
  const setup = starter()
  setup.seed = 18
  setup.food = 51
  setup.habitatDesigner = { enabled: true, patches: [
    { x: 130, y: 190, radius: 25, types: ['berries', 'mushrooms'] },
    { x: 370, y: 310, radius: 40, types: null },
  ] }
  setup.plantFoods = { enabled: true, weights: [1, 0, 0], diets: { blue: ['seeds'] } }
  return setup
}

test('Habitat Designer uses fixed positions, scheduled totals and per-patch foods at dawn', () => {
  const setup = setupWithPatches()
  assert.deepEqual(validate(setup), {})
  const dayOne = openingHabitat(setup, 1)
  assert.deepEqual(dayOne.patches.map(patch => [patch.count, patch.typeCounts]), [[26, [0, 13, 13]], [25, [25, 0, 0]]])
  assert.deepEqual(dayOne, openingHabitat(setup, 1))
  for (const plant of dayOne.plants) {
    const patch = dayOne.patches[plant.id % 2]
    assert.ok(Math.hypot(plant.x - patch.x, plant.y - patch.y) <= patch.radius)
    assert.equal(plant.type === 'seeds', plant.id % 2 === 1)
  }

  setup.scheduleMode = 'step'
  setup.schedule = [{ day: 3, food: 81 }]
  setup.foodSeasons.enabled = true
  for (const day of [2, 3, 6, 9]) {
    const habitat = openingHabitat(setup, day)
    const supply = plantsForDay(setup, day)
    assert.equal(habitat.plants.length, supply)
    assert.deepEqual(habitat.patches.map(patch => patch.x), [130, 370])
    assert.deepEqual(habitat.patches.map(patch => patch.count), [Math.ceil(supply / 2), Math.floor(supply / 2)])
  }
  setup.plantFoods.enabled = false
  const plain = openingHabitat(setup, 1)
  assert.ok(plain.plants.every(plant => !Object.hasOwn(plant, 'type')))
  assert.deepEqual(setup.habitatDesigner.patches[0].types, ['berries', 'mushrooms'])
})

test('saved habitat rules survive an upgrade and the designed layout starts after the fork', () => {
  for (const foodPlacement of ['scattered', 'patches']) {
    const older = { ...starter(PLANT_FOOD_RULE_VERSION), seed: 18, foodPlacement,
      patchRelocation: 'interval', patchInterval: 2, plantFoods: setupWithPatches().plantFoods }
    const upgraded = setupForNewRun(older)
    assert.equal(upgraded.habitatDesigner.enabled, false)
    for (const day of [1, 3, 6]) assert.deepEqual(openingHabitat(upgraded, day), openingHabitat(older, day))

    const designed = { ...upgraded, habitatDesigner: setupWithPatches().habitatDesigner }
    const revisions = [{ day: 1, setup: older }, { day: 3, setup: designed }]
    assert.ok(validateRevisions(designed, revisions))
    const checkpoint = founders(older)
    assert.deepEqual(dawnForRun(designed, revisions, 2, checkpoint).plants, openingHabitat(older, 2).plants)
    assert.deepEqual(dawnForRun(designed, revisions, 3, checkpoint).plants, openingHabitat(designed, 3).plants)
  }
})

test('setup links and JSON keep active and parked designs and validation protects the growing area', t => {
  Object.defineProperty(globalThis, 'location', {
    value: new URL('https://example.test/experiments/evolution-simulator/'), configurable: true,
  })
  t.after(() => { delete globalThis.location })
  const setup = setupWithPatches()
  for (const enabled of [true, false]) {
    setup.habitatDesigner.enabled = enabled
    const copy = JSON.parse(JSON.stringify(setup))
    const url = new URL(setupLink(copy))
    assert.deepEqual(setupFromLink(url.hash).habitatDesigner, setup.habitatDesigner)
  }
  setup.habitatDesigner.enabled = true
  const [patch] = setup.habitatDesigner.patches
  for (const [key, value] of [['x', 60], ['radius', 61], ['types', []], ['types', ['unknown']], ['types', ['berries', 'berries']]]) {
    const previous = patch[key]
    patch[key] = value
    assert.ok(validate(setup).habitatDesigner)
    patch[key] = previous
  }
  setup.habitatDesigner.patches = []
  assert.ok(validate(setup).habitatDesigner)
})
