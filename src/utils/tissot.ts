import * as d3Geo from 'd3-geo';
import type { Polygon } from 'geojson';

// Tissot indicatrices: small (5° angular radius) circles on a staggered 30°
// lon/lat grid. Every other row is shifted by 15° so the grid is uniform and
// symmetric over the whole sphere.
const RADIUS_DEG = 5;
const STEP_DEG = 30;
const ROW_COUNT = Math.round(120 / STEP_DEG); // lat = -60 … +60

let cachedCircles: Polygon[] | null = null;

/**
 * The indicatrices are purely geographic and never depend on the projection,
 * so the set is built once and reused across overlay toggles and parameter
 * changes. Projection happens later through `geoPath`.
 */
export function computeTissotCircles(): Polygon[] {
  if (cachedCircles) return cachedCircles;

  const circles: Polygon[] = [];
  for (let row = 0; row <= ROW_COUNT; row++) {
    const lat = -60 + row * STEP_DEG;
    const offset = row % 2 === 0 ? 0 : STEP_DEG / 2;
    for (let lon = -180 + offset; lon < 180; lon += STEP_DEG) {
      circles.push(d3Geo.geoCircle().center([lon, lat]).radius(RADIUS_DEG)());
    }
  }
  cachedCircles = circles;
  return circles;
}
