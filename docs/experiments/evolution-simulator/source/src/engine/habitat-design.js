import { clamp, FIELD } from './geometry.js'
import { PLANT_FOOD_TYPES } from './plant-food.js'

export const MAX_FOOD_PATCHES = 8
export const MIN_PATCH_RADIUS = 10
export const MAX_PATCH_RADIUS = 60
export const DEFAULT_PATCH_RADIUS = 30

export const plantMargin = refugeWidth => refugeWidth + 2
export const refugeWidthFor = percent => FIELD * percent / 100

export function patchBounds(margin, radius) {
  return { min: margin + radius, max: FIELD - margin - radius }
}

export function placePatch(patch, margin) {
  const { min, max } = patchBounds(margin, patch.radius)
  return { ...patch, x: clamp(Math.round(patch.x), min, max), y: clamp(Math.round(patch.y), min, max) }
}

export function validHabitatDesign(design, refugePercent) {
  if (!design || typeof design.enabled !== 'boolean' || !Array.isArray(design.patches) ||
      design.patches.length > MAX_FOOD_PATCHES || (design.enabled && !design.patches.length)) return false
  const margin = design.enabled ? plantMargin(refugeWidthFor(refugePercent)) : 0
  const foodIds = PLANT_FOOD_TYPES.map(type => type.id)
  for (const patch of design.patches) {
    if (!patch || !Number.isInteger(patch.radius) || patch.radius < MIN_PATCH_RADIUS || patch.radius > MAX_PATCH_RADIUS) return false
    const { min, max } = patchBounds(margin, patch.radius)
    if (![patch.x, patch.y].every(value => Number.isInteger(value) && value >= min && value <= max)) return false
    if (patch.types !== null && (!Array.isArray(patch.types) || !patch.types.length ||
        new Set(patch.types).size !== patch.types.length || ![...patch.types].every(type => foodIds.includes(type)))) return false
  }
  return true
}
