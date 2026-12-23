import { CopyIcon, DownloadIcon, EllipsisIcon, ImageDownIcon, Maximize2Icon, Minimize2Icon, RotateCcwIcon, ScanIcon, TriangleAlertIcon, ZoomInIcon, ZoomOutIcon } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { downloadBlob } from '@/lib/download'
import { cn } from '@/lib/utils'
import { useColors } from './colors'
import { savePng, saveSvg } from './export'

/** Where the figure is: a point p of the resting picture is shown at p * s + (x, y). */
export type View = { x: number; y: number; sx: number; sy: number }
export type Size = { w: number; h: number }
export const HOME: View = { x: 0, y: 0, sx: 1, sy: 1 }

type FrameProps = {
  /** "Diagram", "Plot" or "Chart": shown in the bar and used as the file name. */
  name: string
  /** What the figure shows, for screen readers. */
  label: string
  source: string
  error?: string
  /** Height in the page for a given width. */
  height: (width: number) => number
  /** Draws one <svg> that fills `size`. Undefined while there is nothing to show. */
  draw?: (view: View, size: Size) => ReactNode
  /** A view that fills the frame. Without it there is only "reset". */
  fit?: (view: View, size: Size) => View
  zoom: [min: number, max: number]
  /** Keep a part of the picture in the frame. A plot has no end, so it does not need this. */
  bounded?: boolean
  controls?: ReactNode
  /** An image that is saved as it is. */
  file?: { url: string; name: string }
}

/** The scale and place at which a whole picture is in the frame. */
export function restPicture({ w, h }: Size, size: Size, max: number) {
  const scale = Math.min(max, (size.w - 32) / w, (size.h - 32) / h)
  return { scale, x: (size.w - w * scale) / 2, y: (size.h - h * scale) / 2 }
}
/** The view in which it fills the frame, also when it is small. */
export function fitPicture(picture: Size, size: Size): View {
  const home = restPicture(picture, size, 1)
  const all = restPicture(picture, size, 8)
  const s = all.scale / home.scale
  return { sx: s, sy: s, x: all.x - home.x * s, y: all.y - home.y * s }
}

/** The one viewer for diagrams, plots and charts: in the page, and again over the whole window. */
export function FigureFrame(props: FrameProps) {
  const [full, setFull] = useState(false)
  return (
    <>
      <Stage {...props} onToggleFull={() => setFull(true)} />
      {full && <FigureWindow {...props} onClose={() => setFull(false)} />}
    </>
  )
}

export function FigureWindow({ onClose, ...props }: FrameProps & { onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        // No opening effect: scaling a large picture is slow, and it would be drawn twice.
        className="figure-window inset-0 block size-full max-w-none translate-none animate-none! gap-0 rounded-none p-0 ring-0 sm:max-w-none"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          ;(e.currentTarget as HTMLElement).querySelector<HTMLElement>('[data-stage]')?.focus()
        }}
      >
        <DialogTitle className="sr-only">{props.name}, whole window</DialogTitle>
        <Stage {...props} full onToggleFull={onClose} />
      </DialogContent>
    </Dialog>
  )
}

function Stage({ name, label, source, error, height, draw, fit, zoom, bounded, controls, file, full, onToggleFull }: FrameProps & { full?: boolean; onToggleFull: () => void }) {
  const colors = useColors()
  const stage = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<Size>({ w: 0, h: 0 })
  const [view, setView] = useState(HOME)
  const pointers = useRef(new Map<number, { x: number; y: number }>())

  useLayoutEffect(() => {
    const element = stage.current!
    const measure = () => setSize((old) => (old.w === element.clientWidth && old.h === element.clientHeight ? old : { w: element.clientWidth, h: element.clientHeight }))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const move = useCallback(
    (change: (view: View) => View) =>
      setView((old) => {
        const next = change(old)
        if (!bounded) return next
        const keep = (at: number, scale: number, length: number) => Math.min(length * 0.8, Math.max(length * 0.2 - length * scale, at))
        return { ...next, x: keep(next.x, next.sx, size.w), y: keep(next.y, next.sy, size.h) }
      }),
    [bounded, size],
  )
  const zoomAt = useCallback(
    (factor: number, px: number, py: number) =>
      move((v) => {
        const f = Math.min(zoom[1] / v.sx, Math.max(zoom[0] / v.sx, factor))
        return { sx: v.sx * f, sy: v.sy * f, x: px - (px - v.x) * f, y: py - (py - v.y) * f }
      }),
    [move, zoom],
  )
  const zoomBy = (factor: number) => zoomAt(factor, size.w / 2, size.h / 2)

  useEffect(() => {
    const element = stage.current!
    const onWheel = (e: WheelEvent) => {
      // In the page a plain wheel scrolls the note. A pinch on a touchpad arrives as Ctrl + wheel.
      if (!full && !e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const box = element.getBoundingClientRect()
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      zoomAt(Math.exp(-Math.max(-60, Math.min(60, delta)) * 0.008), e.clientX - box.left, e.clientY - box.top)
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [full, zoomAt])

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }
  const onPointerMove = (e: PointerEvent) => {
    const before = pointers.current.get(e.pointerId)
    if (!before) return
    const now = { x: e.clientX, y: e.clientY }
    // Take the pointer only once it moves, so that links inside a diagram still get their click.
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
      if (Math.hypot(now.x - before.x, now.y - before.y) < 3) return
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1]
    pointers.current.set(e.pointerId, now)
    if (!other) return move((v) => ({ ...v, x: v.x + now.x - before.x, y: v.y + now.y - before.y }))
    const box = e.currentTarget.getBoundingClientRect()
    const distance = (p: typeof now) => Math.hypot(p.x - other.x, p.y - other.y) || 1
    zoomAt(distance(now) / distance(before), (now.x + other.x) / 2 - box.left, (now.y + other.y) / 2 - box.top)
    move((v) => ({ ...v, x: v.x + (now.x - before.x) / 2, y: v.y + (now.y - before.y) / 2 }))
  }
  const onPointerEnd = (e: PointerEvent) => pointers.current.delete(e.pointerId)

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target !== e.currentTarget) return
    const step = e.shiftKey ? 160 : 40
    const pan = (x: number, y: number) => () => move((v) => ({ ...v, x: v.x + x, y: v.y + y }))
    const action = {
      '+': () => zoomBy(1.25), '=': () => zoomBy(1.25), '-': () => zoomBy(0.8), '0': () => setView(HOME), f: onToggleFull,
      ArrowLeft: pan(step, 0), ArrowRight: pan(-step, 0), ArrowUp: pan(0, step), ArrowDown: pan(0, -step),
    }[e.key]
    if (!action) return
    e.preventDefault()
    action()
  }

  const save = async (how: () => Promise<void>) => {
    try {
      await how()
    } catch (reason) {
      toast.error('The picture could not be saved.', { description: String(reason) })
    }
  }
  const drawn = (how: typeof saveSvg) => save(() => how(stage.current!.querySelector('svg')!, colors.paper, name.toLowerCase()))
  const saveFile = ({ url, name }: { url: string; name: string }) =>
    save(async () => {
      const response = await fetch(url)
      if (!response.ok) throw new Error(`The server answered ${response.status}.`)
      const blob = await response.blob()
      downloadBlob(blob, `${name}.${blob.type.split('/')[1]?.split(/[+;]/)[0] ?? 'png'}`)
    })
  const copy = () => navigator.clipboard.writeText(source).then(() => toast.success('Source copied'), () => toast.error('The browser did not allow copying.'))

  // Squared paper behind the picture. It moves and grows with it, so a zoom is easy to follow.
  const cell = 20 * view.sx * 2 ** -Math.round(Math.log2(view.sx))
  const percent = Math.round(view.sx * 100)
  return (
    <figure className={cn('figure not-prose', full ? 'flex h-full flex-col' : 'overflow-hidden rounded-lg border')} data-kind={name.toLowerCase()} data-zoom={percent}>
      <div className="figure-bar flex h-9 shrink-0 items-center gap-0.5 border-b bg-background pr-1 pl-3 text-xs text-muted-foreground">
        <span className="mr-auto font-medium">{name}</span>
        {draw && (
          <>
            <Tool label="Zoom out" onClick={() => zoomBy(0.8)}><ZoomOutIcon /></Tool>
            <span className="w-11 text-center tabular-nums" aria-live="polite">{percent < 10000 ? `${percent}%` : `${Math.round(view.sx)}×`}</span>
            <Tool label="Zoom in" onClick={() => zoomBy(1.25)}><ZoomInIcon /></Tool>
            {fit && <Tool label="Fit" onClick={() => setView((v) => fit(v, size))}><ScanIcon /></Tool>}
            <Tool label="Reset" onClick={() => setView(HOME)}><RotateCcwIcon /></Tool>
            <Tool label={full ? 'Back to the note' : 'Fill window'} onClick={onToggleFull}>{full ? <Minimize2Icon /> : <Maximize2Icon />}</Tool>
          </>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`More for this ${name.toLowerCase()}`}><EllipsisIcon /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {file ? <DropdownMenuItem onSelect={() => saveFile(file)}><DownloadIcon /> Download image</DropdownMenuItem> : <DropdownMenuItem onSelect={copy}><CopyIcon /> Copy source</DropdownMenuItem>}
            {draw && !file && <DropdownMenuItem onSelect={() => drawn(saveSvg)}><DownloadIcon /> Download SVG</DropdownMenuItem>}
            {draw && !file && <DropdownMenuItem onSelect={() => drawn(savePng)}><ImageDownIcon /> Download PNG</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {error && (
        <div className="figure-error flex gap-2 border-b px-3 py-2 text-sm" role="note">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div className="min-w-0">
            <p className="font-medium">{draw ? 'This source has a mistake. Below is the last picture that worked.' : `This ${name.toLowerCase()} cannot be drawn yet.`}</p>
            <pre className="mt-1 overflow-x-auto font-mono text-xs whitespace-pre-wrap text-muted-foreground">{error}</pre>
          </div>
        </div>
      )}
      <div
        ref={stage}
        data-stage
        tabIndex={draw ? 0 : -1}
        role="group"
        aria-label={`${label}. Plus and minus zoom, arrow keys move, 0 resets, F fills the window.`}
        className={cn('figure-stage relative w-full cursor-grab overflow-hidden outline-none select-none active:cursor-grabbing', full && 'min-h-0 flex-1', error && draw && 'opacity-50')}
        hidden={!draw && !!error}
        style={{ height: full ? undefined : height(size.w), touchAction: full ? 'none' : 'pan-y', backgroundSize: `${cell}px ${cell}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onPointerLeave={onPointerEnd}
        onKeyDown={onKeyDown}
        onDoubleClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          zoomAt(e.shiftKey ? 0.5 : 2, e.clientX - box.left, e.clientY - box.top)
        }}
      >
        {draw && size.w > 0 && size.h > 0 && draw(view, size)}
      </div>
      {controls && <div className="border-t bg-background px-3 py-2">{controls}</div>}
    </figure>
  )
}

function Tool({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick}>{children}</Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
