import { randomGenerator } from './earth-geometry.ts'
import { watchDefaults, type WatchPreferences } from './preferences.ts'

/** One repeatable path per normalized URL, independent of the map projection. */
export function trajectory(url: string) {
  let seed = 2166136261
  for (const char of url) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619)
  const random = randomGenerator(seed)
  const east = random() < 0.5
  const down = random() < 0.8
  const x = 0.07 + random() * 0.32
  const y = 0.04 + random() * 0.35
  return {
    x: east ? x : 1 - x,
    y: down ? y : 1 - y,
    dx: (east ? 1 : -1) * (0.24 + random() * 0.35),
    dy: (down ? 1 : -1) * (0.2 + random() * 0.4),
    duration: 780 + random() * 530,
    length: 0.18 + random() * 0.19,
  }
}

/** A separate, non-interactive layer lets a streak finish across a scene cut. */
export function shootingStars(layer: HTMLElement) {
  const waiting: ReturnType<typeof trajectory>[] = []
  let cooldown = 0
  let speed = watchDefaults.starSpeed
  let spacing = watchDefaults.starSpacing
  let lengthMultiplier = watchDefaults.starLength
  let limit = watchDefaults.starLimit
  function clear() {
    waiting.length = cooldown = 0
    for (const a of layer.getAnimations({ subtree: true })) a.cancel()
    layer.replaceChildren()
  }
  function draw(dt: number) {
    cooldown = Math.max(0, cooldown - dt)
    if (cooldown || !waiting.length) return
    const path = waiting.shift()!
    cooldown = spacing
    const { width, height } = layer.getBoundingClientRect()
    const dx = path.dx * width
    const dy = path.dy * height
    const length = Math.hypot(dx, dy) * path.length * lengthMultiplier
    const star = document.createElement('i')
    star.style.left = path.x * 100 + '%'
    star.style.top = path.y * 100 + '%'
    star.style.width = length + 'px'
    const rotate = ' rotate(' + Math.atan2(dy, dx) + 'rad) translateX(-100%)'
    layer.append(star)
    const animation = star.animate(
      [
        { transform: 'translate(0,0)' + rotate + ' scaleX(0.1)', opacity: 0 },
        { opacity: 1, offset: 0.2 },
        { opacity: 0.9, offset: 0.67 },
        { transform: 'translate(' + dx + 'px,' + dy + 'px)' + rotate, opacity: 0 },
      ],
      { duration: path.duration / speed, easing: 'ease-out' },
    )
    animation.onfinish = () => star.remove()
    animation.oncancel = () => star.remove()
  }
  return {
    draw,
    configure(settings: WatchPreferences) {
      speed = Math.max(0.01, settings.starSpeed)
      spacing = Math.max(0, settings.starSpacing)
      lengthMultiplier = Math.max(0, settings.starLength)
      limit = Math.max(0, Math.floor(settings.starLimit))
      if (!limit) clear()
      else if (waiting.length > limit) waiting.length = limit
    },
    push(url: string) {
      if (waiting.length < limit) waiting.push(trajectory(url))
    },
    pause(paused: boolean) {
      for (const a of layer.getAnimations({ subtree: true })) paused ? a.pause() : a.play()
    },
    clear,
  }
}
