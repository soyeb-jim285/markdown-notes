import hljs from 'highlight.js/lib/common'

export function highlight(code: string, language: string): string | null {
  // ponytail: very long code stays plain, so that typing next to it stays smooth.
  if (!hljs.getLanguage(language) || code.length > 50_000) return null
  return hljs.highlight(code, { language, ignoreIllegals: true }).value
}
