/**
 * Cloth simulation for the interactive Philippine flag on the sign-in page.
 *
 * Everything here works in PHOTO SPACE: the coordinate system of the login photo as the page draws
 * it, 2576 × 1447 units with (0,0) at the photo's top-left. The canvas maps photo space onto the
 * screen with the same "cover" rule the photo uses (coverTransform), so the pinned hoist stays on
 * the painted flagpole at every viewport size and pixel ratio.
 *
 * To re-align the flag, edit FLAG_GEOMETRY only (all values are photo-space points).
 */

export const PHOTO = { width: 2576, height: 1447 }

export const FLAG_GEOMETRY = {
  // Where the hoist edge is tied to the pole: top (blue corner) and bottom (red corner).
  hoistTop: { x: 1201, y: 268 },
  hoistBottom: { x: 961, y: 598 },
  // A point the fly (free) end points toward at rest, and how far the cloth reaches toward it.
  flyToward: { x: 2165, y: 882 },
  flyLength: 1140,
  // The pole segment hidden behind the flag in the photo, redrawn on the canvas.
  poleTop: { x: 1244, y: 232 },
  poleBottom: { x: 956, y: 618 },
  poleWidth: 12,
}

// Official colours (Republic Act No. 8491).
export const FLAG_COLOURS = { blue: '#0038A8', red: '#CE1126', white: '#FFFFFF', gold: '#FCD116' }

const DEFAULTS = {
  cols: 28, // along the fly
  rows: 15, // along the hoist
  iterations: 10, // constraint relaxation passes per step
  damping: 0.985,
  gravity: { x: 0, y: 260, z: -60 }, // units/s²: down the screen, slightly away from the viewer
  wind: 520, // breeze strength along the fly direction
  gust: 0.55, // 0..1 share of the breeze that comes and goes
  grabRadius: 150, // photo units: how much cloth a grab pulls (soft falloff)
  grabStiffness: 0.55,
  maxStretch: 1.6, // hard cap on any link relative to its rest length
  step: 1 / 60,
  maxFrame: 1 / 20, // clamp long frames (tab switches, slow devices)
}

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y })
const len = v => Math.hypot(v.x, v.y)
const unit = v => { const l = len(v) || 1; return { x: v.x / l, y: v.y / l } }

/** Photo space → canvas CSS pixels with object-fit: cover (centred), and back. */
export function coverTransform(width, height, photo = PHOTO) {
  const scale = Math.max(width / photo.width, height / photo.height)
  const offsetX = (width - photo.width * scale) / 2
  const offsetY = (height - photo.height * scale) / 2
  return {
    scale,
    offsetX,
    offsetY,
    toScreen: p => ({ x: p.x * scale + offsetX, y: p.y * scale + offsetY }),
    toPhoto: p => ({ x: (p.x - offsetX) / scale, y: (p.y - offsetY) / scale }),
  }
}

/** Builds the cloth at rest: hoist along the pole, cloth reaching toward the fly point. */
export function createCloth(options = {}, geometry = FLAG_GEOMETRY) {
  const settings = { ...DEFAULTS, ...options }
  const { cols, rows } = settings
  const down = sub(geometry.hoistBottom, geometry.hoistTop)
  const hoistLength = len(down)
  const fly = unit(sub(geometry.flyToward, geometry.hoistTop))
  const points = []
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const along = (col / (cols - 1)) * geometry.flyLength
      const across = row / (rows - 1)
      const x = geometry.hoistTop.x + down.x * across + fly.x * along
      const y = geometry.hoistTop.y + down.y * across + fly.y * along
      points.push({ x, y, z: 0, px: x, py: y, pz: 0, pinned: col === 0, u: col / (cols - 1), v: across })
    }
  }
  const links = []
  const at = (row, col) => row * cols + col
  const link = (a, b, stiffness) => {
    const pa = points[a]; const pb = points[b]
    links.push({ a, b, rest: Math.hypot(pa.x - pb.x, pa.y - pb.y, pa.z - pb.z), stiffness })
  }
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (col + 1 < cols) link(at(row, col), at(row, col + 1), 1)
      if (row + 1 < rows) link(at(row, col), at(row + 1, col), 1)
      if (col + 1 < cols && row + 1 < rows) {
        link(at(row, col), at(row + 1, col + 1), 0.6)
        link(at(row + 1, col), at(row, col + 1), 0.6)
      }
      if (col + 2 < cols) link(at(row, col), at(row, col + 2), 0.18)
      if (row + 2 < rows) link(at(row, col), at(row + 2, col), 0.18)
    }
  }
  const cloth = {
    settings, geometry, points, links, cols, rows, hoistLength,
    fly, time: 0, accumulator: 0, grab: null, windScale: 1,
  }
  cloth.tris = triangles(cloth)
  return cloth
}

/** Triangles of the mesh as point indices (two per cell). */
export function triangles(cloth) {
  const { cols, rows } = cloth
  const list = []
  for (let row = 0; row < rows - 1; row++) {
    for (let col = 0; col < cols - 1; col++) {
      const a = row * cols + col
      const b = a + 1
      const c = a + cols
      const d = c + 1
      list.push([a, b, c], [b, d, c])
    }
  }
  return list
}

function triangleNormal(pa, pb, pc) {
  const ux = pb.x - pa.x; const uy = pb.y - pa.y; const uz = pb.z - pa.z
  const vx = pc.x - pa.x; const vy = pc.y - pa.y; const vz = pc.z - pa.z
  const nx = uy * vz - uz * vy
  const ny = uz * vx - ux * vz
  const nz = ux * vy - uy * vx
  const l = Math.hypot(nx, ny, nz) || 1
  return { x: nx / l, y: ny / l, z: nz / l }
}

/** Shading 0..1 for a triangle: how much it faces the bright, backlit sky. */
export function triangleLight(cloth, tri) {
  const [a, b, c] = tri.map(index => cloth.points[index])
  const n = triangleNormal(a, b, c)
  const light = { x: -0.35, y: -0.55, z: 0.76 }
  return Math.abs(n.x * light.x + n.y * light.y + n.z * light.z)
}

/** Is a photo-space point on the cloth? Returns the nearest point index if so, else -1. */
export function hitTest(cloth, point) {
  for (const [ia, ib, ic] of cloth.tris) {
    const a = cloth.points[ia]; const b = cloth.points[ib]; const c = cloth.points[ic]
    const d1 = (point.x - b.x) * (a.y - b.y) - (a.x - b.x) * (point.y - b.y)
    const d2 = (point.x - c.x) * (b.y - c.y) - (b.x - c.x) * (point.y - c.y)
    const d3 = (point.x - a.x) * (c.y - a.y) - (c.x - a.x) * (point.y - a.y)
    const negative = d1 < 0 || d2 < 0 || d3 < 0
    const positive = d1 > 0 || d2 > 0 || d3 > 0
    if (!(negative && positive)) {
      let best = ia; let bestDistance = Infinity
      for (const index of [ia, ib, ic]) {
        const p = cloth.points[index]
        const distance = Math.hypot(p.x - point.x, p.y - point.y)
        if (distance < bestDistance) { best = index; bestDistance = distance }
      }
      return best
    }
  }
  return -1
}

/** Start dragging at a photo-space point. Returns false if the point is not on the cloth. */
export function grab(cloth, point) {
  if (hitTest(cloth, point) < 0) return false
  const radius = cloth.settings.grabRadius
  const held = []
  cloth.points.forEach((p, index) => {
    if (p.pinned) return
    const distance = Math.hypot(p.x - point.x, p.y - point.y)
    if (distance > radius) return
    const falloff = 1 - (distance / radius) ** 2
    held.push({ index, weight: falloff * falloff, dx: p.x - point.x, dy: p.y - point.y })
  })
  if (!held.length) return false
  cloth.grab = { held, target: { ...point } }
  return true
}

export function drag(cloth, point) {
  if (cloth.grab) cloth.grab.target = { ...point }
}

/** Let go: Verlet keeps each point's last motion, so the cloth carries the throw and settles. */
export function release(cloth) {
  cloth.grab = null
}

// Smooth, cheap pseudo-noise for the breeze (sums of sines; no allocation per frame).
function breeze(time, u, v) {
  return Math.sin(time * 1.7 + u * 6.1) * 0.5
    + Math.sin(time * 2.9 - u * 9.3 + v * 3.7) * 0.3
    + Math.sin(time * 0.6 + v * 2.1) * 0.2
}

function integrate(cloth, dt) {
  const { settings, points, fly } = cloth
  const t = cloth.time
  const gustiness = 1 - settings.gust + settings.gust * (0.5 + 0.5 * Math.sin(t * 0.45) * Math.sin(t * 0.17 + 1.3))
  const windStrength = settings.wind * gustiness * cloth.windScale

  // Wind pushes on each triangle along its normal (that is what makes cloth flutter).
  const force = new Float32Array(points.length * 3)
  if (windStrength > 0) {
    for (const tri of cloth.tris) {
      const [a, b, c] = tri.map(index => points[index])
      const n = triangleNormal(a, b, c)
      const turbulence = breeze(t, a.u, a.v)
      const wind = { x: fly.x * (1 + 0.25 * turbulence), y: fly.y * (1 + 0.25 * turbulence), z: 0.55 * turbulence }
      const push = (n.x * wind.x + n.y * wind.y + n.z * wind.z) * windStrength
      for (const index of tri) {
        force[index * 3] += n.x * push / 3
        force[index * 3 + 1] += n.y * push / 3
        force[index * 3 + 2] += n.z * push / 3
      }
    }
  }

  const g = settings.gravity
  points.forEach((p, index) => {
    if (p.pinned) return
    const ax = g.x + force[index * 3] + fly.x * windStrength * 0.35
    const ay = g.y + force[index * 3 + 1] + fly.y * windStrength * 0.35
    const az = g.z + force[index * 3 + 2]
    const vx = (p.x - p.px) * settings.damping
    const vy = (p.y - p.py) * settings.damping
    const vz = (p.z - p.pz) * settings.damping
    p.px = p.x; p.py = p.y; p.pz = p.z
    p.x += vx + ax * dt * dt
    p.y += vy + ay * dt * dt
    p.z += vz + az * dt * dt
  })

  // Dragging pulls the held patch toward the pointer with a soft falloff.
  if (cloth.grab) {
    const { held, target } = cloth.grab
    for (const { index, weight, dx, dy } of held) {
      const p = points[index]
      const k = settings.grabStiffness * weight
      p.x += (target.x + dx * 0.6 - p.x) * k
      p.y += (target.y + dy * 0.6 - p.y) * k
      p.z += (0 - p.z) * k * 0.3
    }
  }

  for (let pass = 0; pass < settings.iterations; pass++) {
    for (const { a, b, rest, stiffness } of cloth.links) {
      const pa = points[a]; const pb = points[b]
      const dx = pb.x - pa.x; const dy = pb.y - pa.y; const dz = pb.z - pa.z
      const distance = Math.hypot(dx, dy, dz) || 1e-6
      // Beyond the hard cap the link is corrected fully, so fast drags never tear the mesh apart.
      const strength = distance > rest * settings.maxStretch ? 1 : stiffness
      const diff = ((distance - rest) / distance) * 0.5 * strength
      const wa = pa.pinned ? 0 : 1
      const wb = pb.pinned ? 0 : 1
      const total = wa + wb
      if (!total) continue
      const ox = dx * diff * 2 / total; const oy = dy * diff * 2 / total; const oz = dz * diff * 2 / total
      if (wa) { pa.x += ox * wa; pa.y += oy * wa; pa.z += oz * wa }
      if (wb) { pb.x -= ox * wb; pb.y -= oy * wb; pb.z -= oz * wb }
    }
  }
}

/** Advance the cloth by a frame's elapsed seconds (clamped), in fixed steps. */
export function stepCloth(cloth, elapsed) {
  const { settings } = cloth
  const frame = Math.min(Math.max(elapsed || 0, 0), settings.maxFrame)
  cloth.accumulator += frame
  let steps = 0
  while (cloth.accumulator >= settings.step && steps < 4) {
    cloth.time += settings.step
    integrate(cloth, settings.step)
    cloth.accumulator -= settings.step
    steps++
  }
  return steps
}

/** How much the cloth is still moving (photo units per step); used to sleep the loop. */
export function motionEnergy(cloth) {
  let total = 0
  for (const p of cloth.points) total += Math.abs(p.x - p.px) + Math.abs(p.y - p.py) + Math.abs(p.z - p.pz)
  return total / cloth.points.length
}

/** Draws the flag artwork (proportion 1:2) on a canvas once; the cloth maps it onto the mesh. */
export function paintFlagTexture(ctx, width, height) {
  const { blue, red, white, gold } = FLAG_COLOURS
  ctx.fillStyle = blue
  ctx.fillRect(0, 0, width, height / 2)
  ctx.fillStyle = red
  ctx.fillRect(0, height / 2, width, height / 2)
  // White equilateral triangle on the hoist.
  const apex = height * Math.sqrt(3) / 2
  ctx.fillStyle = white
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(apex, height / 2)
  ctx.lineTo(0, height)
  ctx.closePath()
  ctx.fill()

  ctx.fillStyle = gold
  // Sun: disc with eight primary rays, each a long central ray flanked by two shorter ones.
  const cx = apex / 3
  const cy = height / 2
  const disc = height * 0.075
  ctx.beginPath()
  ctx.arc(cx, cy, disc, 0, Math.PI * 2)
  ctx.fill()
  const ray = (angle, inner, outer, halfWidth) => {
    const cos = Math.cos(angle); const sin = Math.sin(angle)
    ctx.beginPath()
    ctx.moveTo(cx + cos * inner - sin * halfWidth, cy + sin * inner + cos * halfWidth)
    ctx.lineTo(cx + cos * outer, cy + sin * outer)
    ctx.lineTo(cx + cos * inner + sin * halfWidth, cy + sin * inner - cos * halfWidth)
    ctx.closePath()
    ctx.fill()
  }
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4 - Math.PI / 2
    ray(angle, disc * 1.12, height * 0.2, height * 0.014)
    ray(angle - 0.17, disc * 1.12, height * 0.165, height * 0.008)
    ray(angle + 0.17, disc * 1.12, height * 0.165, height * 0.008)
  }
  // Three five-pointed stars, one in each corner of the triangle.
  const star = (x, y, radius, rotation) => {
    ctx.beginPath()
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? radius * 0.382 : radius
      const angle = rotation + (i * Math.PI) / 5
      ctx.lineTo(x + Math.cos(angle) * r, y + Math.sin(angle) * r)
    }
    ctx.closePath()
    ctx.fill()
  }
  const starRadius = height * 0.052
  const inset = height * 0.09
  star(inset, inset * 1.0, starRadius, -Math.PI / 2)
  star(inset, height - inset, starRadius, -Math.PI / 2)
  star(apex - inset * 1.55, height / 2, starRadius, -Math.PI / 2)
}
