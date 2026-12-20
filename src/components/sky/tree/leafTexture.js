import { CanvasTexture, LinearMipmapLinearFilter, SRGBColorSpace } from 'three'

/**
 * A ginkgo leaf drawn in grey on a transparent card; the shader tints it by
 * season. Placeholder until scans of real leaves replace it (TREE.md).
 *
 * The card is LEAF_WIDTH wide and 1 long, petiole at the bottom: the
 * petiole runs to 38% of the length, then the blade fans out ±65° to the
 * tip, with the notch in the middle of its outer edge that names the
 * species (biloba, "two lobes").
 */
export const LEAF_WIDTH = 1.2
const PETIOLE = 0.38
const SPREAD = (65 * Math.PI) / 180

export function createLeafTexture(size = 256) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(size * LEAF_WIDTH)
  canvas.height = size
  const ctx = canvas.getContext('2d')
  // Card space (x -0.6..0.6, y 0 petiole base .. 1 tip) to pixels.
  const px = (x, y) => [(x / LEAF_WIDTH + 0.5) * canvas.width, (1 - y) * canvas.height]
  const apex = [0, PETIOLE]
  const radius = 1 - PETIOLE

  // Blade outline: a fan with a wavy rim and a notch at the centre.
  ctx.beginPath()
  ctx.moveTo(...px(...apex))
  const steps = 64
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const a = -SPREAD + 2 * SPREAD * t
    const notch = 1 - 0.22 * Math.exp(-(((t - 0.5) / 0.035) ** 2))
    const wave = 1 + 0.025 * Math.sin(t * 38) + 0.015 * Math.sin(t * 91)
    const r = radius * notch * wave
    ctx.lineTo(...px(apex[0] + Math.sin(a) * r, apex[1] + Math.cos(a) * r))
  }
  ctx.closePath()
  const shade = ctx.createRadialGradient(...px(...apex), 0, ...px(...apex), radius * canvas.height)
  shade.addColorStop(0, '#9a9a9a')
  shade.addColorStop(0.55, '#d8d8d8')
  shade.addColorStop(1, '#c4c4c4')
  ctx.fillStyle = shade
  ctx.fill()

  // Fine veins that fork as they fan out (ginkgo's dichotomous venation).
  ctx.save()
  ctx.clip()
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'
  ctx.lineWidth = Math.max(1, size / 220)
  for (let i = 0; i < 46; i++) {
    const a = -SPREAD + (2 * SPREAD * (i + 0.5)) / 46
    ctx.beginPath()
    ctx.moveTo(...px(apex[0] + Math.sin(a) * 0.04, apex[1] + Math.cos(a) * 0.04))
    ctx.lineTo(...px(apex[0] + Math.sin(a) * radius, apex[1] + Math.cos(a) * radius))
    ctx.stroke()
  }
  ctx.restore()

  // Petiole.
  ctx.strokeStyle = '#8a8a8a'
  ctx.lineWidth = Math.max(1.5, size / 90)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(...px(0, 0.01))
  ctx.quadraticCurveTo(...px(0.02, PETIOLE * 0.5), ...px(...apex))
  ctx.stroke()

  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.minFilter = LinearMipmapLinearFilter
  texture.anisotropy = 4
  return texture
}
