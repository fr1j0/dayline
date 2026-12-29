import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Lane } from '../../domain/types'
import astronautDark from '../../assets/art/astronaut-dark.avif'
import astronautDarkStill from '../../assets/art/astronaut-dark.webp'
import astronautLight from '../../assets/art/astronaut-light.avif'
import astronautLightStill from '../../assets/art/astronaut-light.webp'
import foxDark from '../../assets/art/fox-dark.avif'
import foxDarkStill from '../../assets/art/fox-dark.webp'
import foxLight from '../../assets/art/fox-light.avif'
import foxLightStill from '../../assets/art/fox-light.webp'
import mushroomDark from '../../assets/art/mushroom-dark.avif'
import mushroomDarkStill from '../../assets/art/mushroom-dark.webp'
import mushroomLight from '../../assets/art/mushroom-light.avif'
import mushroomLightStill from '../../assets/art/mushroom-light.webp'
import { reducedMotion } from '../motion'
import { useOnShow } from '../useOnShow'

interface Art {
  title: string; tagline: string; width: number; height: number
  /** How long one loop of the picture lasts, in ms. */
  loop: number
  dark: Picture; light: Picture
}
/** The picture moving, and its first frame, which it rests on. */
interface Picture { moving: string; still: string }

const ART: Record<Lane, Art> = {
  next: {
    title: 'Everything’s lined up.', tagline: 'Ready when you are.', width: 140, height: 140, loop: 4000,
    dark: { moving: mushroomDark, still: mushroomDarkStill }, light: { moving: mushroomLight, still: mushroomLightStill },
  },
  progress: {
    title: 'Small steps keep things moving.', tagline: 'Focus on what’s next.', width: 199, height: 138, loop: 6000,
    dark: { moving: astronautDark, still: astronautDarkStill }, light: { moving: astronautLight, still: astronautLightStill },
  },
  done: {
    title: 'Progress feels good.', tagline: 'Enjoy the breathing room.', width: 205, height: 156, loop: 4000,
    dark: { moving: foxDark, still: foxDarkStill }, light: { moving: foxLight, still: foxLightStill },
  },
}

/** How many loops it plays before it rests. */
const LOOPS = 2
/** The least room between the last group and the picture. */
const ROOM = 16

/** The theme on screen (useEffectiveTheme sets it on the page). */
const watchTheme = (changed: () => void) => {
  const observer = new MutationObserver(changed)
  observer.observe(document.documentElement, { attributeFilter: ['data-theme'] })
  return () => observer.disconnect()
}
const themeNow = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')

/** Set anew for each play: a picture already loaded would go on from where it stopped. */
let plays = 0

/**
 * What fills the room under a column's groups, folded or few: a picture with a title and a tagline, at the same height
 * in every column, while it fits whole. Cards that need the room slide over it as it fades. It plays as it shows, as
 * Dayline opens and under the pointer, then rests.
 * `bare` leaves the words out, for a column that already says why it is empty. Decoration only: hidden from VoiceOver.
 */
export function ColumnArt({ lane, bare = false }: { lane: Lane; bare?: boolean }) {
  const { title, tagline, width, height, loop, ...pictures } = ART[lane]
  const picture = pictures[useSyncExternalStore(watchTheme, themeNow)]
  const gap = useRef<HTMLDivElement>(null)
  const art = useRef<HTMLDivElement>(null)
  const [fits, setFits] = useState(false)
  // The gap grows and shrinks with the groups above it and with the window.
  useLayoutEffect(() => {
    const measure = () => {
      if (gap.current && art.current) setFits(gap.current.getBoundingClientRect().top + ROOM <= art.current.getBoundingClientRect().top)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(gap.current!)
    return () => observer.disconnect()
  }, [])

  const [playing, setPlaying] = useState<string | null>(null)
  /** Set from the start of a play until it rests; leaving the picture alone meanwhile, even as it fades out. */
  const stop = useRef<(() => void) | null>(null)
  const { moving } = picture
  const play = useCallback(() => {
    if (stop.current || reducedMotion()) return
    const src = `${moving}?${++plays}`
    let timer: ReturnType<typeof setTimeout> | undefined
    const image = new Image()
    const rest = () => {
      clearTimeout(timer)
      image.onload = image.onerror = null
      stop.current = null
      setPlaying(null)
    }
    stop.current = rest
    // The still stays until the picture can move; where it cannot load, for good.
    image.onload = () => {
      setPlaying(src)
      timer = setTimeout(rest, loop * LOOPS)
    }
    image.onerror = rest
    image.src = src
  }, [moving, loop])
  // Another theme has another picture: the one playing stops.
  useEffect(() => () => stop.current?.(), [moving])
  useEffect(() => { if (fits) play() }, [fits, play])
  useOnShow(() => { if (fits) play() })

  return (
    <div className="art-gap" ref={gap} aria-hidden="true">
      <div className={fits ? 'art on' : 'art'} ref={art} onPointerEnter={() => { if (fits) play() }}>
        <span className="art-pic"><img src={playing ?? picture.still} width={width} height={height} alt="" draggable={false} /></span>
        {!bare && <><b>{title}</b><span>{tagline}</span></>}
      </div>
    </div>
  )
}
