// GeoJSON → line work for the 3D globe. Keeping this pure makes the geometry
// handling testable and avoids the WebGL layer silently dropping geometry
// types such as GeometryCollection.

import type { FeatureCollection, Geometry, Position } from 'geojson';
export type GeoLine = Position[];

function collectGeometry(geometry: Geometry | null, lines: GeoLine[]): void {
  if (!geometry) return;

  switch (geometry.type) {
    case 'Polygon':
      for (const ring of geometry.coordinates) lines.push(ring);
      break;
    case 'MultiPolygon':
      for (const polygon of geometry.coordinates) {
        for (const ring of polygon) lines.push(ring);
      }
      break;
    case 'LineString':
      lines.push(geometry.coordinates);
      break;
    case 'MultiLineString':
      for (const line of geometry.coordinates) lines.push(line);
      break;
    case 'GeometryCollection':
      for (const child of geometry.geometries) collectGeometry(child, lines);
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
      (point) => Number.isFinite(point[0]) && Number.isFinite(point[1]),
    )
  );
}

/**
 * Every polyline/ring in the collection, in GeoJSON coordinates. Empty,
 * single-point and non-finite lines are dropped because they cannot be drawn.
 */
export function collectGeoLines(
  collection: FeatureCollection<Geometry | null> | null,
): GeoLine[] {
  if (!collection) return [];

  const lines: GeoLine[] = [];
  for (const item of collection.features) {
    collectGeometry(item.geometry, lines);
  }
  return lines.filter(isFiniteLine);
}
