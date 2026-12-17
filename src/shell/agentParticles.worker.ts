import { createField, type Draw } from './agentParticles'

const vertexSource = `#version 300 es
uniform vec4 bounds; // button width, height, corner radius, transparent padding
uniform vec4 pointer;
uniform vec3 motion; // seconds, drift, pointer movement
uniform float scale;
out float opacity;

void main() {
  // Generate one point per cell, without uploading or sorting a particle list.
  float i = float(gl_VertexID);
  vec2 size = bounds.xy;
  float corner = bounds.z;
  vec2 grid = ceil(size / 3.0);
  vec2 cell = vec2(mod(i, grid.x), floor(i / grid.x));
  vec2 jitter = fract(i * vec2(.618034, .414214)) - .5;
  vec2 pos = (cell + .5) * size / grid + jitter * .82;
  vec2 delta = pos - pointer.xy;
  float distance = length(delta);
  // Avoid stacking transparent points at the cursor before their turn to move.
  vec2 edge = max(vec2(0), corner - min(pos, size - pos));
  if (distance >= pointer.z || dot(edge, edge) > corner * corner) {
    gl_Position = vec4(2, 2, 0, 1);
    gl_PointSize = 1.0;
    opacity = 0.0;
    return;
  }
  // Dots leave the pointer in waves, easing into their individual cells.
  float travel = 6.0 + distance * (.27 + .14 * jitter.x);
  float remaining = clamp(1.0 - (pointer.z - distance) / travel, 0.0, 1.0);
  opacity = 1.0 - remaining;
  if (motion.y > 0.0) {
    float t = motion.x * (1.3 + jitter.x * .85);
    vec2 orbit = vec2(cos(t + jitter.y * 6.283), sin(t * 1.17 + jitter.x * 6.283));
    vec2 wave = vec2(sin(pos.y * .22 + pos.x * .052 + motion.x), cos(pos.x * .14 - motion.x * .8));
    vec2 margin = min(min(pos, size - pos) * .4, vec2(1.0));
    pos += motion.y * (1.55 * orbit + .8 * wave) * margin;
  }
  // Repel nearby dots radially, with a soft falloff away from the pointer.
  delta = pos - pointer.xy;
  float d2 = dot(delta, delta);
  float push = pointer.w * (6.0 + 2.0 * motion.z) * exp(-d2 / 160.0);
  pos += delta * (push / max(.01, sqrt(d2)) - remaining * remaining);

  // Constrain idle drift to the rounded outline, including the dot's antialiased edge.
  vec2 normal = pos - clamp(pos, vec2(corner), size - corner);
  float limit = corner - .8 - .5 / scale + motion.z * push * .8;
  float excess = max(0.0, length(normal) - limit);
  pos -= normal * (excess / max(.01, length(normal)));
  opacity *= max(0.0, 1.0 - excess / 3.0);
  vec2 uv = (pos + bounds.w) / (size + 2.0 * bounds.w);
  gl_Position = vec4((uv * 2.0 - 1.0) * vec2(1, -1), 0, 1);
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
