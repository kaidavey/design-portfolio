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
