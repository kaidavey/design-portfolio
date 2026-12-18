import {
  Camera,
  GLSL3,
  LinearFilter,
  LinearMipMapLinearFilter,
  Mesh,
  NoColorSpace,
  PlaneGeometry,
  RawShaderMaterial,
  RepeatWrapping,
  RGBAFormat,
  Uniform,
  Vector2,
  Vector4,
  WebGLRenderTarget,
} from 'three'

/**
 * The "local weather" texture the volumetric clouds read: one channel per
 * cloud layer, each a coverage field (0 clear, 1 thick cloud). Generated on
 * the GPU from the measured cover, so the sky has as much cloud as the
 * readings say, in a pattern seeded by the location: every place looks
 * different, and the same place looks the same within a visit.
 *
 * Implements three-clouds' ProceduralTexture interface (size, texture,
 * render, dispose), and re-renders only when its inputs change.
 */

const FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vUv;
layout(location = 0) out vec4 outputColor;

uniform vec4 uStyle;      // 0 cells, 1 sheet, 2 streaks
uniform vec4 uFrequency;  // features per tile
uniform vec4 uCover;      // 0-1 measured cover
uniform vec2 uStreak;     // lattice direction the streaks run
uniform float uSeed;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21) + uSeed);
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

// Value noise that tiles every 'period' cells.
float noise(vec2 p, float period) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(mod(i, period));
  float b = hash(mod(i + vec2(1.0, 0.0), period));
  float c = hash(mod(i + vec2(0.0, 1.0), period));
  float d = hash(mod(i + vec2(1.0, 1.0), period));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p, float period) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += amp * noise(p, period);
    p *= 2.0;
    period *= 2.0;
    amp *= 0.5;
  }
  return sum;
}

// Distance to the nearest of one random point per cell, tiling every 'period'.
float cells(vec2 p, float period) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float nearest = 1.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y));
      vec2 id = mod(i + o, period);
      vec2 point = vec2(hash(id), hash(id + 17.0));
      nearest = min(nearest, length(o + point - f));
    }
  }
  return nearest;
}

// A field whose values are spread roughly evenly over 0-1, so that
// "the top 'cover' of it" covers about 'cover' of the sky.
float field(float style, float freq, vec2 uv) {
  vec2 p = uv * freq;
  float n;
  if (style < 0.5) {
    // Heaps: patches and rows of cloud whose edges noise breaks up. The 3D
    // shape noise carves the individual puffs; this only says where they
    // gather, so it must not draw round cells of its own.
    vec2 w = vec2(fbm(p * 0.5 + 3.1, freq * 0.5), fbm(p * 0.5 + 7.7, freq * 0.5));
    float c = 1.0 - cells(p + (w - 0.5) * 1.6, freq);
    n = fbm(p + (w - 0.5) * 2.0, freq) * 0.75 + c * 0.35 - 0.05;
  } else if (style < 1.5) {
    n = fbm(p, freq);
  } else {
    // Streaks: noise stretched along the wind.
    vec2 d = uStreak;
    vec2 q = vec2(dot(uv, d), dot(uv, vec2(-d.y, d.x)));
    n = fbm(vec2(q.x * freq * 0.25, q.y * freq * 3.0), freq * 0.25);
  }
  return clamp((n - 0.5) * 2.2 + 0.5, 0.0, 1.0);
}

float coverage(float style, float freq, float cover, vec2 uv) {
  if (cover <= 0.0) return 0.0;
  float edge = 1.0 - cover;
  float soft = style > 0.5 ? 0.35 : 0.2;
  return smoothstep(edge - soft * 0.5, edge + soft, field(style, freq, uv)) * min(1.0, 0.35 + cover);
}

void main() {
  outputColor = vec4(
    coverage(uStyle.x, uFrequency.x, uCover.x, vUv),
    coverage(uStyle.y, uFrequency.y, uCover.y, vUv + 0.31),
    coverage(uStyle.z, uFrequency.z, uCover.z, vUv + 0.57),
    coverage(uStyle.w, uFrequency.w, uCover.w, vUv + 0.83)
  );
}
`

const VERTEX = /* glsl */ `
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

export class WeatherField {
  constructor(size = 512) {
    this.size = size
    this.needsRender = true
    this.material = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        uStyle: new Uniform(new Vector4()),
        uFrequency: new Uniform(new Vector4(1, 1, 1, 1)),
        uCover: new Uniform(new Vector4()),
        uStreak: new Uniform(new Vector2(1, 0)),
        uSeed: new Uniform(0),
      },
    })
    this.mesh = new Mesh(new PlaneGeometry(2, 2), this.material)
    this.camera = new Camera()
    this.renderTarget = new WebGLRenderTarget(size, size, { depthBuffer: false, format: RGBAFormat })
    const texture = this.renderTarget.texture
    texture.generateMipmaps = true
    texture.minFilter = LinearMipMapLinearFilter
    texture.magFilter = LinearFilter
    texture.wrapS = RepeatWrapping
    texture.wrapT = RepeatWrapping
    texture.colorSpace = NoColorSpace
  }

  get texture() {
    return this.renderTarget.texture
  }

  /** `fields` is the four { style, frequency, cover } from toVolumetricLayers. */
  update({ fields, streak, seed }) {
    const u = this.material.uniforms
    u.uStyle.value.fromArray(fields.map((f) => f.style))
    u.uFrequency.value.fromArray(fields.map((f) => f.frequency))
    u.uCover.value.fromArray(fields.map((f) => f.cover))
    u.uStreak.value.fromArray(streak)
    u.uSeed.value = seed
    this.needsRender = true
  }

  render(renderer) {
    if (!this.needsRender) return
    this.needsRender = false
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(this.renderTarget)
    renderer.render(this.mesh, this.camera)
    renderer.setRenderTarget(previous)
  }

  dispose() {
    this.renderTarget.dispose()
    this.material.dispose()
    this.mesh.geometry.dispose()
  }
}
