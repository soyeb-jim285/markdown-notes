import { memo, useRef, type MouseEvent } from 'react'
import { toast } from 'sonner'
import { Figure } from '@/figures'
import type { Backlinks } from '@/lib/api'
import { matchKeys, type Block } from '@/lib/markdown'
import { HtmlBlock } from './html-block'

type Props = {
  blocks: Block[]
  backlinks: Backlinks['backlinks']
  onOpen: (id: string, heading?: string) => void
  onNewNote: (title: string) => void
  onTask: (line: number) => boolean
  onHeading: (slug: string) => void
}

export const Preview = memo(function Preview({ blocks, backlinks, onOpen, onNewNote, onTask, onHeading }: Props) {
  const article = useRef<HTMLElement>(null)
  const last = useRef<{ key: number; block: Block }[]>([])
  const source = useRef<Block[]>(null)
  if (source.current !== blocks) {
    last.current = matchKeys(last.current, blocks)
    source.current = blocks
  }

  const onClick = (e: MouseEvent) => {
    const target = e.target as HTMLElement
    const copy = target.closest<HTMLElement>('[data-copy]')
    if (copy) {
      const text = copy.parentElement?.querySelector('pre')?.textContent ?? ''
      navigator.clipboard.writeText(text).then(() => toast.success('Code copied'), () => toast.error('The browser did not allow copying.'))
      return
    }
    if (target instanceof HTMLInputElement && target.dataset.task !== undefined) {
      const start = Number(target.closest<HTMLElement>('[data-line]')?.dataset.line)
      // The box shows the source, so it only changes when the source does.
      if (!onTask(start + Number(target.dataset.task))) e.preventDefault()
      return
    }
    const link = target.closest('a')
    if (!link || e.ctrlKey || e.metaKey || e.shiftKey) return
    const href = link.getAttribute('href') ?? ''
    if (link.dataset.newNote !== undefined) {
      e.preventDefault()
      onNewNote(link.dataset.newNote)
    } else if (href.startsWith('#')) {
      e.preventDefault()
      const name = decodeURIComponent(href.slice(1))
      const footnote = article.current?.querySelector(`[id="${CSS.escape(name)}"]`)
      if (footnote) footnote.scrollIntoView({ block: 'center' })
      else onHeading(name)
    } else {
      const note = href.match(/^\/n\/([\w-]+)(?:#(.*))?$/)
      if (!note) return
      e.preventDefault()
      onOpen(note[1], note[2] && decodeURIComponent(note[2]))
    }
  }

  return (
    <>
      <article ref={article} className="prose" onClick={onClick} aria-label="Preview">
        {last.current.map(({ key, block }) => (
          <div key={key} className="block-line" data-line={block.line}>
            {block.kind === 'html' ? <HtmlBlock html={block.html} /> : <Figure kind={block.kind} source={block.source} />}
          </div>
        ))}
      </article>
      {backlinks.length > 0 && (
        <section className="backlinks" aria-label="Backlinks">
          <h2>Linked from</h2>
          <ul>
            {backlinks.map((b) => (
              <li key={b.id}>
                <button type="button" onClick={() => onOpen(b.id)}>
                  <strong>{b.title || 'Untitled'}</strong>
                  <span>{b.context}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
})
