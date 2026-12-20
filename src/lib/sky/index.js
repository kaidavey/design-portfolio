/**
 * The sky simulator's model: pure functions, no I/O, shared by the server
 * (api/sky.js) and the browser.
 */
export { sunPosition, sunAltitude, moonPhase, sunDay, localMidnight, tzOffsetMinutes, skyPhaseName } from './sun.js'
export { skyAt, DARK_BELOW, FIXED_ALTITUDE } from './palette.js'
export { CLEAR_SKY, CLOUD_KINDS, MAX_LAYERS, sanitizeSkyState, bandCover, totalCover } from './state.js'
export { composeSky } from './compose.js'
export { presetSky, PRESET_NAMES } from './presets.js'
export { describeSky } from './describe.js'
export { ginkgoSeason, dayOfYear } from './season.js'
