import { collectWebGLCleanup } from './cleanup.js';
import { requireWebGL, WebGLWorldPassError } from './failure.js';
import { FILTER_STEPS } from './canvas-filter.js';

/** WebGL2 guarantees 16 fragment units: twelve art pages and three light
 * targets share one batch, and the last unit is reserved for uploads. */
export const PAGE_UNITS = 12;
export const LIGHT_UNITS = 3;
export const UPLOAD_UNIT = 15;

/** Fragment operations carried by each quad, plus flags added to them. */
export const OPERATION = { plain: 0, tint: 1, ground: 2, fill: 3, emission: 4 } as const;
export const CUTAWAY_FLAG = 8, FILTER_FLAG = 16;

/** One instance is one affine quad. Corners come from gl_VertexID, so the CPU
 * writes each sprite once instead of once per vertex. */
export const WORLD_VERTEX_SHADER = `#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec4 originAxisX;
layout(location=1) in vec2 axisY;
layout(location=2) in vec4 uvRect;
layout(location=3) in vec4 lightOriginAxisX;
layout(location=4) in vec2 lightAxisY;
layout(location=5) in vec4 color;
layout(location=6) in vec3 selection;
uniform vec2 resolution;
uniform float flip;
out vec2 texCoord;
out vec2 lightCoord;
out vec2 pixel;
flat out vec4 tint;
flat out ivec3 selected;
void main() {
 vec2 corner=vec2(float(gl_VertexID&1),float(gl_VertexID>>1));
 vec2 position=originAxisX.xy+originAxisX.zw*corner.x+axisY*corner.y;
 gl_Position=vec4(position.x/resolution.x*2.0-1.0,(1.0-position.y/resolution.y*2.0)*flip,0,1);
 pixel=position;
 texCoord=uvRect.xy+uvRect.zw*corner;
 lightCoord=lightOriginAxisX.xy+lightOriginAxisX.zw*corner.x+lightAxisY*corner.y;
 tint=color; selected=ivec3(selection);
}`;

/** GLSL ES 3.00 only indexes sampler arrays with constants. */
const perUnit = (count: number, result: (unit: number) => string): string =>
  Array.from({ length: count }, (_, unit) => ` if(unit==${unit}) return ${result(unit)};`).join('\n');

export const WORLD_FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D pages[${PAGE_UNITS}];
uniform sampler2D lights[${LIGHT_UNITS}];
uniform mat3 filterSteps[${FILTER_STEPS}];
uniform int filterCount;
// Focus centre and radii in world pixels, then camera, scale and alphas.
uniform vec4 cutawayFocus;
uniform vec3 cutawayView;
uniform vec2 cutawayAlpha;
in vec2 texCoord;
in vec2 lightCoord;
in vec2 pixel;
flat in vec4 tint;
flat in ivec3 selected;
out vec4 outputColor;
vec3 byteRound(vec3 value) { return floor(value*255.0+0.5)/255.0; }
vec4 pageTexel(int unit,vec2 at) {
${perUnit(PAGE_UNITS, (unit) => `textureLod(pages[${unit}],at,0.0)`)}
 return vec4(0);
}
vec2 pageSize(int unit) {
${perUnit(PAGE_UNITS, (unit) => `vec2(textureSize(pages[${unit}],0))`)}
 return vec2(1);
}
vec4 lightTexel(int unit,vec2 at) {
${perUnit(LIGHT_UNITS, (unit) => `textureLod(lights[${unit}],at,0.0)`)}
 return vec4(0);
}
vec2 lightSize(int unit) {
${perUnit(LIGHT_UNITS, (unit) => `vec2(textureSize(lights[${unit}],0))`)}
 return vec2(1);
}
// Light belongs to the source texel, not to the screen pixel, so magnified
// art keeps whole lit pixels.
vec4 groundLight() {
 vec2 texel=texCoord*pageSize(selected.y);
 vec2 coord=lightCoord+(floor(texel)+0.5-texel)/lightSize(selected.z);
 if(any(lessThan(coord,vec2(0))) || any(greaterThanEqual(coord,vec2(1)))) return vec4(0);
 return lightTexel(selected.z,coord);
}
// Ordered coverage: base alpha everywhere inside, full receiver on the dither.
vec4 dissolve(vec4 value) {
 vec2 cell=floor(pixel/cutawayView.z+cutawayView.xy);
 float radius=length((cell+0.5-cutawayFocus.xy)/cutawayFocus.zw);
 if(radius>1.0) return value;
 float coverage=radius>=0.86 ? 0.75 : radius>=0.68 ? 0.5 : radius>=0.5 ? 0.25 : 0.125;
 ivec2 at=ivec2(mod(cell,4.0));
 int bayer[16]=int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5);
 float alpha=value.a*cutawayAlpha.x;
 if(float(bayer[at.y*4+at.x])<coverage*16.0) alpha=1.0-(1.0-alpha)*(1.0-value.a*cutawayAlpha.y);
 return value.a==0.0 ? value : value*(alpha/value.a);
}
vec4 filtered(vec4 value) {
 if(value.a==0.0) return value;
 vec3 rgb=value.rgb/value.a;
 for(int i=0;i<filterCount;i++) rgb=clamp(filterSteps[i]*rgb,0.0,1.0);
 return vec4(rgb*value.a,value.a);
}
void main() {
 int operation=selected.x&7;
 vec4 value;
 if(operation==${OPERATION.fill}) value=vec4(tint.rgb,1);
 else {
  vec4 original=pageTexel(selected.y,texCoord);
  value=original;
  if(operation!=${OPERATION.plain}) {
   vec4 ground=operation==${OPERATION.ground} ? groundLight() : vec4(tint.rgb,1);
   // Canvas multiplies the straight-alpha light, then restores source coverage. Standing art is tinted on black, so its shadows stay dark.
   vec3 empty=operation==${OPERATION.ground} ? vec3(1.0-original.a) : vec3(0.0);
   value.rgb=floor(byteRound(ground.rgb*(original.rgb+empty)+original.rgb*(1.0-ground.a))*255.0*original.a)/255.0;
   if(ground.a==0.0) value.a=byteRound(vec3(original.a*original.a)).r;
   if(operation==${OPERATION.emission}) { value.rgb=byteRound(original.rgb+value.rgb*(1.0-original.a)); value.a=original.a+original.a*(1.0-original.a); }
  }
 }
 if((selected.x&${FILTER_FLAG})!=0) value=filtered(value);
 if((selected.x&${CUTAWAY_FLAG})!=0) value=dissolve(value);
 outputColor=floor(value*255.0*floor(tint.a*256.0)/256.0+0.0001)/255.0;
}`;

const UNIFORMS = ['resolution', 'flip', 'filterSteps', 'filterCount', 'cutawayFocus', 'cutawayView', 'cutawayAlpha'] as const;
export type WorldProgram = { readonly program: WebGLProgram } & Readonly<Record<(typeof UNIFORMS)[number], WebGLUniformLocation>>;

export function createWorldProgram(gl: WebGL2RenderingContext): WorldProgram {
  const program = requireWebGL(gl.createProgram(), 'webgl_program_unavailable');
  const shaders: WebGLShader[] = [];
  let result: WorldProgram | undefined, failure: unknown, failed = false;
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, WORLD_VERTEX_SHADER], [gl.FRAGMENT_SHADER, WORLD_FRAGMENT_SHADER]] as const) {
      const shader = requireWebGL(gl.createShader(type), 'webgl_shader_unavailable'); shaders.push(shader);
      gl.shaderSource(shader, source); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new WebGLWorldPassError(`webgl_shader_compile:${gl.getShaderInfoLog(shader) ?? ''}`);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new WebGLWorldPassError(`webgl_shader_link:${gl.getProgramInfoLog(program) ?? ''}`);
    gl.useProgram(program);
    gl.uniform1iv(requireWebGL(gl.getUniformLocation(program, 'pages'), 'webgl_pages_uniform'),
      Array.from({ length: PAGE_UNITS }, (_, unit) => unit));
    gl.uniform1iv(requireWebGL(gl.getUniformLocation(program, 'lights'), 'webgl_lights_uniform'),
      Array.from({ length: LIGHT_UNITS }, (_, unit) => PAGE_UNITS + unit));
    result = { program, ...Object.fromEntries(UNIFORMS.map((name) =>
      [name, requireWebGL(gl.getUniformLocation(program, name), `webgl_uniform:${name}`)])) } as WorldProgram;
  } catch (error) { failed = true; failure = error; }
  const errors = collectWebGLCleanup(shaders.flatMap((shader) => [() => gl.detachShader(program, shader), () => gl.deleteShader(shader)]));
  if (failed || errors.length) {
    errors.push(...collectWebGLCleanup([() => gl.deleteProgram(program)]));
    if (failed && !errors.length) throw failure;
    throw new AggregateError(failed ? [failure, ...errors] : errors, 'webgl_shader_cleanup_failed', { cause: failure });
  }
  return result!;
}
