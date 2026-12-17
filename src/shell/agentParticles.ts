// Positions and distances are local CSS pixels. Time is in seconds.
export type FieldFrame = {
  x: number; y: number; radius: number; strength: number
  time: number; drift: number; impulse: number; trailX: number; trailY: number
}

// A null frame clears the surface when the background is hidden or handed off.
export type Draw = (frame: FieldFrame | null) => void

// Match the vertex shader. Each hash supplies two independent 16-bit coordinates.
function randomPair(n: number) {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
  return n ^ (n >>> 16)
}

// Replay the same field for a canvas frame or a one-time sidebar handoff.
// The cell index stays stable through drift, pointer displacement and resizing.
export function forEachAgentDot(width: number, height: number, scale: number, corner: number,
  {x, y, radius, strength, time, drift, impulse, trailX, trailY}: FieldFrame,
  visit: (index: number, cx: number, cy: number, radius: number) => void) {
  if (radius <= 0) return
  const cols = Math.ceil(width / 3), rows = Math.ceil(height / 3)
  for (let i = 0; i < cols * rows; i++) {
    const seed = randomPair(i + 1)
    const jx = (seed & 65535) / 65535 - .5, jy = (seed >>> 16) / 65535 - .5
    const px = (i % cols + .5) * width / cols + jx * .82
    const py = (Math.floor(i / cols) + .5) * height / rows + jy * .82
    const distance = Math.hypot(px - x, py - y)
    if (distance >= radius) continue
    const edgeX = Math.max(0, corner - Math.min(px, width - px))
    const edgeY = Math.max(0, corner - Math.min(py, height - py))
    if (edgeX * edgeX + edgeY * edgeY > corner * corner) continue
    const travel = 6 + distance * (.27 + .14 * jx)
    const remaining = Math.max(0, 1 - (radius - distance) / travel)
    let cx = px, cy = py
    if (drift) {
      // Follow a smooth curve through each dot's own random waypoints.
      const t = time * (1.3 + .9 * jx) + jy + .5
      const step = Math.floor(t), f = t - step
      const a = randomPair(seed + step), b = randomPair(seed + step + 1), c = randomPair(seed + step + 2)
      const wa = .5 * (1 - f) ** 2, wc = .5 * f * f, wb = 1 - wa - wc
      const vx = wa * (a & 65535) + wb * (b & 65535) + wc * (c & 65535)
      const vy = wa * (a >>> 16) + wb * (b >>> 16) + wc * (c >>> 16)
      cx += drift * 4.7 * (vx / 65535 - .5) * Math.min(1, Math.min(px, width - px) * .4)
      cy += drift * 4.7 * (vy / 65535 - .5) * Math.min(1, Math.min(py, height - py) * .4)
    }
    const dx = cx - x, dy = cy - y
    const d2 = dx * dx + dy * dy
    const behind = Math.max(0, dx * trailX + dy * trailY)
    const push = strength * (6 + 2 * impulse) * Math.exp((behind * behind - d2) / 160)
    const offset = push / Math.max(.01, Math.sqrt(d2)) - remaining * remaining
    cx += dx * offset
    cy += dy * offset

    // Project onto the rounded button, allowing only the local push through the edge.
    const ox = cx - Math.min(width - corner, Math.max(corner, cx))
    const oy = cy - Math.min(height - corner, Math.max(corner, cy))
    const length = Math.hypot(ox, oy)
    const limit = corner - .8 - .5 / scale + impulse * push * .8
    const excess = Math.max(0, length - limit)
    if (excess >= 3) continue
    if (excess) {
      cx -= ox * excess / length
      cy -= oy * excess / length
    }
    const r = .8 * Math.sqrt((1 - remaining) * (1 - excess / 3))
    visit(i, cx, cy, r)
  }
}

export function createField(canvas: HTMLCanvasElement | OffscreenCanvas,
  gl?: WebGL2RenderingContext | null, program?: WebGLProgram | null) {
  // Uniform locations are stable for the lifetime of the program, even during a resize.
  const uniform = (name: string) => gl && program ? gl.getUniformLocation(program, name) : null
  const pointer = uniform('pointer'), motion = uniform('motion'), trail = uniform('trail')
  const bounds = uniform('bounds'), pixelScale = uniform('scale'), tint = uniform('tint')

  function prepare(width: number, height: number, color: string, scale: number, corner: number, padding: number): Draw {
    // The extra transparent pixels are only for pointer displacement. Keep the grid button-sized.
    const w = Math.round((width + 2 * padding) * scale), h = Math.round((height + 2 * padding) * scale)
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
    if (gl && program) {
      const cols = Math.ceil(width / 3), rows = Math.ceil(height / 3)
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform4f(bounds, width, height, corner, padding)
      gl.uniform1f(pixelScale, scale)
      const [r, g, b] = color.match(/\d+/g)!.map(channel => Number(channel) / 255)
      gl.uniform3f(tint, r, g, b)
      return frame => {
        gl.clear(gl.COLOR_BUFFER_BIT)
        if (!frame) return
        const {x, y, radius, strength, time, drift, impulse, trailX, trailY} = frame
        gl.uniform4f(pointer, x, y, radius, strength)
        gl.uniform3f(motion, time, drift, impulse)
        gl.uniform2f(trail, trailX, trailY)
        gl.drawArrays(gl.POINTS, 0, cols * rows)
      }
    }

    // Browsers with GPU drawing disabled can still render this small grid.
    const context = canvas.getContext('2d')
    if (!context) return () => {}
    context.setTransform(scale, 0, 0, scale, padding * scale, padding * scale)
    context.fillStyle = color
    const paintDot = (_index: number, x: number, y: number, r: number) => {
      context.moveTo(x + r, y)
      context.arc(x, y, r, 0, 2 * Math.PI)
    }
    return frame => {
      context.clearRect(-padding, -padding, width + 2 * padding, height + 2 * padding)
      if (!frame) return
      context.beginPath()
      forEachAgentDot(width, height, scale, corner, frame, paintDot)
      context.fill()
    }
  }

  return {prepare, dispose() { if (program) gl?.deleteProgram(program) }}
}
