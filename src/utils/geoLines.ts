// GeoJSON → line work for the 3D globe. Keeping this pure makes the geometry
// handling testable and avoids the WebGL layer silently dropping geometry
// types such as GeometryCollection.

import type { FeatureCollection, Geometry, Position } from 'geojson';
export type GeoLine = Position[];

function collectGeometry(geometry: Geometry | null, lines: GeoLine[]): void {
  if (!geometry || typeof geometry !== 'object') return;

  switch (geometry.type) {
    case 'Polygon':
      if (Array.isArray(geometry.coordinates)) {
        for (const ring of geometry.coordinates) {
          if (Array.isArray(ring)) lines.push(ring);
        }
      }
      break;
    case 'MultiPolygon':
      if (Array.isArray(geometry.coordinates)) {
        for (const polygon of geometry.coordinates) {
          if (!Array.isArray(polygon)) continue;
          for (const ring of polygon) {
            if (Array.isArray(ring)) lines.push(ring);
          }
        }
      }
      break;
    case 'LineString':
      if (Array.isArray(geometry.coordinates)) {
        lines.push(geometry.coordinates);
      }
      break;
    case 'MultiLineString':
      if (Array.isArray(geometry.coordinates)) {
        for (const line of geometry.coordinates) {
          if (Array.isArray(line)) lines.push(line);
        }
      }
      break;
    case 'GeometryCollection':
      if (Array.isArray(geometry.geometries)) {
        for (const child of geometry.geometries) collectGeometry(child, lines);
      }
      break;
    default:
      // Points carry no line work for the globe.
      break;
  }
}

function isFiniteLine(line: GeoLine): boolean {
  return (
    line.length >= 2 &&
    line.every(
      (point) =>
        Array.isArray(point) &&
        Number.isFinite(point[0]) &&
        Number.isFinite(point[1]),
    )
  );
}

/**
 * Keep consecutive longitudes within 180° of each other by shifting points by
 * multiples of 360°. Without this, a GeoJSON edge from 179° to -179° becomes a
 * chord straight through the globe in 3D instead of a short segment across the
 * antimeridian. Longitudes outside [-180, 180] are valid here because
 * `lonLatToVec3` uses their sine and cosine.
 */
function unwrapLongitudes(line: GeoLine): GeoLine {
  const result: GeoLine = [];

  for (let index = 0; index < line.length; index++) {
    const point = line[index];
    let lon = point[0];

    if (index > 0) {
      const previousLon = result[index - 1][0];
      while (lon - previousLon > 180) lon -= 360;
      while (lon - previousLon < -180) lon += 360;
    }

    // Preserve altitude/measure values when a source supplies them.
    result.push([lon, point[1], ...point.slice(2)]);
  }

  return result;
}

/**
 * Every polyline/ring in the collection, in GeoJSON coordinates, with
 * longitudes unwrapped so each line stays continuous across the antimeridian.
 * Empty, single-point and non-finite lines are dropped because they cannot be
 * drawn.
 */
export function collectGeoLines(
  collection: FeatureCollection<Geometry | null> | null,
): GeoLine[] {
  if (!collection || !Array.isArray(collection.features)) return [];

  const lines: GeoLine[] = [];
  for (const item of collection.features) {
    collectGeometry(item?.geometry ?? null, lines);
  }
  return lines.filter(isFiniteLine).map(unwrapLongitudes);
}
