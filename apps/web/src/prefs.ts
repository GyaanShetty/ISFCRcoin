import { useSyncExternalStore } from 'react'

/** Per-browser preferences: tutorial seen, calmer motion, sounds. */
interface Prefs {
  tutorialDone: boolean
  calm: boolean
  checklistHidden: boolean
}

const KEY = 'isfcr.prefs.v1'
const empty: Prefs = { tutorialDone: false, calm: false, checklistHidden: false }

function load(): Prefs {
  try {
    return { ...empty, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return empty
  }
}

let state = load()
const listeners = new Set<() => void>()
const apply = () => document.documentElement.classList.toggle('calm', state.calm)
if (typeof document !== 'undefined') apply()

export const prefs = {
  set(p: Partial<Prefs>) {
    state = { ...state, ...p }
    try { localStorage.setItem(KEY, JSON.stringify(state)) } catch { /* private mode */ }
    apply()
    listeners.forEach((l) => l())
  },
  get: () => state,
}

export function usePrefs(): Prefs {
  return useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state)
}
