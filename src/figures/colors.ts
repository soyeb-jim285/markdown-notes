import { useSyncExternalStore } from 'react'

// Figures use literal colours, not CSS variables, so that a downloaded SVG looks the same everywhere.
// `series` is checked for colour-blind separation and contrast on `paper`, in this order.
const light = {
  paper: '#fcfdfb', ink: '#16231e', muted: '#52635a', line: '#d5dfd4', axis: '#8fa096', node: '#e8f0e6', nodeLine: '#5f7a6c', note: '#fdf3cf', accent: '#2746c4',
  series: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  tints: ['#d6e6fa', '#fde0cf', '#cdf0e6', '#fcebc2', '#fae0ea', '#d0ead3', '#e0d9f9', '#fad7d7'],
}
const dark: typeof light = {
  paper: '#17211d', ink: '#e4ece7', muted: '#a0b1a8', line: '#2c3a34', axis: '#6b7f75', node: '#22332c', nodeLine: '#7d978b', note: '#3a3520', accent: '#9db2ff',
  series: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
  tints: ['#1b3a59', '#54301c', '#12443a', '#4c3a12', '#53263a', '#17431f', '#3a3466', '#552c2d'],
}
export type Colors = typeof light
export const FONT = "'Schibsted Grotesk Variable', 'Schibsted Grotesk', system-ui, sans-serif"

const isDark = () => document.documentElement.classList.contains('dark')
const watch = (listener: () => void) => {
  const observer = new MutationObserver(listener)
  observer.observe(document.documentElement, { attributeFilter: ['class'] })
  return () => observer.disconnect()
}
export const useColors = () => (useSyncExternalStore(watch, isDark) ? dark : light)
