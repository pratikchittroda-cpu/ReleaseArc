/**
 * The world behind the story: an engraved horizon with the light of the
 * release travelling along it, from before dawn to full daylight.
 */

export interface SkyState {
  /** 0 is night, 1 is day. */
  dawn: number;
  /** How far the light has travelled along the horizon, from 0 to 1. */
  light: number;
  /** 1 while the work is stuck. */
  stuck: number;
}

const VERTEX = `#version 300 es
in vec2 at;
void main() { gl_Position = vec4(at, 0., 1.); }`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size;
uniform float seconds, light, stuck, dawn;
out vec4 color;

const vec3 NIGHT = vec3(.012, .125, .102);
const vec3 LIME = vec3(.776, .949, .306);
const vec3 CORAL = vec3(1., .42, .29);
const vec3 GROUND = vec3(.965, .969, .957);
const float R = 1.9;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float noise(float x) {
  float i = floor(x), f = fract(x);
  return mix(hash(vec2(i, 3.)), hash(vec2(i + 1., 3.)), f * f * (3. - 2. * f));
}
float engraved(float v) {
  return 1. - smoothstep(0., 1.4, abs(fract(v) - .5) / fwidth(v));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - .5 * size) / size.y;
  float aspect = size.x / size.y;
  vec2 centre = vec2(0., -.2 - R);
  vec2 q = uv - centre;
  float height = length(q) - R;
  float around = atan(q.x, q.y);
  float angle = mix(-.4, 0., light) * min(1., aspect / 1.7);
  vec2 sun = centre + R * vec2(sin(angle), cos(angle));
  float away = length(uv - sun);
  vec3 glow = mix(mix(LIME, vec3(1., 1., .9), .25), CORAL, stuck);
  float power = mix(.75, .42, stuck) + .25 * light;

  vec3 sky = NIGHT * (1. - .45 * clamp(uv.y + .2, 0., 1.));
  sky += glow * power * exp(-max(height, 0.) * 7.) * exp(-away * 2.1) * .75;
  sky += glow * power * exp(-away * 16.) * .9;
  vec2 cell = uv * 46. + vec2(0., -seconds * .12);
  vec2 id = floor(cell);
  vec2 spot = vec2(hash(id), hash(id + 7.)) * .7 + .15;
  sky += step(.93, hash(id + 19.)) * smoothstep(.07, .0, length(fract(cell) - spot))
    * (.16 + .16 * sin(seconds * .7 + hash(id) * 6.3));

  float direction = atan(uv.x - sun.x, uv.y - sun.y);
  float rays = noise(direction * 9. + seconds * .06) * noise(direction * 21. - seconds * .04);
  vec3 day = mix(vec3(.93, .985, .80), vec3(.66, .84, .76), smoothstep(0., .85, height));
  day += rays * .34 * exp(-away * 1.1);
  day = mix(day, vec3(1., 1., .94), exp(-away * 5.));
  sky = mix(sky, day, dawn);

  float depth = max(-height, 0.);
  float wave = sin(around * 58. + depth * 9.) * .85;
  float lines = engraved(depth * 34. + wave) + engraved(depth * 34. - wave);
  vec3 land = NIGHT * .62;
  land += glow * lines * power * (.05 + .34 * exp(-away * 2.8)) * exp(-depth * 1.6);
  vec3 lit = GROUND - lines * .05 * exp(-depth * 4.);
  land = mix(land, lit, smoothstep(.15, 1., dawn));

  float edge = smoothstep(-1.5, 1.5, height * size.y);
  vec3 result = mix(land, sky, edge);
  result += glow * power * exp(-abs(height) * 260.) * (.12 + exp(-away * 3.)) * (1. - dawn);
  color = vec4(result + (hash(gl_FragCoord.xy) - .5) / 200., 1.);
}`;

/** Returns null where WebGL is missing; the stage then keeps its CSS sky. */
export function createSky(canvas: HTMLCanvasElement) {
  if (typeof WebGL2RenderingContext === "undefined") return null;
  const gl = canvas.getContext("webgl2", { antialias: false, depth: false });
  if (!gl) return null;

  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  // One triangle that covers the whole canvas.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  const at = gl.getAttribLocation(program, "at");
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);

  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const size = uniform("size");
  const seconds = uniform("seconds");
  const light = uniform("light");
  const stuck = uniform("stuck");
  const dawn = uniform("dawn");

  return {
    draw(state: SkyState, now: number) {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      const width = Math.round(canvas.clientWidth * ratio);
      const height = Math.round(canvas.clientHeight * ratio);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        gl.viewport(0, 0, width, height);
      }
      gl.uniform2f(size, width, height);
      gl.uniform1f(seconds, now / 1000);
      gl.uniform1f(light, state.light);
      gl.uniform1f(stuck, state.stuck);
      gl.uniform1f(dawn, state.dawn);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
