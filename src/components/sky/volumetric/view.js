import { Vector3 } from 'three'
import { Ellipsoid, Geodetic, radians } from '@takram/three-geospatial'

/**
 * Where the camera stands and looks, in the earth-centred (ECEF) frame the
 * atmosphere is modelled in.
 */

const ellipsoid = Ellipsoid.WGS84

/** The visitor's spot on the ground, `height` metres up. */
export function groundPosition(lat, lon, height, target = new Vector3()) {
  return new Geodetic(radians(lon), radians(lat), height).toECEF(target)
}

/** A direction given by compass azimuth and elevation, as an ECEF unit vector. */
export function directionAt(position, azimuth, elevation, target = new Vector3()) {
  const east = new Vector3()
  const north = new Vector3()
  const up = new Vector3()
  ellipsoid.getEastNorthUpVectors(position, east, north, up)
  const az = radians(azimuth)
  const el = radians(elevation)
  return target
    .copy(east)
    .multiplyScalar(Math.sin(az) * Math.cos(el))
    .addScaledVector(north, Math.cos(az) * Math.cos(el))
    .addScaledVector(up, Math.sin(el))
    .normalize()
}

export function upAt(position, target = new Vector3()) {
  return ellipsoid.getSurfaceNormal(position, target)
}

/**
 * How far to tilt the camera up so the horizon sits `horizonY` of the way
 * down the screen (0 top, 1 bottom): the sky fills the frame, with just a
 * sliver of ground for scale.
 */
export function pitchFor(verticalFovDeg, horizonY = 0.96) {
  const halfTan = Math.tan(radians(verticalFovDeg / 2))
  return (Math.atan((horizonY - 0.5) * 2 * halfTan) * 180) / Math.PI
}

/**
 * Which way to face: toward the sun, turned aside so its disc and glare sit
 * off the edge of a narrow (phone) frame. Sunsets and sunrises happen there.
 */
export const facingAzimuth = (sunAzimuth) => (sunAzimuth + 32) % 360
