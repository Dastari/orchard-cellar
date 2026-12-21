/** Workgroup edge. 8x8 = 64 invocations fits every WebGPU baseline limit. */
export const RECEIVER_COMPOSE_WORKGROUP = 8;

/** Table layout in the `tables` storage buffer: one packed RGB word each. */
export const RECEIVER_TABLE_SUN = 0;
export const RECEIVER_TABLE_MOON = 256;
export const RECEIVER_TABLE_DIFFUSE_CONTACT = 512;
export const RECEIVER_TABLE_WORDS = 768;

/**
 * Receiver merge, one invocation per receiver texel. It mirrors
 * `mergeReceiverRgb` in receiver-lighting.ts:
 * - no contact: max(diffuse, sunTable[s], moonTable[m], local), from exact
 *   CPU-built tables, so these texels are bit-identical to Canvas;
 * - contact: the diffuse term is table-exact; the sun and moon transmission
 *   products are evaluated in f32 and rounded half up like Math.round, so they
 *   may differ from the double-precision reference by at most one step.
 * Coverage arrives as three byte planes packed four texels per word, exactly
 * as the CPU holds them, so uploads are plain copies.
 */
export const RECEIVER_COMPOSE_WGSL = /* wgsl */ `
struct Params {
  width: u32,
  height: u32,
  pad0: u32,
  pad1: u32,
  sunLight: vec4<f32>,
  moonLight: vec4<f32>,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> sunCoverage: array<u32>;
@group(0) @binding(2) var<storage, read> moonCoverage: array<u32>;
@group(0) @binding(3) var<storage, read> contactCoverage: array<u32>;
@group(0) @binding(4) var<storage, read> localRgba: array<u32>;
@group(0) @binding(5) var<storage, read> tables: array<u32>;
@group(0) @binding(6) var output: texture_storage_2d<rgba8unorm, write>;

fn coverageByte(word: u32, index: u32) -> u32 {
  return (word >> ((index & 3u) * 8u)) & 255u;
}
fn channel(word: u32, c: u32) -> u32 {
  return (word >> (c * 8u)) & 255u;
}
fn roundHalfUp(value: f32) -> u32 {
  return min(255u, u32(floor(max(value, 0.0) + 0.5)));
}

@compute @workgroup_size(${RECEIVER_COMPOSE_WORKGROUP}, ${RECEIVER_COMPOSE_WORKGROUP})
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= params.width || id.y >= params.height) { return; }
  let index = id.y * params.width + id.x;
  let word = index >> 2u;
  let s = coverageByte(sunCoverage[word], index);
  let m = coverageByte(moonCoverage[word], index);
  let c = coverageByte(contactCoverage[word], index);
  let local = localRgba[index];
  let diffuse = tables[${RECEIVER_TABLE_DIFFUSE_CONTACT}u + c];
  var rgb = vec3<u32>(
    max(channel(diffuse, 0u), channel(local, 0u)),
    max(channel(diffuse, 1u), channel(local, 1u)),
    max(channel(diffuse, 2u), channel(local, 2u)));
  if (c == 0u) {
    let sunTerm = tables[${RECEIVER_TABLE_SUN}u + s];
    let moonTerm = tables[${RECEIVER_TABLE_MOON}u + m];
    rgb = max(rgb, vec3<u32>(
      max(channel(sunTerm, 0u), channel(moonTerm, 0u)),
      max(channel(sunTerm, 1u), channel(moonTerm, 1u)),
      max(channel(sunTerm, 2u), channel(moonTerm, 2u))));
  } else {
    let transmission = 1.0 - f32(c) / 255.0 * 0.18;
    let sunWeight = (1.0 - f32(s) / 255.0) * transmission;
    let moonWeight = (1.0 - f32(m) / 255.0) * transmission;
    rgb = max(rgb, vec3<u32>(
      max(roundHalfUp(params.sunLight.x * sunWeight), roundHalfUp(params.moonLight.x * moonWeight)),
      max(roundHalfUp(params.sunLight.y * sunWeight), roundHalfUp(params.moonLight.y * moonWeight)),
      max(roundHalfUp(params.sunLight.z * sunWeight), roundHalfUp(params.moonLight.z * moonWeight))));
  }
  textureStore(output, vec2<i32>(i32(id.x), i32(id.y)), vec4<f32>(vec3<f32>(rgb) / 255.0, 1.0));
}
`;
