import { plantsForDay, usesHabitatDesign, usesHabitatRules, usesPlantFoods, usesRefugeBorder, usesWalkthroughForaging } from './config.js'
import { FIELD, REFUGE_WIDTH } from './geometry.js'
import { random } from './random.js'
import { assignPlantFoods, countPlantTypes, PLANT_FOOD_TYPES } from './plant-food.js'
import { plantMargin, refugeWidthFor } from './habitat-design.js'

export function habitatPreviewIssue(config, errors) {
  const keys = ['food', 'seed', 'foodPlacement', 'patchCount', 'patchRadius',
    'patchRelocation', 'patchInterval', 'refugePercent', 'plantFoods', 'habitatDesigner']
  if (config.scheduleMode !== 'constant') keys.push('schedule')
  return errors[keys.find(key => errors[key])] ??
    Object.entries(errors).find(([key]) => key.startsWith('foodSeasons.'))?.[1]
}

export function automaticPatches(config, day, margin) {
  const radius = config.patchRadius
  const epoch = config.patchRelocation === 'interval' ? Math.floor((day - 1) / config.patchInterval) : 0
  const span = FIELD - 2 * margin - 2 * radius
  return Array.from({ length: config.patchCount }, (_, index) => ({
    x: margin + radius + span * random(config.seed, 42, epoch, index, 0),
    y: margin + radius + span * random(config.seed, 42, epoch, index, 1),
    radius,
  }))
}

function plantInPatch({ x, y, radius }, seed, day, id) {
  // The square root spreads the plants evenly over the area of each circle.
  const distance = radius * Math.sqrt(random(seed, 43, day, id, 0))
  const angle = 2 * Math.PI * random(seed, 43, day, id, 1)
  return { id, x: x + distance * Math.cos(angle), y: y + distance * Math.sin(angle), eaten: false }
}

function designedField(config, day, count, refugeWidth) {
  const layout = config.habitatDesigner.patches
  const groups = layout.map(() => [])
  const plants = Array.from({ length: count }, (_, id) => {
    const index = id % layout.length
    const plant = plantInPatch(layout[index], config.seed, day, id)
    groups[index].push(plant)
    return plant
  })
  const typed = usesPlantFoods(config)
  if (typed) {
    // Pool the patches using the overall mix so rounding is applied once.
    const overall = plants.filter(plant => layout[plant.id % layout.length].types === null)
    assignPlantFoods(overall, config.plantFoods.weights, config.seed, day)
    for (const [index, patch] of layout.entries()) {
      if (patch.types === null) continue
      const weights = PLANT_FOOD_TYPES.map(type => Number(patch.types.includes(type.id)))
      assignPlantFoods(groups[index], weights, config.seed, day)
    }
  }
  const patches = layout.map(({ x, y, radius }, index) => ({
    x, y, radius, count: groups[index].length,
    ...(typed && { typeCounts: countPlantTypes(groups[index]) }),
  }))
  return { refugeWidth, plants, patches }
}

export function openingHabitat(config, day) {
  const custom = usesHabitatRules(config)
  const refugeWidth = custom ? refugeWidthFor(config.refugePercent) : usesRefugeBorder(config) ? REFUGE_WIDTH : 0
  const margin = refugeWidth ? plantMargin(refugeWidth) : usesWalkthroughForaging(config) ? 0 : 12
  const width = FIELD - 2 * margin
  const count = plantsForDay(config, day)
  if (usesHabitatDesign(config)) return designedField(config, day, count, refugeWidth)
  function field(plants, patches) {
    if (usesPlantFoods(config)) assignPlantFoods(plants, config.plantFoods.weights, config.seed, day)
    return { refugeWidth, plants, patches }
  }
  if (!custom || config.foodPlacement === 'scattered') {
    const plants = Array.from({ length: count }, (_, id) => ({
      id, x: margin + width * random(config.seed, 5, day, id, 0),
      y: margin + width * random(config.seed, 5, day, id, 1), eaten: false,
    }))
    return field(plants, [])
  }

  const patches = automaticPatches(config, day, margin)
  const plants = Array.from({ length: count }, (_, id) => plantInPatch(patches[id % patches.length], config.seed, day, id))
  return field(plants, patches)
}
