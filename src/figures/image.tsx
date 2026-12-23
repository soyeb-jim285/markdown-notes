import { FigureWindow, restPicture } from './frame'

export type Picture = { src: string; alt: string; w: number; h: number }

/** An image of a note over the whole window, in the same viewer as the diagrams. */
export default function ImageWindow({ picture, onClose }: { picture: Picture; onClose: () => void }) {
  const { src, alt } = picture
  return (
    <FigureWindow
      onClose={onClose}
      name="Image"
      label={alt ? `Image, ${alt}` : 'Image'}
      source={src}
      file={{ url: src, name: alt || 'image' }}
      height={() => 0}
      zoom={[0.3, 40]}
      bounded
      draw={(view, size) => {
        // As large as the window allows. Small ones stop at 4 times, or an icon would be a blur.
        const home = restPicture(picture, size, 4)
        return (
          <img
            src={src}
            alt={alt}
            draggable={false}
            className="pointer-events-none absolute top-0 left-0 max-w-none origin-top-left"
            style={{ width: picture.w, height: picture.h, transform: `translate(${home.x * view.sx + view.x}px, ${home.y * view.sy + view.y}px) scale(${home.scale * view.sx})` }}
          />
        )
      }}
    />
  )
}
