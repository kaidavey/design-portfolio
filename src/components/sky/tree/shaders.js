import { ShaderChunk } from 'three'

/**
 * Shader patches for three's standard materials (onBeforeCompile), so the
 * tree keeps three's lighting, shadows and fog and only adds what a tree
 * needs. Every patch reads the same uniforms object, shared across
 * materials, so one update reaches all of them.
 *
 * Baked data arrives per vertex (bark) or per instance (leaves) as
 * (sky visibility, sway weight, branch phase, random); see tools/ginkgo/grow.py.
 */

export function createUniforms() {
  return {
    uTime: { value: 0 },
    uWind: { value: 0 },
    uWindDir: { value: [1, 0] },
    uFoliage: { value: 1 },
    uFresh: { value: 0 },
    uGold: { value: 0 },
    uFallen: { value: 0 },
    uWet: { value: 0 },
    uSnow: { value: 0 },
    uTreeOrigin: { value: [0, 0, 0] },
    uHazeDistance: { value: 400 },
    uTreelineColor: { value: [0.03, 0.04, 0.02] },
    uTreelineHaze: { value: 0.6 },
  }
}

const WIND = /* glsl */ `
uniform float uTime;
uniform float uWind;
uniform vec2 uWindDir;

// Whole branches lean with the gusts; weight is 0 at the trunk's base and
// 1 at the outer twigs, phase keeps neighbouring limbs out of step.
vec3 sway(vec3 p, float weight, float phase) {
  float ph = phase * 6.2832;
  float gust = 0.55 + 0.45 * sin(uTime * 0.31 + ph) * sin(uTime * 0.17 + 1.3);
  float bend = weight * weight * uWind * (0.32 * gust + 0.1 * sin(uTime * 1.7 + ph));
  vec3 off = vec3(uWindDir.x, 0.0, uWindDir.y) * bend;
  off.y -= 0.3 * bend * bend;
  return p + off;
}
`

/** Replaces three's world/view transform with one that sways in the wind. */
function windTransform(weight, phase, flutter = '0.0') {
  const world = /* glsl */ `
    vec4 windWorld = vec4( transformed, 1.0 );
    #ifdef USE_INSTANCING
      windWorld = instanceMatrix * windWorld;
    #endif
    windWorld = modelMatrix * windWorld;
    windWorld.xyz = sway( windWorld.xyz, ${weight}, ${phase} );
    windWorld.xyz += vec3( uWindDir.x, 0.6, uWindDir.y ) * ${flutter};
  `
  return {
    project: /* glsl */ `
      ${world}
      vec4 mvPosition = viewMatrix * windWorld;
      gl_Position = projectionMatrix * mvPosition;
    `,
    worldpos: /* glsl */ `
      #if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
        vec4 worldPosition = windWorld;
      #endif
    `,
  }
}

const LEAF_VERTEX_HEAD = /* glsl */ `
attribute vec4 aLeaf;
uniform float uFoliage;
varying vec4 vLeaf;
${WIND}
`

// Leaves past their time (random above the foliage share) collapse away,
// so they drop one by one rather than fading.
const LEAF_BEGIN = /* glsl */ `
  vLeaf = aLeaf;
  vec3 transformed = aLeaf.w > uFoliage ? vec3( 0.0 ) : vec3( position );
`

const LEAF_FLUTTER = 'uWind * 0.025 * position.y * sin( uTime * 7.0 + aLeaf.w * 40.0 )'

const LEAF_COLOR = /* glsl */ `
uniform float uFresh;
uniform float uGold;
varying vec4 vLeaf;

vec3 leafColor( vec4 leaf ) {
  float r = fract( leaf.w * 7.31 );
  float r2 = fract( leaf.w * 13.7 );
  vec3 summer = mix( vec3( 0.13, 0.27, 0.04 ), vec3( 0.19, 0.34, 0.05 ), r2 );
  vec3 fresh = vec3( 0.32, 0.52, 0.08 );
  vec3 gold = mix( vec3( 0.92, 0.6, 0.02 ), vec3( 1.0, 0.76, 0.08 ), r2 );
  // Sunlit outer leaves turn first.
  float turn = smoothstep( r * 0.55 + 0.25 * ( 1.0 - leaf.x ), r * 0.55 + 0.25 * ( 1.0 - leaf.x ) + 0.35, uGold );
  vec3 c = mix( summer, fresh, uFresh );
  return mix( c, gold, turn );
}
`

// Light through the leaf: sunlight striking its far side shows through,
// warmed by the blade. Uses the shadowed light, so inner leaves stay dark.
const TRANSLUCENCY = /* glsl */ `
  reflectedLight.directDiffuse += diffuseColor.rgb * vec3( 1.1, 1.0, 0.65 ) * directLight.color
    * 1.4 * pow( max( 0.0, -dot( geometryNormal, directLight.direction ) ), 0.7 );
`

function bakedOcclusion(source) {
  return /* glsl */ `
    float ambientOcclusion = mix( 0.4, 1.0, ${source} );
    reflectedLight.indirectDiffuse *= ambientOcclusion;
    reflectedLight.indirectSpecular *= ambientOcclusion;
  `
}

export function patchLeaf(material, uniforms) {
  const wind = windTransform('aLeaf.y', 'aLeaf.z', LEAF_FLUTTER)
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${LEAF_VERTEX_HEAD}`)
      .replace('#include <begin_vertex>', LEAF_BEGIN)
      .replace('#include <project_vertex>', wind.project)
      .replace('#include <worldpos_vertex>', wind.worldpos)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${LEAF_COLOR}`)
      .replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb *= leafColor( vLeaf );')
      .replace('#include <aomap_fragment>', bakedOcclusion('vLeaf.x'))
      .replace(
        '#include <lights_fragment_begin>',
        ShaderChunk.lights_fragment_begin.replaceAll('RE_Direct( directLight,', `${TRANSLUCENCY}\n RE_Direct( directLight,`),
      )
  }
  material.customProgramCacheKey = () => 'ginkgo-leaf'
}

/** The leaves' shadow caster: same sway and drop, cut out by the leaf's alpha. */
export function patchLeafDepth(material, uniforms) {
  const wind = windTransform('aLeaf.y', 'aLeaf.z', LEAF_FLUTTER)
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${LEAF_VERTEX_HEAD}`)
      .replace('#include <begin_vertex>', LEAF_BEGIN)
      .replace('#include <project_vertex>', wind.project)
  }
  material.customProgramCacheKey = () => 'ginkgo-leaf-depth'
}

/** Fallen leaves: still, flat, shown as the carpet builds up. */
export function patchFallen(material, uniforms) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aLeaf;\nuniform float uFallen;\nvarying vec4 vLeaf;')
      .replace(
        '#include <begin_vertex>',
        'vLeaf = aLeaf;\n  vec3 transformed = aLeaf.w > uFallen ? vec3( 0.0 ) : vec3( position );',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWet;
varying vec4 vLeaf;
vec3 fallenColor( vec4 leaf ) {
  float r = fract( leaf.w * 13.7 );
  vec3 gold = mix( vec3( 0.78, 0.48, 0.015 ), vec3( 0.95, 0.66, 0.05 ), r );
  // A few have already browned.
  return mix( gold, vec3( 0.32, 0.2, 0.06 ), step( 0.86, fract( leaf.w * 5.3 ) ) );
}`,
      )
      .replace(
        '#include <map_fragment>',
        '#include <map_fragment>\n  diffuseColor.rgb *= fallenColor( vLeaf ) * ( 1.0 - 0.45 * uWet );',
      )
      .replace('#include <aomap_fragment>', bakedOcclusion('vLeaf.x'))
  }
  material.customProgramCacheKey = () => 'ginkgo-fallen'
}

const BARK = /* glsl */ `
uniform float uWet;
uniform float uSnow;
varying vec4 vBark;
varying vec3 vBarkNormal;
float barkHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float barkNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( barkHash( i ), barkHash( i + vec2( 1, 0 ) ), f.x ), mix( barkHash( i + vec2( 0, 1 ) ), barkHash( i + vec2( 1, 1 ) ), f.x ), f.y );
}
`

export function patchBark(material, uniforms) {
  const wind = windTransform('color.y', 'color.z')
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nattribute vec4 color;\nvarying vec4 vBark;\nvarying vec3 vBarkNormal;\nvarying vec2 vBarkUv;\n${WIND}`,
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vBark = color;\n  vBarkUv = uv;\n  vBarkNormal = normalize( transpose( inverse( mat3( modelMatrix ) ) ) * normal );')
      .replace('#include <project_vertex>', wind.project)
      .replace('#include <worldpos_vertex>', wind.worldpos)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${BARK}\nvarying vec2 vBarkUv;`)
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
  // Ginkgo bark: grey-brown, in long, shallow, corky furrows.
  float furrow = barkNoise( vec2( vBarkUv.x * 7.0, vBarkUv.y * 1.2 ) ) * 0.65 + barkNoise( vBarkUv * vec2( 19.0, 5.0 ) ) * 0.35;
  diffuseColor.rgb = mix( vec3( 0.07, 0.06, 0.05 ), vec3( 0.26, 0.235, 0.205 ), smoothstep( 0.25, 0.75, furrow ) );
  diffuseColor.rgb *= 1.0 - 0.55 * uWet;
  float snowCover = uSnow * smoothstep( 0.25, 0.7, vBarkNormal.y );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.85 ), snowCover );`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\n  roughnessFactor = mix( roughnessFactor, 0.35, uWet );',
      )
      .replace('#include <aomap_fragment>', bakedOcclusion('vBark.x'))
  }
  material.customProgramCacheKey = () => 'ginkgo-bark'
}

export function patchBarkDepth(material, uniforms) {
  const wind = windTransform('color.y', 'color.z')
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 color;\n${WIND}`)
      .replace('#include <project_vertex>', wind.project)
  }
  material.customProgramCacheKey = () => 'ginkgo-bark-depth'
}

/**
 * The ground: grass, darkened under the canopy by the baked sky visibility
 * (uGroundAO over the baked square), wet or snowy with the weather, and
 * fading out toward the horizon so the sky layer's own horizon shows.
 */
export function patchGround(material, uniforms, { aoTexture, aoSize }) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, {
      uGroundAO: { value: aoTexture },
      uAOSize: { value: aoSize },
    })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vGround = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${BARK}
uniform sampler2D uGroundAO;
uniform float uAOSize;
uniform vec3 uTreeOrigin;
uniform float uHazeDistance;
varying vec3 vGround;`,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
  vec2 gp = vGround.xz;
  float dist = length( gp - cameraPosition.xz );
  float detail = 1.0 - smoothstep( 40.0, 160.0, dist );
  float n = barkNoise( gp * 0.35 ) * 0.6 + barkNoise( gp * 2.3 ) * 0.4 * detail;
  diffuseColor.rgb = mix( vec3( 0.05, 0.07, 0.025 ), vec3( 0.1, 0.13, 0.045 ), n );
  diffuseColor.rgb *= 1.0 - 0.5 * uWet;
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.8, 0.82, 0.85 ), uSnow * smoothstep( 0.2, 0.6, n + uSnow * 0.5 ) );
  // Toward the horizon the ground thins into haze and then gives way to
  // the sky layer, so the two meet softly.
  diffuseColor.a *= 1.0 - smoothstep( 0.35, 1.0, 1.0 - exp( -dist / uHazeDistance ) );`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\n  roughnessFactor = mix( roughnessFactor, 0.3, uWet );',
      )
      .replace(
        '#include <aomap_fragment>',
        /* glsl */ `
  vec2 aoUv = ( gp - uTreeOrigin.xz ) / uAOSize + 0.5;
  float baked = all( greaterThan( aoUv, vec2( 0.0 ) ) ) && all( lessThan( aoUv, vec2( 1.0 ) ) ) ? texture2D( uGroundAO, aoUv ).r : 1.0;
  ${bakedOcclusion('baked')}`,
      )
  }
  material.customProgramCacheKey = () => 'ginkgo-ground'
}

/**
 * The distant treeline: an irregular crown profile cut from a ring, in the
 * horizon haze (fog), softer at the top edge.
 */
export function patchTreeline(material, uniforms) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRing;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vRing = position;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${BARK}
uniform vec3 uTreelineColor;
uniform float uTreelineHaze;
varying vec3 vRing;`,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
  float around = atan( vRing.z, vRing.x ) * 60.0;
  float crowns = barkNoise( vec2( around, 0.0 ) ) * 0.55 + barkNoise( vec2( around * 3.1, 7.0 ) ) * 0.3 + barkNoise( vec2( around * 9.0, 3.0 ) ) * 0.15;
  // Mostly low hedges and canopies, with the odd taller stand.
  float height = 4.0 + 14.0 * crowns * crowns + 10.0 * smoothstep( 0.75, 0.95, barkNoise( vec2( around * 0.21, 1.0 ) ) );
  float body = 1.0 - smoothstep( height - 2.5, height, vRing.y );
  diffuseColor = vec4( mix( uTreelineColor, fogColor, uTreelineHaze ), body * ( 1.0 - 0.5 * smoothstep( 0.0, height, vRing.y ) * uTreelineHaze ) );`,
      )
  }
  material.fog = true
  material.customProgramCacheKey = () => 'ginkgo-treeline'
}
