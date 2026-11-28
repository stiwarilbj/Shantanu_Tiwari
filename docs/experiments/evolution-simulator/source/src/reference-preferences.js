import { readonly, ref } from 'vue'

const key = 'evolution.referenceTarget'

function readTarget() {
  try {
    if (localStorage.getItem(key) === 'same') return 'same'
  } catch {}
  return 'new'
}

const target = ref(readTarget())
export const referenceTarget = readonly(target)

export function setReferenceTarget(value) {
  if (value !== 'new' && value !== 'same') return
  target.value = value
  try { localStorage.setItem(key, value) } catch {}
}
