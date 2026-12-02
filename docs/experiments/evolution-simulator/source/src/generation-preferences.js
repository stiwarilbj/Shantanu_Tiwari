import { reactive, readonly } from 'vue'

const storageKey = 'evolution-simulator:generation-preferences'
export const generationLengthRange = { min: 1, max: 60, step: .1 }
const defaultSeconds = 10

function validSeconds(value) {
  return Number.isFinite(value) && value >= generationLengthRange.min && value <= generationLengthRange.max
}

function readPreferences() {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(storageKey)) ?? {}
  } catch {
    return {}
  }
}

const saved = readPreferences()
const preferences = reactive({ seconds: validSeconds(saved.seconds) ? Math.round(saved.seconds * 10) / 10 : defaultSeconds })
export const generationPreferences = readonly(preferences)

export function setGenerationLength(value) {
  const seconds = Number(value)
  if (!validSeconds(seconds)) return
  preferences.seconds = Math.round(seconds * 10) / 10
  try {
    globalThis.localStorage?.setItem(storageKey, JSON.stringify(preferences))
  } catch {
    // The setting still applies for this session if storage is unavailable.
  }
}

export function withDefaultGenerationLength(setup) {
  return { ...setup, endMode: 'timed', duration: Math.round(preferences.seconds * 10) }
}
