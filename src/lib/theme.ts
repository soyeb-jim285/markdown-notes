import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark' | 'system'
const system = matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()
const current = () => (localStorage.getItem('theme') as Theme | null) ?? 'system'

// public/theme.js does the same once before the first paint.
function apply() {
  const theme = current()
  document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && system.matches))
  listeners.forEach((l) => l())
}
system.addEventListener('change', apply)
addEventListener('storage', (e) => e.key === 'theme' && apply())

export function setTheme(theme: Theme) {
  localStorage.setItem('theme', theme)
  apply()
}
export function useTheme() {
  const theme = useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), current)
  return { theme }
}
