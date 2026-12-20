import { BufferGeometry, Float32BufferAttribute } from 'three'

/**
 * A ginkgo leaf as real geometry: a short petiole, then a fan with the notch
 * in its rim that names the species (biloba, "two lobes"). Modelled rather
 * than cut out of a picture, so its edge stays clean at any size: the
 * simplified, toy-like look of the hero.
 *
 * Leaf space: the petiole starts at the origin and the leaf runs up +y to
 * its tip at y = 1; the blade spans about ±0.56 in x and cups toward +z.
 * uv.y is 0 at the blade's base and 1 at the rim, for the shader's gradient.
 */
const PETIOLE = 0.38
const SPREAD = (65 * Math.PI) / 180
const PETIOLE_WIDTH = 0.035

export function createLeafGeometry({ segments = 14, cup = 0.08 } = {}) {
  const radius = 1 - PETIOLE
  const positions = []
  const uvs = []
  const index = []
  const vertex = (x, y, v) => {
    // Cupped across, and curling slightly back toward the tip.
    const across = x / (radius * Math.sin(SPREAD))
    positions.push(x, y, cup * across * across - 0.05 * Math.max(0, y - PETIOLE) ** 2)
    uvs.push(x / 1.2 + 0.5, v)
    return positions.length / 3 - 1
  }

  // Petiole: a thin strip from the spur to the blade.
  const p0 = vertex(-PETIOLE_WIDTH / 2, 0, 0)
  const p1 = vertex(PETIOLE_WIDTH / 2, 0, 0)
  const p2 = vertex(PETIOLE_WIDTH / 2, PETIOLE, 0)
  const p3 = vertex(-PETIOLE_WIDTH / 2, PETIOLE, 0)
  index.push(p0, p1, p2, p0, p2, p3)

  // Blade: a fan from the apex, with an inner ring so the cup bends smoothly.
  const apex = vertex(0, PETIOLE, 0)
  const inner = []
  const rim = []
  for (let i = 0; i <= segments; i++) {
    const t = i / segments
    const a = -SPREAD + 2 * SPREAD * t
    const notch = 1 - 0.2 * Math.exp(-(((t - 0.5) / 0.045) ** 2))
    const r = radius * notch
    inner.push(vertex(Math.sin(a) * r * 0.5, PETIOLE + Math.cos(a) * r * 0.5, 0.5))
    rim.push(vertex(Math.sin(a) * r, PETIOLE + Math.cos(a) * r, 1))
  }
  for (let i = 0; i < segments; i++) {
    index.push(apex, inner[i + 1], inner[i])
    index.push(inner[i], inner[i + 1], rim[i + 1], inner[i], rim[i + 1], rim[i])
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}
