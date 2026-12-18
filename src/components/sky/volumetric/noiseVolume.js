import { Data3DTexture, NearestFilter, RedFormat, RepeatWrapping, UnsignedByteType } from 'three'

/**
 * A stand-in for the spatiotemporal blue noise (STBN) volume the clouds and
 * atmosphere jitter their ray marching with. The original is a 1 MB download
 * from a third-party host; this generates the same shape of data (128×128×64,
 * one byte per texel) in a few milliseconds instead.
 *
 * Each slice is interleaved gradient noise — the low-discrepancy pattern
 * made for temporal anti-aliasing — shifted by the golden ratio from slice
 * to slice, so consecutive frames sample different offsets.
 */

export const NOISE_SIZE = { width: 128, height: 128, depth: 64 }
const GOLDEN = 0.6180339887

export function createNoiseVolume() {
  const { width, height, depth } = NOISE_SIZE
  const data = new Uint8Array(width * height * depth)
  let i = 0
  for (let z = 0; z < depth; z++) {
    const shift = z * GOLDEN
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const ign = (52.9829189 * ((0.06711056 * x + 0.00583715 * y) % 1)) % 1
        data[i++] = Math.floor(((ign + shift) % 1) * 256)
      }
    }
  }

  const texture = new Data3DTexture(data, width, height, depth)
  texture.format = RedFormat
  texture.type = UnsignedByteType
  texture.minFilter = NearestFilter
  texture.magFilter = NearestFilter
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.wrapR = RepeatWrapping
  texture.needsUpdate = true
  return texture
}
