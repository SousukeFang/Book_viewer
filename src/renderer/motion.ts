import type { Page } from './model'
import { node } from './ui'

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const turnEase = 'cubic-bezier(.23,.68,.25,1)'
type Point = { x: number; y: number }

export async function play(
  element: HTMLElement, keyframes: Keyframe[], timing: KeyframeAnimationOptions, signal: AbortSignal,
) {
  if (signal.aborted) return
  const animation = element.animate(keyframes, timing)
  const cancel = () => animation.cancel()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    await animation.finished.catch(() => {})
  } finally {
    signal.removeEventListener('abort', cancel)
    animation.cancel()
  }
}

function intersect(
  points: Point[], value: (point: Point) => number, bound: number, keepAbove: boolean,
): Point[] {
  const clipped: Point[] = []
  const inside = (distance: number) => keepAbove ? distance >= bound : distance <= bound
  for (let index = 0; index < points.length; index++) {
    const point = points[index]
    const next = points[(index + 1) % points.length]
    const a = value(point)
    const b = value(next)
    if (inside(a)) clipped.push(point)
    if (inside(a) !== inside(b)) {
      const ratio = (bound - a) / (b - a)
      clipped.push({ x: point.x + (next.x - point.x) * ratio, y: point.y + (next.y - point.y) * ratio })
    }
  }
  return clipped
}

type Artwork = {
  face?: HTMLElement
  back?: HTMLElement
  rasters?: [HTMLCanvasElement, HTMLCanvasElement]
  release(): void
}

function pageTexture(source: HTMLCanvasElement) {
  const texture = document.createElement('canvas')
  const density = Math.min(1, 1600 / Math.max(source.width, source.height))
  texture.width = Math.max(1, Math.round(source.width * density))
  texture.height = Math.max(1, Math.round(source.height * density))
  const context = texture.getContext('2d')!
  if (document.documentElement.dataset.theme === 'dark') context.filter = 'invert(.88) hue-rotate(180deg)'
  context.drawImage(source, 0, 0, texture.width, texture.height)
  return texture
}

export function prepareCurl(front: Page, rear: Page): Artwork {
  if (front.canvas && rear.canvas) {
    const rasters: [HTMLCanvasElement, HTMLCanvasElement] = [pageTexture(front.canvas), pageTexture(rear.canvas)]
    return { rasters, release: () => rasters.forEach(raster => { raster.width = 0 }) }
  }
  return { face: front.content, back: rear.content, release: () => {} }
}

function curlCanvas(wrap: HTMLElement, host: DOMRect, page: DOMRect) {
  const canvas = node('canvas', 'curl-canvas')
  const margin = 36
  const x = page.left - host.left + margin
  const y = page.top - host.top + margin
  const width = host.width + margin * 2
  const height = host.height + margin * 2
  const density = Math.min(devicePixelRatio, 1.4, Math.sqrt(2_750_000 / (width * height)))
  canvas.width = Math.ceil(width * density)
  canvas.height = Math.ceil(height * density)
  Object.assign(canvas.style, { left: `-${x}px`, top: `-${y}px`, width: `${width}px`, height: `${height}px` })
  const context = canvas.getContext('2d')
  if (!context) return undefined
  wrap.append(canvas)
  return { canvas, x, y, density, context }
}

type CurlParameters = {
  rect: DOMRect
  hostRect: DOMRect
  direction: -1 | 1
  single: boolean
  artwork: Artwork
  signal: AbortSignal
}

export async function curlPage(host: HTMLElement, parameters: CurlParameters) {
  const { rect, hostRect, direction, single, artwork, signal } = parameters
  const width = rect.width
  const height = rect.height
  const spine = direction > 0 ? 0 : width
  const layers = 15
  const wrap = node('div', 'page-curl')
  wrap.setAttribute('aria-hidden', 'true')
  Object.assign(wrap.style, {
    left: `${rect.left - hostRect.left}px`, top: `${rect.top - hostRect.top}px`,
    width: `${width}px`, height: `${height}px`,
  })
  const shadow = node('div', 'curl-shadow')
  wrap.append(shadow)
  const bitmap = artwork.rasters && curlCanvas(wrap, hostRect, rect)
  const bands = Array.from({ length: layers + 2 }, (_, index) => {
    if (bitmap) return undefined
    const strip = node('div', 'curl-strip')
    const backside = index > layers / 2
    const art = backside ? artwork.back : artwork.face
    const content = art ? art.cloneNode(true) as HTMLElement : node('div', 'paper-fill')
    if (backside) content.classList.add('reverse-paper')
    const light = node('div', 'curl-light')
    strip.append(content, light)
    wrap.append(strip)
    return { strip, light }
  })
  const corners = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }]
  const draw = (time: number) => {
    // Unroll a diagonal cylinder. Its axis straightens as the sheet reaches the spine.
    const progress = time * time * (3 - 2 * time)
    const angle = .82 * (1 - progress) ** 1.18
    const nx = direction * Math.cos(angle)
    const ny = Math.sin(angle)
    const radius = Math.max(.06, Math.min(width, height) * .085 * Math.sin(Math.PI * progress) ** .63)
    const circumference = Math.PI * radius
    const projection = (point: Point) => nx * (point.x - spine) + ny * point.y
    const extent = Math.abs(nx) * width + ny * height
    const fold = extent * (1 - progress) - circumference * progress / 2
    shadow.style.opacity = String(.32 * Math.sin(Math.PI * progress))
    const cssAngle = Math.atan2(nx, -ny) * 180 / Math.PI
    shadow.style.backgroundImage = `linear-gradient(${cssAngle}deg, transparent calc(${fold}px - 10px), var(--fold-shadow) calc(${fold}px + 4px), transparent ${fold + radius * 2.35 + 8}px)`
    if (single) wrap.style.opacity = String(1 - Math.max(0, (time - .88) / .12))

    if (bitmap) {
      bitmap.context.resetTransform()
      bitmap.context.clearRect(0, 0, bitmap.canvas.width, bitmap.canvas.height)
    }
    for (let index = 0; index < bands.length; index++) {
      const band = bands[index]
      const first = index === 0
      const last = index === layers + 1
      const low = fold + (index - 1) * circumference / layers
      const high = fold + index * circumference / layers
      let shape = first ? corners : intersect(corners, projection, low - .2, true)
      if (!last) shape = intersect(shape, projection, high + .2, false)
      if (shape.length < 3) {
        if (band) band.strip.hidden = true
        continue
      }
      const theta = (index - .5) * Math.PI / layers
      const at = fold + radius * theta
      const slope = first ? 1 : last ? -1 : Math.cos(theta)
      const rise = first || last ? 0 : Math.sin(theta)
      const offset = first ? 0 : last ? fold * 2 + circumference : fold + radius * Math.sin(theta) - slope * at
      const elevation = first ? 0 : last ? radius * 2 : radius * (1 - Math.cos(theta)) - rise * at
      const stretch = slope - 1
      const xx = 1 + stretch * nx * nx
      const xy = stretch * nx * ny
      const yy = 1 + stretch * ny * ny
      const zx = rise * nx
      const zy = rise * ny
      const dx = nx * offset + spine * (1 - xx)
      const dy = ny * offset - spine * xy
      const dz = elevation - spine * zx
      const shade = first ? 0 : last ? .055 * Math.sin(Math.PI * progress) : .23 * Math.sin(theta) ** 1.2
      if (bitmap && artwork.rasters) {
        const { context, density, x, y } = bitmap
        // Project the lifted sheet slightly upwards. Only the paper strips are painted.
        context.setTransform(
          (xx + .035 * direction * zx) * density, (xy - .24 * zx) * density,
          (xy + .035 * direction * zy) * density, (yy - .24 * zy) * density,
          (x + dx + .035 * direction * dz) * density, (y + dy - .24 * dz) * density,
        )
        context.save()
        context.beginPath()
        context.moveTo(shape[0].x, shape[0].y)
        for (const point of shape.slice(1)) context.lineTo(point.x, point.y)
        context.closePath()
        context.clip()
        const backside = index > layers / 2
        if (backside) context.transform(-1, 0, 0, 1, width, 0)
        context.drawImage(artwork.rasters[backside ? 1 : 0], 0, 0, width, height)
        if (shade > 0) {
          context.fillStyle = `rgba(40,51,72,${shade})`
          context.fillRect(0, 0, width, height)
        }
        context.restore()
      } else if (band) {
        const { strip, light } = band
        strip.hidden = false
        strip.style.clipPath = `polygon(${shape.map(point => `${point.x.toFixed(2)}px ${point.y.toFixed(2)}px`).join(',')})`
        const matrix = [xx, xy, zx, 0, xy, yy, zy, 0, 0, 0, 1, 0, dx, dy, dz, 1]
        strip.style.transform = `matrix3d(${matrix.map(value => value.toFixed(5)).join(',')})`
        light.style.opacity = String(shade)
      }
    }
  }
  draw(0)
  host.append(wrap)
  try {
    await new Promise<void>(resolve => {
      let frame = 0
      let start: number | undefined
      const finish = () => {
        cancelAnimationFrame(frame)
        signal.removeEventListener('abort', finish)
        resolve()
      }
      const tick = (now: number) => {
        start ??= now
        const elapsed = Math.min(1, (now - start) / 570)
        draw(elapsed)
        if (elapsed < 1) frame = requestAnimationFrame(tick)
        else finish()
      }
      if (signal.aborted) finish()
      else {
        signal.addEventListener('abort', finish, { once: true })
        frame = requestAnimationFrame(tick)
      }
    })
  } finally {
    wrap.remove()
  }
}

export async function animateBook(source: HTMLElement, destination: DOMRect, reader: HTMLElement, close: boolean) {
  if (reducedMotion.matches) return
  const origin = source.getBoundingClientRect()
  if (!origin.width || !origin.height || !destination.width || !destination.height) return
  const curtain = node('div', 'book-transition')
  curtain.setAttribute('aria-hidden', 'true')
  const backdrop = node('div', 'book-transition-backdrop')
  backdrop.setAttribute('aria-hidden', 'true')
  const book = node('div', 'book-transition-volume')
  Object.assign(book.style, {
    left: `${destination.left}px`, top: `${destination.top}px`,
    width: `${destination.width}px`, height: `${destination.height}px`,
  })
  const leaf = node('div', 'book-transition-leaf')
  const front = source.cloneNode(true) as HTMLElement
  front.classList.add('book-transition-cover')
  const inside = node('div', 'book-transition-inside')
  leaf.append(front, inside)
  book.append(leaf)
  curtain.append(book)
  document.body.append(backdrop, curtain)
  const previousVisibility = source.style.visibility
  source.style.visibility = 'hidden'
  const small = `translate(${origin.left - destination.left}px, ${origin.top - destination.top}px) scale(${origin.width / destination.width}, ${origin.height / destination.height})`
  const signal = new AbortController().signal
  const duration = close ? 390 : 510
  const orient = (open: Keyframe[]) => close
    ? open.slice().reverse().map(frame => ({ ...frame, offset: frame.offset == null ? undefined : 1 - frame.offset }))
    : open
  const options = { duration, fill: 'both' as const, easing: turnEase }
  try {
    await Promise.all([
      play(book, orient([{ transform: small }, { transform: 'translate(0,0) scale(1)' }]), options, signal),
      play(leaf, orient([
        { transform: 'rotateY(0deg)', offset: 0 },
        { transform: 'rotateY(-7deg)', offset: .22 },
        { transform: 'rotateY(-151deg)', offset: .78 },
        { transform: 'rotateY(-179deg)', offset: 1 },
      ]), options, signal),
      play(inside, orient([
        { opacity: 1, offset: 0 }, { opacity: 1, offset: .74 }, { opacity: 0, offset: 1 },
      ]), options, signal),
      play(backdrop, orient([
        { opacity: 0, offset: 0 }, { opacity: 1, offset: .32 }, { opacity: 1, offset: 1 },
      ]), options, signal),
      play(reader, orient([{ opacity: 0, offset: 0 }, { opacity: 0, offset: .32 }, { opacity: 1, offset: .76 }]), options, signal),
    ])
  } finally {
    source.style.visibility = previousVisibility
    backdrop.remove()
    curtain.remove()
  }
}
