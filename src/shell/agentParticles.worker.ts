import { createField, type Draw } from './agentParticles'

const vertexSource = `#version 300 es
uniform vec2 size;
uniform vec4 pointer;
uniform float scale;
out float opacity;

void main() {
  // Generate one point per cell, without uploading or sorting a particle list.
  float i = float(gl_VertexID);
  vec2 grid = ceil(size / 3.0);
  vec2 cell = vec2(mod(i, grid.x), floor(i / grid.x));
  vec2 jitter = fract(i * vec2(.618034, .414214)) - .5;
  vec2 pos = (cell + .5) * size / grid + jitter * .82;
  vec2 delta = pos - pointer.xy;
  float distance = length(delta);
  float influence = max(0.0, 1.0 - distance / 24.0);
  pos += delta * (.36 * influence * influence * pointer.w);
  opacity = smoothstep(0.0, 8.0, pointer.z - distance);
  gl_Position = vec4((pos / size * 2.0 - 1.0) * vec2(1, -1), 0, 1);
  gl_PointSize = 1.6 * scale + 1.0;
}`

const fragmentSource = `#version 300 es
precision highp float;
uniform vec3 tint;
uniform float scale;
in float opacity;
out vec4 color;

void main() {
  float edge = length(gl_PointCoord - .5) * (1.6 * scale + 1.0);
  float alpha = opacity * clamp(.8 * scale + .5 - edge, 0.0, 1.0);
  color = vec4(tint * alpha, alpha);
}`

function pointProgram(gl: WebGL2RenderingContext) {
  const program = gl.createProgram()
  if (!program) return null
  for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]] as const) {
    const shader = gl.createShader(type)
    if (!shader) continue
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return null
  }
  gl.useProgram(program)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  return program
}

// One worker handles all visible controls. Each canvas composites directly
// into its button, without copying frames or reading pixels on the UI thread.
self.onmessage = ({data}: MessageEvent<{canvas: OffscreenCanvas, port: MessagePort}>) => {
  const {canvas, port} = data
  const gl = canvas.getContext('webgl2', {antialias:false, depth:false, powerPreference:'low-power'})
  const program = gl && pointProgram(gl)
  const field = createField(canvas, gl, program)
  let draw: Draw | undefined
  port.onmessage = ({data}: MessageEvent<{size: Parameters<typeof field.prepare>} | {dots: Parameters<Draw>} | 'dispose'>) => {
    if (data === 'dispose') {
      field.dispose()
      port.close()
    } else if ('size' in data) {
      draw = field.prepare(...data.size)
    } else {
      draw?.(...data.dots)
    }
  }
}
