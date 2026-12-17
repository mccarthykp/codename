// Positions and distances are local CSS pixels. Time is in seconds.
export type Draw = (x: number, y: number, radius: number, strength: number, time: number, drift: number, impulse: number) => void

export function createField(canvas: HTMLCanvasElement | OffscreenCanvas,
  gl?: WebGL2RenderingContext | null, program?: WebGLProgram | null) {
  const pointer = gl && program ? gl.getUniformLocation(program, 'pointer') : null
  const motion = gl && program ? gl.getUniformLocation(program, 'motion') : null

  function prepare(width: number, height: number, color: string, scale: number, corner: number, padding: number): Draw {
    // The extra transparent pixels are only for pointer displacement. Keep the grid button-sized.
    const w = Math.round((width + 2 * padding) * scale), h = Math.round((height + 2 * padding) * scale)
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
    const cols = Math.ceil(width / 3), rows = Math.ceil(height / 3)
    if (gl && program) {
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform4f(gl.getUniformLocation(program, 'bounds'), width, height, corner, padding)
      gl.uniform1f(gl.getUniformLocation(program, 'scale'), scale)
      const [r, g, b] = color.match(/\d+/g)!.map(channel => Number(channel) / 255)
      gl.uniform3f(gl.getUniformLocation(program, 'tint'), r, g, b)
      return (x, y, radius, strength, time, drift, impulse) => {
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.uniform4f(pointer, x, y, radius, strength)
        gl.uniform3f(motion, time, drift, impulse)
        gl.drawArrays(gl.POINTS, 0, cols * rows)
      }
    }

    // Browsers with GPU drawing disabled can still render this small grid.
    const context = canvas.getContext('2d')
    if (!context) return () => {}
    context.setTransform(scale, 0, 0, scale, padding * scale, padding * scale)
    context.fillStyle = color
    return (x, y, radius, strength, time, drift, impulse) => {
      context.clearRect(-padding, -padding, width + 2 * padding, height + 2 * padding)
      if (radius <= 0) return
      context.beginPath()
      for (let i = 0; i < cols * rows; i++) {
        const jx = i * .618034 % 1 - .5, jy = i * .414214 % 1 - .5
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
          const t = time * (1.3 + jx * .85)
          const vx = 1.55 * Math.cos(t + jy * 6.283) + .8 * Math.sin(py * .22 + px * .052 + time)
          const vy = 1.55 * Math.sin(t * 1.17 + jx * 6.283) + .8 * Math.cos(px * .14 - time * .8)
          cx += drift * vx * Math.min(1, Math.min(px, width - px) * .4)
          cy += drift * vy * Math.min(1, Math.min(py, height - py) * .4)
        }
        const dx = cx - x, dy = cy - y
        const d2 = dx * dx + dy * dy
        const push = strength * (6 + 2 * impulse) * Math.exp(-d2 / 160)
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
        context.moveTo(cx + r, cy)
        context.arc(cx, cy, r, 0, 2 * Math.PI)
      }
      context.fill()
    }
  }

  return {prepare, dispose() { if (program) gl?.deleteProgram(program) }}
}
