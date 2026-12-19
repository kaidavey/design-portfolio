/**
 * Measures how much of the volumetric sky's weather texture each field style
 * actually covers for a requested cover, and prints the table that
 * src/components/sky/volumetric/layers.js inverts (COVER_CALIBRATION).
 * Re-run after changing the field shader in weatherField.js.
 *
 *   npm run dev          # in one terminal
 *   node scripts/calibrate-weather-field.cjs   # URL=http://localhost:5173 by default
 *
 * Needs Playwright's Chromium. Works with a software GPU.
 */
const { chromium } = require('playwright')
;(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.log('ERR', e.message))
  await page.goto((process.env.URL || 'http://localhost:5173') + '/?sky=flat')
  const result = await page.evaluate(async () => {
    const { WebGLRenderer } = await import('/node_modules/.vite/deps/three.js')
    const { WeatherField } = await import('/src/components/sky/volumetric/weatherField.js')
    const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') })
    const size = 256
    const field = new WeatherField(size)
    const out = {}
    const styles = { cells: 0, sheet: 1, streaks: 2 }
    const freqs = { cells: 14, sheet: 6, streaks: 48 }
    const buf = new Uint8Array(size * size * 4)
    for (const [name, style] of Object.entries(styles)) {
      out[name] = []
      for (const cover of [0.1, 0.25, 0.4, 0.55, 0.7, 0.85, 1]) {
        const f = { style, frequency: freqs[name], cover }
        field.update({ fields: [f, f, f, f], streak: [1, 0], seed: 0.37 })
        field.render(renderer)
        renderer.readRenderTargetPixels(field.renderTarget, 0, 0, size, size, buf)
        let covered = 0
        // A texel counts as cloud when it yields density in the shader (value above ~0.1).
        for (let i = 0; i < size * size; i++) if (buf[i * 4] > 25) covered++
        out[name].push([cover, +(covered / (size * size)).toFixed(2)])
      }
    }
    return out
  })
  console.log(JSON.stringify(result))
  await browser.close()
})()
