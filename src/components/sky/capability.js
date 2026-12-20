/**
 * Which sky to draw on this device: the volumetric one, or the 2D one.
 *
 * Volumetric needs WebGL 2 with float render targets and a real GPU, and
 * costs battery, so it is skipped when the visitor asks to save data or
 * reduce motion, on low-memory devices, and after it has already proved too
 * slow here this session. `?sky=flat` or `?sky=volumetric` forces either
 * (`&quality=high` picks a quality tier, `&still` renders one settled frame).
 */

const FALLBACK_KEY = 'sky:flat'
const SOFTWARE_GPU = /swiftshader|llvmpipe|software|basic render/i

function forced() {
  const value = new URLSearchParams(window.location.search).get('sky')
  return value === 'flat' || value === 'volumetric' ? value : null
}

function gpuInfo() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    if (!gl) return null
    const floats = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')
    const debug = gl.getExtension('WEBGL_debug_renderer_info')
    const name = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : ''
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return { floats: Boolean(floats), name: String(name) }
  } catch {
    return null
  }
}

const media = (query) => window.matchMedia?.(query).matches ?? false

/**
 * { renderer: 'volumetric' | 'flat', quality: 'low' | 'medium' | 'high', forced }
 * A forced choice (from the address bar) is kept even if it runs slowly.
 */
export function chooseRenderer() {
  if (typeof window === 'undefined') return { renderer: 'flat' }
  const phone = media('(pointer: coarse)') || Math.min(window.screen?.width ?? 1e4, window.screen?.height ?? 1e4) < 700
  const asked = new URLSearchParams(window.location.search).get('quality')
  const quality = ['low', 'medium', 'high'].includes(asked) ? asked : phone ? 'low' : 'medium'

  const params = new URLSearchParams(window.location.search)
  const force = forced()
  if (force) return { renderer: force, quality, forced: true, still: params.has('still') }

  let remembered = false
  try {
    remembered = sessionStorage.getItem(FALLBACK_KEY) === '1'
  } catch {
    // Storage blocked: just try again.
  }
  const saveData = navigator.connection?.saveData === true
  const lowMemory = Number.isFinite(navigator.deviceMemory) && navigator.deviceMemory < 4
  if (remembered || saveData || lowMemory || media('(prefers-reduced-motion: reduce)')) return { renderer: 'flat' }

  const gpu = gpuInfo()
  if (!gpu?.floats || SOFTWARE_GPU.test(gpu.name)) return { renderer: 'flat' }
  return { renderer: 'volumetric', quality }
}

/** Remembers, for this session, that the volumetric sky didn't work out here. */
export function rememberFallback() {
  try {
    sessionStorage.setItem(FALLBACK_KEY, '1')
  } catch {
    // Storage blocked: we'll find out again next load.
  }
}

/**
 * Whether a sky suits the volumetric renderer. Rain, snow, lightning and fog
 * are drawn by the 2D layer, so those skies stay 2D on every device.
 */
export function suitsVolumetric(sky) {
  return sky.precipitation.type === 'none' && sky.storm < 0.5 && sky.fog < 0.5
}

/**
 * Quality tier for the tree, or null to leave it out. It needs WebGL 2 but
 * no float targets, so it also runs over the 2D sky; it is left out to save
 * data, and on low-memory devices it draws half its leaves. `?tree=off`
 * hides it and `?tree=low|medium|high` forces a tier.
 */
export function treeQuality(skyQuality = 'medium') {
  if (typeof window === 'undefined') return null
  const asked = new URLSearchParams(window.location.search).get('tree')
  if (asked === 'off') return null
  if (['low', 'medium', 'high'].includes(asked)) return asked
  if (navigator.connection?.saveData === true) return null
  if (!gpuInfo()) return null
  const lowMemory = Number.isFinite(navigator.deviceMemory) && navigator.deviceMemory < 4
  return lowMemory ? 'low' : skyQuality
}
