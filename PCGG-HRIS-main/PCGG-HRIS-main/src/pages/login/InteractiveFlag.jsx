import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  FLAG_GEOMETRY, coverTransform, createCloth, drag, grab, hitTest, paintFlagTexture, release, stepCloth,
} from '../../modules/login/flag-cloth'
import { createCanvasRenderer, createWebGLRenderer, drawPole } from './flag-renderers'

const TEXTURE = { width: 1024, height: 512 }
const MESH = { cols: 36, rows: 19 }
const PREWARM_STEPS = 150 // ~2.5 s of simulation before the first paint, so it opens in a natural pose
const SETTLE_MS = 2200 // with motion paused, keep simulating this long after a drag, then freeze
const HINT_KEY = 'hris-login-flag-hint'

function hintSeen() {
  try { return sessionStorage.getItem(HINT_KEY) === '1' } catch { return true }
}

function rememberHint() {
  try { sessionStorage.setItem(HINT_KEY, '1') } catch { /* private mode: it may show again */ }
}

/**
 * The Philippine flag as cloth over the flag-free login photo. Drag it with a mouse, pen or finger.
 * `onSupport(false)` tells the page to fall back to the original photo when no canvas works.
 */
export default function InteractiveFlag({ paused, reducedMotion, onSupport }) {
  const poleRef = useRef(null)
  const clothRef = useRef(null)
  const pausedRef = useRef(paused)
  const [hint, setHint] = useState(null)

  useEffect(() => { pausedRef.current = paused }, [paused])

  useLayoutEffect(() => {
    const canvas = clothRef.current
    const poleCanvas = poleRef.current
    let poleContext = null
    try { poleContext = poleCanvas?.getContext?.('2d') || null } catch { poleContext = null }

    const texture = document.createElement('canvas')
    texture.width = TEXTURE.width
    texture.height = TEXTURE.height
    let textureContext = null
    try { textureContext = texture.getContext('2d') } catch { textureContext = null }
    if (!canvas || !poleContext || !textureContext) { onSupport?.(false); return undefined }
    paintFlagTexture(textureContext, TEXTURE.width, TEXTURE.height)

    const cloth = createCloth(MESH)
    const renderer = createWebGLRenderer(canvas, cloth, texture) || createCanvasRenderer(canvas, cloth, texture)
    if (!renderer) { onSupport?.(false); return undefined }
    canvas.dataset.renderer = renderer.kind
    for (let i = 0; i < PREWARM_STEPS; i++) stepCloth(cloth, cloth.settings.step)

    let width = 0
    let height = 0
    let ratio = 1
    let map = coverTransform(1, 1)
    let frame = 0
    let last = performance.now()
    let awakeUntil = 0
    let pointerId = null

    const draw = () => renderer.draw(map, width, height, ratio)

    const resize = () => {
      width = canvas.clientWidth
      height = canvas.clientHeight
      ratio = Math.min(window.devicePixelRatio || 1, 2)
      for (const target of [canvas, poleCanvas]) {
        target.width = Math.max(1, Math.round(width * ratio))
        target.height = Math.max(1, Math.round(height * ratio))
      }
      map = coverTransform(width, height)
      drawPole(poleContext, map, FLAG_GEOMETRY, width, height, ratio)
      draw()
    }

    const tick = now => {
      const elapsed = (now - last) / 1000
      last = now
      // Paused or reduced motion: the cloth freezes once settled and only moves while dragged.
      const still = (pausedRef.current || reducedMotion) && !cloth.grab && now > awakeUntil
      if (!still && !renderer.lost()) {
        stepCloth(cloth, elapsed)
        draw()
      }
      frame = requestAnimationFrame(tick)
    }

    // Client pixels → photo space. getBoundingClientRect includes the photo's slow drift (a CSS
    // scale on the parent), so the ratio to the canvas's layout size divides it back out.
    const toPhoto = event => {
      const rect = canvas.getBoundingClientRect()
      const x = (event.clientX - rect.left) * (width / (rect.width || 1))
      const y = (event.clientY - rect.top) * (height / (rect.height || 1))
      return map.toPhoto({ x, y })
    }

    const onDown = event => {
      if (event.button !== undefined && event.button !== 0) return
      if (!grab(cloth, toPhoto(event))) return
      pointerId = event.pointerId
      try { canvas.setPointerCapture?.(event.pointerId) } catch { /* synthetic events */ }
      canvas.style.cursor = 'grabbing'
      canvas.dataset.dragging = 'true'
      awakeUntil = Infinity
      setHint(null)
      event.preventDefault()
    }

    const onMove = event => {
      const point = toPhoto(event)
      if (cloth.grab && event.pointerId === pointerId) {
        drag(cloth, point)
        return
      }
      const over = hitTest(cloth, point) >= 0
      canvas.style.cursor = over ? 'grab' : ''
      if (over && !hintSeen()) {
        rememberHint()
        const rect = canvas.getBoundingClientRect()
        setHint({ x: (event.clientX - rect.left) * (width / (rect.width || 1)), y: (event.clientY - rect.top) * (height / (rect.height || 1)) })
      }
    }

    const onUp = event => {
      if (event.pointerId !== pointerId) return
      release(cloth)
      pointerId = null
      try { canvas.releasePointerCapture?.(event.pointerId) } catch { /* already released */ }
      canvas.style.cursor = hitTest(cloth, toPhoto(event)) >= 0 ? 'grab' : ''
      delete canvas.dataset.dragging
      awakeUntil = performance.now() + SETTLE_MS
    }

    const onLeave = () => { if (!cloth.grab) canvas.style.cursor = '' }

    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onUp)
    canvas.addEventListener('pointerleave', onLeave)
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null
    observer?.observe(canvas)
    window.addEventListener('resize', resize)
    resize()
    frame = requestAnimationFrame(tick)
    canvas.flagCloth = cloth // for tests and alignment checks in devtools

    return () => {
      cancelAnimationFrame(frame)
      observer?.disconnect()
      window.removeEventListener('resize', resize)
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onUp)
      canvas.removeEventListener('pointerleave', onLeave)
    }
  }, [reducedMotion])

  useEffect(() => {
    if (!hint) return undefined
    const timer = setTimeout(() => setHint(null), 2600)
    return () => clearTimeout(timer)
  }, [hint])

  return (
    <>
      <canvas ref={poleRef} className="login-flag-canvas is-pole" aria-hidden="true" />
      <canvas ref={clothRef} className="login-flag-canvas" aria-hidden="true" data-testid="login-flag-canvas" />
      {hint && (
        <span className="login-flag-hint" style={{ left: hint.x, top: hint.y }} aria-hidden="true">
          Drag the flag
        </span>
      )}
    </>
  )
}
