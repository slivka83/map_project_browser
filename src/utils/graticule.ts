// Projection-aligned 10° graticule for the 2D map.
//
// The auxiliary 3D wireframe draws meridians relative to the central meridian
// (λ₀ + 30°k). d3's stock `geoGraticule10()` always starts at longitude 0, so
// with λ₀ = 3° (Lambert-93) the 2D and 3D grids would show different meridians.
// This builder shifts the meridians to λ₀, keeping the 2D map and the 3D
// figure on the same grid; the 30° 3D meridians are a subset of these 10° lines.

import type { MultiLineString, Position } from 'geojson';

const DEFAULT_STEP_DEG = 10;
const SAMPLE_STEP_DEG = 2;
// Match the latitude band the map is fitted to; the projection clips the rest.
const MERIDIAN_LAT_LIMIT = 85;
// `geoGraticule10()` does not draw polar parallels; keep the same convention.
const PARALLEL_LAT_LIMIT = 80;
const EPSILON = 1e-9;

function positiveStep(value: number): number {
  return Number.isFinite(value) && value > 0
    ? Math.max(1, value)
    : DEFAULT_STEP_DEG;
}

function round(value: number): number {
  return Math.round(value * 1e9) / 1e9;
}

/**
 * A MultiLineString with meridians at `lambda0 + 10°k` and parallels every
 * 10°. The set of lines is a geographic graticule: meridians run from pole to
 * pole and parallels are full circles.
 *
 * `meridianLatLimit` bounds the meridians in latitude. The band families keep
 * the default 85° (the fitted band, and the Mercator/conic-conformal
 * singularity at the pole); an azimuthal map passes 90°, because a polar map is
 * centred on the pole and a 5° hole there would be visible.
 */
export function buildGraticule(
  lambda0: number,
  stepDeg = DEFAULT_STEP_DEG,
  meridianLatLimit = MERIDIAN_LAT_LIMIT,
): MultiLineString {
  const step = positiveStep(stepDeg);
  const center = Number.isFinite(lambda0) ? lambda0 : 0;
  const latLimit = Number.isFinite(meridianLatLimit)
    ? Math.min(90, Math.max(0, meridianLatLimit))
    : MERIDIAN_LAT_LIMIT;

  const offsets: number[] = [];
  for (let offset = -180; offset < 180 - EPSILON; offset += step) {
    offsets.push(round(offset));
  }
  // The antimeridian is the cut of a conic map: its two edges are the same
  // geographic meridian but different lines in the flat sector. Emit both so
  // the graticule reaches both edges; for a cylinder/plane the duplicate is
  // coincident and harmless.
  offsets.push(180);
  if (!offsets.some((offset) => Math.abs(offset) < EPSILON)) {
    offsets.push(0);
  }

  const coordinates: Position[][] = [];

  for (const offset of offsets) {
    const line: Position[] = [];
    for (
      let lat = -latLimit;
      lat <= latLimit + EPSILON;
      lat += SAMPLE_STEP_DEG
    ) {
      line.push([round(center + offset), round(lat)]);
    }
    coordinates.push(line);
  }

  for (
    let lat = -PARALLEL_LAT_LIMIT;
    lat <= PARALLEL_LAT_LIMIT + EPSILON;
    lat += step
  ) {
    const line: Position[] = [];
    for (let lon = -180; lon <= 180 + EPSILON; lon += SAMPLE_STEP_DEG) {
      line.push([round(lon), round(lat)]);
    }
    coordinates.push(line);
  }

  return { type: 'MultiLineString', coordinates };
}
