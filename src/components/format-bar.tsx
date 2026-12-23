import type { EditorView } from '@codemirror/view'
import { openSearchPanel } from '@codemirror/search'
import { BoldIcon, CodeIcon, HeadingIcon, ImageIcon, ItalicIcon, LinkIcon, ListChecksIcon, ListIcon, ListOrderedIcon, PlusIcon, QuoteIcon, SearchIcon, StrikethroughIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { insertLink, insertTemplate, setPrefix, wrap } from '@/lib/format'
import { TEMPLATES } from '@/lib/templates'

export function FormatBar({ view, onImage }: { view: EditorView | null; onImage: () => void }) {
  const tool = (label: string, icon: ReactNode, run: (view: EditorView) => unknown) => (
    <Tooltip key={label}>
      <TooltipTrigger asChild>
        {/* The mouse must not take the focus, or the selection in the editor is gone. */}
        <Button variant="ghost" size="icon-sm" aria-label={label} disabled={!view} onMouseDown={(e) => e.preventDefault()} onClick={() => view && run(view)}>{icon}</Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
  const later = (run: () => void) => () => setTimeout(run) // after the menu has given the focus back
  return (
    <div role="toolbar" aria-label="Formatting" className="no-scrollbar flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary" size="sm" className="mr-1" disabled={!view}><PlusIcon /> Insert</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-[70dvh] w-72">
          {[...new Set(TEMPLATES.map((t) => t.group))].map((group) => (
            <div key={group} role="group" aria-label={group}>
              <DropdownMenuLabel>{group}</DropdownMenuLabel>
              {TEMPLATES.filter((t) => t.group === group).map((t) => (
                <DropdownMenuItem key={t.name} onSelect={later(() => view && insertTemplate(view, t.text))}>
                  {t.name}<span className="ml-auto truncate pl-3 text-xs text-muted-foreground">{t.hint}</span>
                </DropdownMenuItem>
              ))}
            </div>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="Heading" disabled={!view}><HeadingIcon /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {[1, 2, 3, 4].map((n) => <DropdownMenuItem key={n} onSelect={later(() => view && setPrefix(view, () => `${'#'.repeat(n)} `))}>Heading {n}</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
      {tool('Bold', <BoldIcon />, wrap('**'))}
      {tool('Italic', <ItalicIcon />, wrap('*'))}
      {tool('Strikethrough', <StrikethroughIcon />, wrap('~~'))}
      {tool('Code', <CodeIcon />, wrap('`'))}
      {tool('Link', <LinkIcon />, insertLink)}
      {tool('List', <ListIcon />, (v) => setPrefix(v, () => '- '))}
      {tool('Numbered list', <ListOrderedIcon />, (v) => setPrefix(v, (i) => `${i + 1}. `))}
      {tool('Task list', <ListChecksIcon />, (v) => setPrefix(v, () => '- [ ] '))}
      {tool('Quote', <QuoteIcon />, (v) => setPrefix(v, () => '> '))}
      {tool('Image', <ImageIcon />, onImage)}
      {tool('Find and replace', <SearchIcon />, openSearchPanel)}
    </div>
  )
}
