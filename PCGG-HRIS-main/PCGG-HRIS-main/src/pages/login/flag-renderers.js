/**
 * Draws the flag cloth. WebGL first (smooth per-vertex shading, cheap), canvas 2D as a fallback.
 * Both draw in canvas CSS pixels using `map` (photo space → screen, see coverTransform).
 */
import { triangleLight } from '../../modules/login/flag-cloth'

// Light from the bright sky behind and above the flag (photo space; z points at the viewer).
const LIGHT = [-0.35, -0.55, 0.76]

/** Smooth vertex normals: the sum of the normals of every triangle that touches the vertex. */
function vertexNormals(cloth, out) {
  out.fill(0)
  const { points } = cloth
  for (const [a, b, c] of cloth.tris) {
    const pa = points[a]; const pb = points[b]; const pc = points[c]
    const ux = pb.x - pa.x; const uy = pb.y - pa.y; const uz = pb.z - pa.z
    const vx = pc.x - pa.x; const vy = pc.y - pa.y; const vz = pc.z - pa.z
    const nx = uy * vz - uz * vy; const ny = uz * vx - ux * vz; const nz = ux * vy - uy * vx
    for (const index of [a, b, c]) {
      out[index * 3] += nx; out[index * 3 + 1] += ny; out[index * 3 + 2] += nz
    }
  }
  return out
}

const VERTEX = `
attribute vec2 a_position;
attribute vec2 a_uv;
attribute vec3 a_normal;
uniform vec2 u_size;
varying vec2 v_uv;
varying vec3 v_normal;
void main() {
  vec2 clip = (a_position / u_size) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_uv = a_uv;
  v_normal = a_normal;
}`

const FRAGMENT = `
precision mediump float;
uniform sampler2D u_texture;
uniform vec3 u_light;
varying vec2 v_uv;
varying vec3 v_normal;
void main() {
  vec4 colour = texture2D(u_texture, v_uv);
  vec3 n = normalize(v_normal);
  float facing = abs(dot(n, u_light));
  // Folds turned to the bright sky glow a little; folds turned away fall into shade.
  float shade = mix(0.58, 1.08, smoothstep(0.05, 0.95, facing));
  // Backlit cloth lets a little sky light through.
  vec3 lit = colour.rgb * shade + vec3(0.05, 0.06, 0.08) * (1.0 - facing);
  gl_FragColor = vec4(min(lit, vec3(1.0)), 1.0);
}`

function compile(gl, type, source) {
  const shader = gl.createShader(type)
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || 'shader')
  return shader
}

export function createWebGLRenderer(canvas, cloth, texture) {
  let gl = null
  try {
    gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: false })
  } catch {
    gl = null
  }
  if (!gl) return null
  try {
    const program = gl.createProgram()
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX))
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('link')
    gl.useProgram(program)

    const count = cloth.points.length
    const positions = new Float32Array(count * 2)
    const normals = new Float32Array(count * 3)
    const uvs = new Float32Array(count * 2)
    cloth.points.forEach((p, index) => { uvs[index * 2] = p.u; uvs[index * 2 + 1] = p.v })
    const indices = new Uint16Array(cloth.tris.flat())

    const attribute = (name, size, data, usage) => {
      const buffer = gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, data, usage)
      const location = gl.getAttribLocation(program, name)
      gl.enableVertexAttribArray(location)
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0)
      return buffer
    }
    const positionBuffer = attribute('a_position', 2, positions, gl.DYNAMIC_DRAW)
    const normalBuffer = attribute('a_normal', 3, normals, gl.DYNAMIC_DRAW)
    attribute('a_uv', 2, uvs, gl.STATIC_DRAW)
    const indexBuffer = gl.createBuffer()
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)

    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, texture)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

    const sizeLocation = gl.getUniformLocation(program, 'u_size')
    gl.uniform3fv(gl.getUniformLocation(program, 'u_light'), LIGHT)
    gl.uniform1i(gl.getUniformLocation(program, 'u_texture'), 0)

    return {
      kind: 'webgl',
      draw(map, width, height) {
        gl.viewport(0, 0, canvas.width, canvas.height)
        gl.clearColor(0, 0, 0, 0)
        gl.clear(gl.COLOR_BUFFER_BIT)
        cloth.points.forEach((p, index) => {
          positions[index * 2] = p.x * map.scale + map.offsetX
          positions[index * 2 + 1] = p.y * map.scale + map.offsetY
        })
        vertexNormals(cloth, normals)
        gl.uniform2f(sizeLocation, width, height)
        gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer)
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, positions)
        gl.bindBuffer(gl.ARRAY_BUFFER, normalBuffer)
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, normals)
        gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0)
      },
      lost: () => gl.isContextLost(),
    }
  } catch {
    return null
  }
}

/** Fallback: affine-textured triangles, shaded per grid square so no diamond pattern shows. */
export function createCanvasRenderer(canvas, cloth, texture) {
  let ctx = null
  try { ctx = canvas.getContext('2d') } catch { ctx = null }
  if (!ctx) return null
  const tw = texture.width
  const th = texture.height
  return {
    kind: '2d',
    draw(map, width, height, ratio) {
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, width, height)
      const { points } = cloth
      for (let t = 0; t < cloth.tris.length; t += 2) {
        // Both triangles of a grid square share one shade.
        const light = (triangleLight(cloth, cloth.tris[t]) + triangleLight(cloth, cloth.tris[t + 1])) / 2
        const fill = light < 0.55
          ? `rgba(8, 14, 30, ${Math.min(0.42, (0.55 - light) * 0.65)})`
          : `rgba(255, 255, 255, ${Math.min(0.18, (light - 0.55) * 0.4)})`
        for (const tri of [cloth.tris[t], cloth.tris[t + 1]]) {
          const [a, b, c] = tri.map(index => points[index])
          const d0 = map.toScreen(a); const d1 = map.toScreen(b); const d2 = map.toScreen(c)
          const s0x = a.u * tw; const s0y = a.v * th; const s1x = b.u * tw; const s1y = b.v * th; const s2x = c.u * tw; const s2y = c.v * th
          const denom = (s1x - s0x) * (s2y - s0y) - (s2x - s0x) * (s1y - s0y)
          if (!denom) continue
          const m11 = ((d1.x - d0.x) * (s2y - s0y) - (d2.x - d0.x) * (s1y - s0y)) / denom
          const m12 = ((d1.y - d0.y) * (s2y - s0y) - (d2.y - d0.y) * (s1y - s0y)) / denom
          const m21 = ((d2.x - d0.x) * (s1x - s0x) - (d1.x - d0.x) * (s2x - s0x)) / denom
          const m22 = ((d2.y - d0.y) * (s1x - s0x) - (d1.y - d0.y) * (s2x - s0x)) / denom
          const cx = (d0.x + d1.x + d2.x) / 3; const cy = (d0.y + d1.y + d2.y) / 3
          const grow = p => { const ex = p.x - cx; const ey = p.y - cy; const l = Math.hypot(ex, ey) || 1; return [p.x + (ex / l) * 0.6, p.y + (ey / l) * 0.6] }
          ctx.save()
          ctx.beginPath()
          ctx.moveTo(...grow(d0)); ctx.lineTo(...grow(d1)); ctx.lineTo(...grow(d2))
          ctx.closePath()
          ctx.clip()
          ctx.transform(m11, m12, m21, m22, d0.x - m11 * s0x - m21 * s0y, d0.y - m12 * s0x - m22 * s0y)
          ctx.drawImage(texture, 0, 0)
          ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
          ctx.fillStyle = fill
          ctx.fill()
          ctx.restore()
        }
      }
    },
    lost: () => false,
  }
}

/** The pole segment hidden behind the flag in the photo (drawn on its own canvas, under the cloth). */
export function drawPole(ctx, map, geometry, width, height, ratio) {
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, width, height)
  const top = map.toScreen(geometry.poleTop)
  const bottom = map.toScreen(geometry.poleBottom)
  const thickness = geometry.poleWidth * map.scale
  const nx = -(bottom.y - top.y); const ny = bottom.x - top.x
  const n = Math.hypot(nx, ny) || 1
  const gradient = ctx.createLinearGradient(
    top.x - (nx / n) * thickness, top.y - (ny / n) * thickness,
    top.x + (nx / n) * thickness, top.y + (ny / n) * thickness,
  )
  gradient.addColorStop(0, '#8f969e')
  gradient.addColorStop(0.45, '#f1f3f5')
  gradient.addColorStop(1, '#a7adb4')
  ctx.strokeStyle = gradient
  ctx.lineWidth = thickness
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(top.x, top.y)
  ctx.lineTo(bottom.x, bottom.y)
  ctx.stroke()
}
