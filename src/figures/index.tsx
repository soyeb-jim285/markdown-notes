import { Component, lazy, Suspense, type ReactNode } from 'react'
import type { FigureKind } from '@/lib/markdown'

// Each kind is its own chunk and loads with the first figure that needs it.
const KINDS = { mermaid: lazy(() => import('./mermaid')), plot: lazy(() => import('./plot')), chart: lazy(() => import('./chart')) }

/** A bug or a failed download in one figure must not take the rest of the note with it. */
class Boundary extends Component<{ source: string; children: ReactNode }, { failed?: string; source: string }> {
  state: { failed?: string; source: string } = { source: this.props.source }
  static getDerivedStateFromError = (error: unknown) => ({ failed: String(error) })
  static getDerivedStateFromProps = (props: { source: string }, state: { source: string }) => (props.source === state.source ? null : { source: props.source, failed: undefined })
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="figure not-prose rounded-lg border p-3 text-sm" role="note">
        <p className="font-medium">This figure could not be shown.</p>
        <p className="text-muted-foreground">{this.state.failed}</p>
        <pre className="mt-2 overflow-x-auto font-mono text-xs">{this.props.source}</pre>
      </div>
    )
  }
}

export function Figure({ kind, source }: { kind: FigureKind; source: string }) {
  const Kind = KINDS[kind]
  return (
    <Boundary source={source}>
      <Suspense fallback={<div className="figure h-60 animate-pulse rounded-lg border bg-muted motion-reduce:animate-none" />}>
        <Kind source={source} />
      </Suspense>
    </Boundary>
  )
}
