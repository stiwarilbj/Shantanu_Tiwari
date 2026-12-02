import { reactive, readonly } from 'vue'

const storageKey = 'evolution-simulator:replay-preferences'
export const replayStepRange = { min: .5, max: 100, step: .5 }
const defaultSeconds = 2.5

function normalizeSeconds(value) {
  const seconds = Number(value)
  if (!Number.isFinite(seconds)) return null
  const normalized = Math.round(seconds / replayStepRange.step) * replayStepRange.step
  return normalized >= replayStepRange.min && normalized <= replayStepRange.max ? normalized : null
}

function readPreferences() {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(storageKey)) ?? {}
  } catch {
    return {}
  }
}

const saved = readPreferences()
const preferences = reactive({ seconds: normalizeSeconds(saved.seconds) ?? defaultSeconds })
export const replayPreferences = readonly(preferences)

export function setReplayStep(value) {
  const seconds = normalizeSeconds(value)
  if (seconds == null) return
  preferences.seconds = seconds
  try {
    globalThis.localStorage?.setItem(storageKey, JSON.stringify(preferences))
  } catch {
    // The setting still applies for this session if storage is unavailable.
  }
}
