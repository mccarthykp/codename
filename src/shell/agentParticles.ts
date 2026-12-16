// The field is drawn in button-local CSS pixels. Only the current pointer and
// the radius of the reveal change from frame to frame.
export type Draw = (x: number, y: number, radius: number, strength: number) => void

export function createField(canvas: HTMLCanvasElement | OffscreenCanvas,
  gl?: WebGL2RenderingContext | null, program?: WebGLProgram | null) {
  const pointer = gl && program ? gl.getUniformLocation(program, 'pointer') : null

  function prepare(width: number, height: number, color: string, scale: number): Draw {
    const w = Math.round(width * scale), h = Math.round(height * scale)
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
    const cols = Math.ceil(width / 3), rows = Math.ceil(height / 3)
    if (gl && program) {
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(gl.getUniformLocation(program, 'size'), width, height)
      gl.uniform1f(gl.getUniformLocation(program, 'scale'), scale)
      const [r, g, b] = color.match(/\d+/g)!.map(channel => Number(channel) / 255)
      gl.uniform3f(gl.getUniformLocation(program, 'tint'), r, g, b)
      return (x, y, radius, strength) => {
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.uniform4f(pointer, x, y, radius, strength)
        gl.drawArrays(gl.POINTS, 0, cols * rows)
      }
    }

    // Browsers with GPU drawing disabled can still render this small grid.
    const context = canvas.getContext('2d')
    if (!context) return () => {}
    context.setTransform(scale, 0, 0, scale, 0, 0)
    context.fillStyle = color
    return (x, y, radius, strength) => {
      context.clearRect(0, 0, width, height)
      context.beginPath()
      for (let i = 0; i < cols * rows; i++) {
        const dx = (i % cols + .5) * width / cols + (i * .618034 % 1 - .5) * .82 - x
        const dy = (Math.floor(i / cols) + .5) * height / rows + (i * .414214 % 1 - .5) * .82 - y
        const distance = Math.hypot(dx, dy)
        if (distance >= radius) continue
        const push = 1 + strength * .36 * Math.max(0, 1 - distance / 24) ** 2
        const cx = x + dx * push, cy = y + dy * push
        const r = .8 * Math.min(1, (radius - distance) / 8)
        context.moveTo(cx + r, cy)
        context.arc(cx, cy, r, 0, 2 * Math.PI)
      }
      context.fill()
    }
  }

  return {prepare, dispose() { if (program) gl?.deleteProgram(program) }}
}
