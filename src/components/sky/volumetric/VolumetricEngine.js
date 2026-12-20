import { HalfFloatType, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three'
import { EffectComposer, EffectPass, HueSaturationEffect, RenderPass, ToneMappingEffect, ToneMappingMode } from 'postprocessing'
import { AerialPerspectiveEffect, PrecomputedTexturesGenerator } from '@takram/three-atmosphere'
import { CloudLayer, CloudShape, CloudShapeDetail, CloudsEffect, Turbulence } from '@takram/three-clouds'
import { exposureFor, saturationFor } from './grade.js'
import { createNoiseVolume } from './noiseVolume.js'
import { MIN_FILTER_WIDTH, streakDirection, toVolumetricLayers, windDrift } from './layers.js'
import { pitchFor, verticalFov } from '../../../lib/sky/framing.js'
import { directionAt, groundPosition, upAt } from './view.js'
import { WeatherField } from './weatherField.js'

/** Quality tiers: cloud ray-march preset, internal resolution, and pixel-ratio cap. */
export const QUALITY = {
  low: { preset: 'low', resolutionScale: 0.5, maxPixelRatio: 1 },
  medium: { preset: 'medium', resolutionScale: 0.75, maxPixelRatio: 1.25 },
  high: { preset: 'high', resolutionScale: 1, maxPixelRatio: 1.5 },
}

const EYE_HEIGHT = 2
const ATMOSPHERE_TEXTURES = [
  'irradianceTexture',
  'scatteringTexture',
  'transmittanceTexture',
  'singleMieScatteringTexture',
  'higherOrderScatteringTexture',
]

/** A stable 0–1 seed per ~10 km square, so each place gets its own clouds. */
export function locationSeed(lat, lon) {
  const x = Math.sin(Math.round(lat * 10) * 12.9898 + Math.round(lon * 10) * 78.233) * 43758.5453
  return x - Math.floor(x)
}

/**
 * The physically based sky: precomputed atmospheric scattering (Bruneton)
 * for the sky colour, and ray-marched volumetric clouds placed at the cloud
 * heights in the SkyState, lit by the sun where it really is.
 *
 * Plain three.js with no React: VolumetricSky.jsx owns its lifetime.
 *   const engine = new VolumetricEngine(canvas, { quality: 'medium' })
 *   engine.setView({ lat, lon, facing, sun: { altitude, azimuth } })
 *   engine.setSky(skyState)
 *   await engine.ready; engine.render(time) each frame; engine.dispose()
 *
 * Throws from the constructor if the browser can't run it (no WebGL 2,
 * no float render targets); the caller falls back to the 2D sky.
 */
export class VolumetricEngine {
  constructor(canvas, { quality = 'medium' } = {}) {
    this.canvas = canvas
    this.quality = QUALITY[quality] ?? QUALITY.medium
    this.lastTime = null

    const renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    })
    if (!renderer.capabilities.isWebGL2) throw new Error('WebGL 2 is required')
    if (!renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) {
      renderer.dispose()
      throw new Error('Float render targets are required')
    }
    // The atmosphere outputs physical radiance; exposure (set per sun
    // altitude in applyGrade) brings it into the display range.
    this.renderer = renderer

    this.camera = new PerspectiveCamera(60, 1, 10, 1e6)
    this.scene = new Scene()

    // Generated on the GPU at start instead of downloading ~35 MB of tables.
    this.atmosphere = new PrecomputedTexturesGenerator(renderer)
    this.ready = this.atmosphere.update().then(() => this.applyAtmosphereTextures())

    this.noise = createNoiseVolume()
    this.weather = new WeatherField()

    this.clouds = new CloudsEffect(this.camera)
    this.clouds.qualityPreset = this.quality.preset
    this.clouds.resolutionScale = this.quality.resolutionScale
    this.clouds.localWeatherTexture = this.weather
    this.clouds.shapeTexture = new CloudShape()
    this.clouds.shapeDetailTexture = new CloudShapeDetail()
    this.clouds.turbulenceTexture = new Turbulence()
    this.clouds.stbnTexture = this.noise
    // Coverage is painted into the weather texture from the measured cover;
    // this global factor maps texture values 0–1 onto density. It must not
    // exceed any layer's coverageFilterWidth, or zero coverage would still
    // leave a thin sheet of cloud across the whole sky.
    this.clouds.coverage = MIN_FILTER_WIDTH

    this.aerial = new AerialPerspectiveEffect(this.camera, { sky: true, sun: false, moon: false })
    this.aerial.stbnTexture = this.noise

    this.composer = new EffectComposer(renderer, { frameBufferType: HalfFloatType })
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    this.composer.addPass(new EffectPass(this.camera, this.clouds, this.aerial))
    this.saturation = new HueSaturationEffect()
    this.composer.addPass(new EffectPass(this.camera, new ToneMappingEffect({ mode: ToneMappingMode.AGX }), this.saturation))

    this.position = new Vector3()
    this.applyAtmosphereTextures()
    this.resize()
  }

  applyAtmosphereTextures() {
    for (const key of ATMOSPHERE_TEXTURES) {
      const texture = this.atmosphere.textures?.[key]
      if (texture) {
        this.aerial[key] = texture
        this.clouds[key] = texture
      }
    }
  }

  resize() {
    const { canvas, renderer, camera } = this
    const width = canvas.clientWidth || window.innerWidth
    const height = canvas.clientHeight || window.innerHeight
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio))
    this.composer.setSize(width, height, false)
    camera.aspect = width / height
    camera.fov = verticalFov(camera.aspect)
    camera.updateProjectionMatrix()
    if (this.view) this.setView(this.view)
  }

  /**
   * Where the visitor is, which way the hero faces (framing.viewAzimuth), and
   * where the sun is (altitude may be a fixed one in Light/Dark mode).
   */
  setView({ lat, lon, facing, sun }) {
    this.view = { lat, lon, facing, sun }
    const { camera, position } = this
    groundPosition(lat, lon, EYE_HEIGHT, position)
    camera.position.copy(position)
    camera.up.copy(upAt(position))
    const look = directionAt(position, facing, pitchFor(camera.fov))
    camera.lookAt(position.clone().add(look))
    camera.updateMatrixWorld()

    const sunDirection = directionAt(position, sun.azimuth, sun.altitude)
    this.clouds.sunDirection.copy(sunDirection)
    this.aerial.sunDirection.copy(sunDirection)

    if (this.seedFor !== `${lat.toFixed(1)},${lon.toFixed(1)}` && this.sky) this.setSky(this.sky)
    this.applyGrade()
  }

  /** Exposure and saturation for the sun's height and the sunset forecast (grade.js). */
  applyGrade() {
    if (!this.view || !this.sky) return
    const { altitude } = this.view.sun
    this.renderer.toneMappingExposure = exposureFor(altitude, this.sky)
    this.saturation.saturation = saturationFor(altitude, this.sky)
  }

  /** Lays out the cloud layers and weather field for a SkyState. */
  setSky(sky) {
    this.sky = sky
    const layers = toVolumetricLayers(sky)
    layers.forEach(({ field: _field, ...options }, i) => {
      this.clouds.cloudLayers[i].copy(new CloudLayer(options))
    })

    const lat = this.view?.lat ?? 0
    const lon = this.view?.lon ?? 0
    this.seedFor = `${lat.toFixed(1)},${lon.toFixed(1)}`
    this.weather.update({
      fields: layers.map((l) => l.field),
      streak: streakDirection(sky.wind.aloft.from),
      seed: locationSeed(lat, lon),
    })

    this.clouds.localWeatherVelocity.fromArray(windDrift(sky.wind.surface))
    // Haze thickens the air near the ground, and with it the sunset glow.
    this.clouds.clouds.hazeDensityScale = 1e-5 + sky.haze * 6e-5
    this.applyGrade()
  }

  render(time) {
    const delta = this.lastTime === null ? 0 : (time - this.lastTime) / 1000
    this.lastTime = time
    // The clouds reach the screen through the atmosphere: it composites
    // them (overlay) and darkens the air in their shadow.
    this.aerial.overlay = this.clouds.atmosphereOverlay
    this.aerial.shadow = this.clouds.atmosphereShadow
    this.aerial.shadowLength = this.clouds.atmosphereShadowLength
    this.composer.render(delta)
  }

  dispose() {
    this.clouds.shapeTexture?.dispose?.()
    this.clouds.shapeDetailTexture?.dispose?.()
    this.clouds.turbulenceTexture?.dispose?.()
    this.weather.dispose()
    this.noise.dispose()
    this.clouds.dispose()
    this.aerial.dispose()
    this.atmosphere.dispose()
    this.composer.dispose()
    this.renderer.dispose()
  }
}
