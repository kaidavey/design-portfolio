import {
  BackSide,
  CylinderGeometry,
  DataTexture,
  DirectionalLight,
  DoubleSide,
  FogExp2,
  Group,
  HemisphereLight,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshDepthMaterial,
  MeshStandardMaterial,
  BasicShadowMap,
  NeutralToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  RedFormat,
  RGBADepthPacking,
  Scene,
  UnsignedByteType,
  Vector3,
  WebGLRenderer,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { pitchFor, verticalFov } from '../../../lib/sky/framing.js'
import { createLeafGeometry } from './leafGeometry.js'
import { treeLighting } from './lighting.js'
import {
  createUniforms,
  patchBark,
  patchBarkDepth,
  patchFallen,
  patchGround,
  patchLeaf,
  patchLeafDepth,
  patchTreeline,
} from './shaders.js'

/** Quality tiers: share of leaves drawn, shadow map size, pixel-ratio cap. */
export const TREE_QUALITY = {
  low: { leafShare: 0.5, shadowMapSize: 1024, maxPixelRatio: 1, antialias: false },
  medium: { leafShare: 1, shadowMapSize: 2048, maxPixelRatio: 1.5, antialias: true },
  high: { leafShare: 1, shadowMapSize: 4096, maxPixelRatio: 2, antialias: true },
}

/** A low, crouched camera: the tree towers, and its base stays in frame. */
const EYE_HEIGHT = 1.1
const DEG = Math.PI / 180
/** Where the trunk's base and the trunk sit on screen (normalised device coordinates). */
const FRAME = {
  landscape: { base: -0.74, x: -0.5 },
  portrait: { base: -0.7, x: -0.6 },
}
const FALLEN_MAX = 16000
const TREELINE_RADIUS = 700

/**
 * The hero's ginkgo, drawn live in three.js over the sky layers: a model
 * grown in Blender (tools/ginkgo), lit by the real sun for the visitor's
 * place and time, its shadow on the ground, changing with the season and
 * moving in the wind.
 *
 *   const engine = new TreeEngine(canvas, { quality })
 *   await engine.ready
 *   engine.setView({ facing, sun }); engine.setSky(sky); engine.setSeason(season)
 *   engine.render(time)
 */
export class TreeEngine {
  constructor(canvas, { quality = 'medium', url = '/tree/ginkgo.glb' } = {}) {
    this.canvas = canvas
    this.quality = TREE_QUALITY[quality] ?? TREE_QUALITY.medium
    const renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: this.quality.antialias,
      powerPreference: 'high-performance',
    })
    if (!renderer.capabilities.isWebGL2) throw new Error('WebGL 2 is required')
    renderer.setClearColor(0x000000, 0)
    // Neutral keeps colours true and bright, like a product render.
    renderer.toneMapping = NeutralToneMapping
    renderer.shadowMap.enabled = true
    // Basic gives the raw depth map, which the soft-shadow patch filters itself.
    renderer.shadowMap.type = BasicShadowMap
    this.renderer = renderer

    this.scene = new Scene()
    this.scene.fog = new FogExp2(0xffffff, 1e-4)
    this.camera = new PerspectiveCamera(55, 1, 0.5, 8000)
    this.uniforms = createUniforms()
    this.tree = new Group()
    this.scene.add(this.tree)

    this.sky = new HemisphereLight()
    this.sun = new DirectionalLight()
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(this.quality.shadowMapSize, this.quality.shadowMapSize)
    this.sun.shadow.bias = -0.0003
    this.sun.shadow.normalBias = 0.03
    this.scene.add(this.sky, this.sun, this.sun.target)

    this.disposables = []
    this.ready = this.load(url)
  }

  async load(url) {
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url)
    gltf.scene.updateMatrixWorld(true)
    const part = (name) => {
      const object = gltf.scene.getObjectByName(name)
      if (!object?.isMesh) throw new Error(`ginkgo.glb has no mesh "${name}"`)
      return object
    }
    this.addBark(part('Bark'))
    const anchors = readAnchors(part('LeafAnchors'))
    this.addLeaves(anchors)
    const ground = readGroundAO(part('GroundAO'))
    this.addGround(ground)
    this.addTreeline()
    this.addFallen(anchors, ground)

    // Fit the shadow camera around the crown.
    const top = Math.max(...anchors.map((a) => a.position.y))
    this.treeHeight = top
    const radius = Math.max(9, top * 0.75)
    Object.assign(this.sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 1, far: 800 })
    this.sun.shadow.camera.updateProjectionMatrix()
    this.uniforms.uShadowDepthRange.value = 799
    this.uniforms.uShadowTexelWorld.value = (2 * radius) / this.quality.shadowMapSize
    this.resize()
    this.apply()
  }

  addBark(source) {
    const material = new MeshStandardMaterial({ roughness: 0.92 })
    patchBark(material, this.uniforms)
    const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking })
    patchBarkDepth(depth, this.uniforms)
    const bark = new Mesh(source.geometry, material)
    bark.matrixAutoUpdate = false
    bark.matrix.copy(source.matrixWorld)
    bark.customDepthMaterial = depth
    bark.castShadow = true
    bark.receiveShadow = true
    bark.frustumCulled = false
    this.tree.add(bark)
    this.disposables.push(source.geometry, material, depth)
  }

  addLeaves(anchors) {
    const { leafShare } = this.quality
    // On low quality, draw a fixed subset of leaves, a little larger.
    const kept = leafShare < 1 ? anchors.filter((a) => fract(a.data[3] * 29.31) < leafShare) : anchors
    const grow = 1 / Math.sqrt(leafShare)

    // Real fan-shaped geometry rather than a cut-out card: clean edges at any
    // size, and its shadow keeps the shape.
    const geometry = createLeafGeometry({ segments: this.quality.leafShare < 1 ? 8 : 14 })

    const material = new MeshStandardMaterial({ side: DoubleSide, roughness: 0.7 })
    material.shadowSide = DoubleSide
    patchLeaf(material, this.uniforms)
    const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: DoubleSide })
    patchLeafDepth(depth, this.uniforms)

    const mesh = new InstancedMesh(geometry, material, kept.length)
    const data = new Float32Array(kept.length * 4)
    const matrix = new Matrix4()
    kept.forEach((a, i) => {
      matrix.makeBasis(a.right.clone().multiplyScalar(grow), a.along.clone().multiplyScalar(grow), a.normal.clone().multiplyScalar(a.size * grow))
      matrix.setPosition(a.position)
      mesh.setMatrixAt(i, matrix)
      data.set(a.data, i * 4)
    })
    geometry.setAttribute('aLeaf', new InstancedBufferAttribute(data, 4))
    geometry.setAttribute('aClump', new InstancedBufferAttribute(clumpNormals(kept), 3))
    mesh.customDepthMaterial = depth
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.frustumCulled = false
    this.tree.add(mesh)
    this.disposables.push(geometry, material, depth)
  }

  /** The carpet: leaves scattered under the crown, more of them near the trunk. */
  addFallen(anchors, ground) {
    // About two fallen leaves for each on the tree: the carpet builds up.
    const count = Math.min(FALLEN_MAX, anchors.length * 2)
    const step = anchors.length / count
    const geometry = createLeafGeometry({ segments: 8, cup: 0.02 })
    geometry.rotateX(-Math.PI / 2)
    const material = new MeshStandardMaterial({ roughness: 0.75 })
    patchFallen(material, this.uniforms)
    const mesh = new InstancedMesh(geometry, material, count)
    const data = new Float32Array(count * 4)
    const matrix = new Matrix4()
    const rotation = new Matrix4()
    const random = mulberry32(7)
    for (let i = 0; i < count; i++) {
      const a = anchors[Math.floor(i * step)]
      // Leaves fall from where they grew and drift further from higher up.
      const angle = random() * Math.PI * 2
      const drift = (0.15 + 1.6 * random() ** 1.5) * (0.3 + a.position.y / 12)
      const x = a.position.x + Math.cos(angle) * drift
      const z = a.position.z + Math.sin(angle) * drift
      const size = a.size * (0.9 + 0.2 * random())
      matrix.makeScale(size, size, size)
      rotation.makeRotationY(random() * Math.PI * 2)
      matrix.premultiply(rotation)
      rotation.makeRotationX((random() - 0.5) * 0.5)
      matrix.premultiply(rotation)
      matrix.setPosition(x, 0.004 + 0.006 * random(), z)
      mesh.setMatrixAt(i, matrix)
      data.set([ground.sample(x, z), 0, 0, random()], i * 4)
    }
    geometry.setAttribute('aLeaf', new InstancedBufferAttribute(data, 4))
    mesh.receiveShadow = true
    mesh.frustumCulled = false
    this.tree.add(mesh)
    this.disposables.push(geometry, material)
  }

  addGround(ground) {
    const geometry = new PlaneGeometry(12000, 12000)
    geometry.rotateX(-Math.PI / 2)
    const material = new MeshStandardMaterial({
      roughness: 0.95,
      transparent: true,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 4,
    })
    patchGround(material, this.uniforms, { aoTexture: ground.texture, aoSize: ground.size })
    const mesh = new Mesh(geometry, material)
    mesh.receiveShadow = true
    mesh.renderOrder = -1
    this.scene.add(mesh)
    this.disposables.push(geometry, material, ground.texture)
  }

  /**
   * A band of distant trees, a few hundred metres off, softened by haze:
   * an endless flat lawn would meet the sky in a hard line.
   */
  addTreeline() {
    const geometry = new CylinderGeometry(TREELINE_RADIUS, TREELINE_RADIUS, 40, 256, 1, true)
    geometry.translate(0, 20, 0)
    const material = new MeshBasicMaterial({ transparent: true, side: BackSide, depthWrite: false })
    patchTreeline(material, this.uniforms)
    const mesh = new Mesh(geometry, material)
    mesh.renderOrder = -2
    mesh.frustumCulled = false
    this.scene.add(mesh)
    this.disposables.push(geometry, material)
  }

  resize() {
    const { canvas, renderer, camera } = this
    const width = canvas.clientWidth || window.innerWidth
    const height = canvas.clientHeight || window.innerHeight
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio))
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.fov = verticalFov(camera.aspect)
    camera.position.set(0, EYE_HEIGHT, 0)
    camera.rotation.set(pitchFor(camera.fov) * DEG, 0, 0)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    if (this.treeHeight) this.place()
  }

  /** Stands the tree so its base lands on its mark; the crown follows. */
  place() {
    const { camera } = this
    const frame = camera.aspect < 1 ? FRAME.portrait : FRAME.landscape
    const point = new Vector3()
    let near = 4
    let far = 200
    for (let i = 0; i < 30; i++) {
      const d = (near + far) / 2
      // Further away, the base rises toward the horizon.
      const y = point.set(0, 0, -d).project(camera).y
      if (y < frame.base) near = d
      else far = d
    }
    const distance = (near + far) / 2
    const halfWidth = Math.tan((camera.fov / 2) * DEG) * camera.aspect
    this.tree.position.set(frame.x * halfWidth * distance, 0, -distance)
    this.tree.updateMatrixWorld(true)
    this.uniforms.uTreeOrigin.value = this.tree.position.toArray()
    this.apply()
  }

  setView({ facing, sun }) {
    this.view = { facing, sun }
    this.apply()
  }

  setSky(sky) {
    this.skyState = sky
    this.apply()
  }

  setSeason({ foliage, fresh, gold, fallen }) {
    const u = this.uniforms
    u.uFoliage.value = foliage
    u.uFresh.value = fresh
    u.uGold.value = gold
    u.uFallen.value = fallen
  }

  /** Lights the scene from the current sun, sky and view. */
  apply() {
    if (!this.view || !this.skyState) return
    const light = treeLighting({ ...this.view, sky: this.skyState })
    this.lighting = light
    const { sun, sky, uniforms } = this
    const center = new Vector3(0, (this.treeHeight ?? 10) * 0.5, 0).add(this.tree.position)
    sun.target.position.copy(center)
    sun.position.set(...light.sunDirection).multiplyScalar(400).add(center)
    sun.color.setRGB(...light.sunColor)
    sun.intensity = light.sunIntensity
    sun.visible = light.sunIntensity > 1e-3
    sun.shadow.intensity = light.shadowIntensity
    uniforms.uSunSize.value = light.sunSize
    sky.color.setRGB(...light.skyColor)
    sky.groundColor.setRGB(...light.groundColor)
    sky.intensity = light.ambientIntensity
    this.scene.fog.color.setRGB(...light.fogColor)
    this.scene.fog.density = light.fogDensity
    this.renderer.toneMappingExposure = light.exposure
    uniforms.uWind.value = light.windStrength
    uniforms.uWindDir.value = light.windDirection
    uniforms.uWet.value = light.wetness
    uniforms.uSnow.value = light.snow
    uniforms.uHazeDistance.value = light.hazeDistance
    uniforms.uTreelineColor.value = light.treelineColor
    uniforms.uTreelineHaze.value = light.treelineHaze
  }

  /** Whether frames change over time (wind); if not, render only on change. */
  get animated() {
    return (this.lighting?.windStrength ?? 0) > 0.02
  }

  render(time) {
    this.uniforms.uTime.value = time / 1000
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    for (const item of this.disposables) item.dispose()
    this.renderer.dispose()
  }
}

/**
 * For each leaf, the direction out from the centre of the leaves around it
 * (within CLUMP_RADIUS), tipped a little upward: see CLUMP_NORMAL in shaders.js.
 */
const CLUMP_RADIUS = 1.1
function clumpNormals(anchors) {
  const cell = (v) => Math.floor(v / CLUMP_RADIUS)
  const keyOf = (x, y, z) => `${x},${y},${z}`
  const grid = new Map()
  for (const { position: p } of anchors) {
    const key = keyOf(cell(p.x), cell(p.y), cell(p.z))
    if (!grid.has(key)) grid.set(key, [])
    grid.get(key).push(p)
  }
  const out = new Float32Array(anchors.length * 3)
  const centre = new Vector3()
  const n = new Vector3()
  anchors.forEach(({ position: p }, i) => {
    centre.set(0, 0, 0)
    let count = 0
    const [cx, cy, cz] = [cell(p.x), cell(p.y), cell(p.z)]
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++)
          for (const q of grid.get(keyOf(cx + dx, cy + dy, cz + dz)) ?? []) {
            if (q.distanceToSquared(p) < CLUMP_RADIUS ** 2) {
              centre.add(q)
              count++
            }
          }
    centre.divideScalar(count)
    n.subVectors(p, centre).divideScalar(CLUMP_RADIUS)
    n.y += 0.35
    if (n.lengthSq() < 1e-6) n.set(0, 1, 0)
    n.normalize()
    out.set([n.x, n.y, n.z], i * 3)
  })
  return out
}

/** Leaf anchors (see tools/ginkgo/grow.py) as positions, axes and baked data. */
function readAnchors(mesh) {
  const pos = mesh.geometry.attributes.position
  const color = mesh.geometry.attributes.color
  if (!color) throw new Error('LeafAnchors has no baked data (COLOR_0)')
  const world = mesh.matrixWorld
  const out = []
  const a = new Vector3()
  const b = new Vector3()
  const c = new Vector3()
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i).applyMatrix4(world)
    b.fromBufferAttribute(pos, i + 1).applyMatrix4(world)
    c.fromBufferAttribute(pos, i + 2).applyMatrix4(world)
    const along = b.clone().sub(a)
    const size = along.length()
    const right = c.clone().sub(a)
    const normal = new Vector3().crossVectors(right, along).normalize()
    out.push({
      position: a.clone(),
      along,
      right,
      normal,
      size,
      data: [color.getX(i), color.getY(i), color.getZ(i), color.getW(i)],
    })
  }
  return out
}

/** The baked ground grid as a texture, plus a CPU lookup for the carpet. */
function readGroundAO(mesh) {
  const pos = mesh.geometry.attributes.position
  const color = mesh.geometry.attributes.color
  const world = mesh.matrixWorld
  const p = new Vector3()
  let min = Infinity
  let max = -Infinity
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(world)
    min = Math.min(min, p.x)
    max = Math.max(max, p.x)
  }
  const n = Math.round(Math.sqrt(pos.count))
  const size = max - min
  const pixels = new Uint8Array(n * n).fill(255)
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(world)
    const u = Math.round(((p.x - min) / size) * (n - 1))
    const v = Math.round(((p.z - min) / size) * (n - 1))
    pixels[v * n + u] = Math.round(color.getX(i) * 255)
  }
  const texture = new DataTexture(pixels, n, n, RedFormat, UnsignedByteType)
  texture.magFilter = LinearFilter
  texture.minFilter = LinearFilter
  texture.needsUpdate = true
  const sample = (x, z) => {
    const u = Math.round(((x + size / 2) / size) * (n - 1))
    const v = Math.round(((z + size / 2) / size) * (n - 1))
    return u < 0 || v < 0 || u >= n || v >= n ? 1 : pixels[v * n + u] / 255
  }
  return { texture, size, sample }
}

const fract = (x) => x - Math.floor(x)

/** Small seeded PRNG, so the carpet is the same on every visit. */
function mulberry32(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
