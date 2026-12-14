// Geo-data loading and selection. The public TopoJSON files each contain both
// the land and the country boundaries for one resolution, so two files are
// enough: 1:50m for the detailed map and 1:110m for the lightweight map/globe.

import { feature } from 'topojson-client';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import type { GeometryObject, Topology } from 'topojson-specification';

export type GeoDataStatus = 'idle' | 'loading' | 'ready' | 'error';

export type GeoResolution = 'detailed' | 'lightweight';

export interface GeoLayerSet {
  land: FeatureCollection | null;
  countries: FeatureCollection | null;
}

export interface GeoData {
  /** 1:50m land + country borders. */
  detailed: GeoLayerSet | null;
  /** 1:110m land + country borders. */
  lightweight: GeoLayerSet | null;
}

export interface MapLayers {
  land: FeatureCollection | null;
  borders: FeatureCollection | null;
}

interface GeoSource {
  key: GeoResolution;
  url: string;
}

// Resolve a public asset against Vite's configured base. A hard-coded leading
// slash breaks deployments hosted below the domain root (e.g. GitHub Pages).
function publicAssetUrl(fileName: string): string {
  const base = import.meta.env.BASE_URL || '/';
  return `${base.endsWith('/') ? base : `${base}/`}${fileName}`;
}

// Both files are TopoJSON with `land` and `countries` objects. They live in
// public/, so Vite serves them from the site root (or the configured base).
export const GEO_SOURCES: readonly GeoSource[] = [
  { key: 'detailed', url: publicAssetUrl('countries-50m.json') },
  { key: 'lightweight', url: publicAssetUrl('countries-110m.json') },
];

export const GEO_DATA_ERROR = 'Не удалось загрузить геоданные';

type FetchLike = typeof fetch;

function isFinitePosition(point: unknown): boolean {
  return (
    Array.isArray(point) &&
    typeof point[0] === 'number' &&
    typeof point[1] === 'number' &&
    Number.isFinite(point[0]) &&
    Number.isFinite(point[1])
  );
}

function isDrawableRing(ring: unknown): boolean {
  return Array.isArray(ring) && ring.length >= 4 && ring.every(isFinitePosition);
}

function isDrawableLine(line: unknown): boolean {
  return Array.isArray(line) && line.length >= 2 && line.every(isFinitePosition);
}

/**
 * Structural drawability check used before a layer is accepted or used as a
 * fallback. A feature with a null/empty geometry cannot be drawn by the 2D map
 * or the 3D globe, even though the TopoJSON parser returns it successfully.
 *
 * The guards are intentionally structural rather than trust-based: a malformed
 * payload must not crash the loader, it must simply be rejected. Coordinates
 * are checked for finiteness too — a ring of `null`s has the right length but
 * would produce `NaN` path data.
 */
export function hasDrawableGeometry(geometry: Geometry | null): boolean {
  if (!geometry || typeof geometry !== 'object') return false;

  switch (geometry.type) {
    case 'Polygon':
      // A polygon is defined by its exterior ring; holes alone cannot draw it.
      return (
        Array.isArray(geometry.coordinates) &&
        isDrawableRing(geometry.coordinates[0])
      );
    case 'MultiPolygon':
      return (
        Array.isArray(geometry.coordinates) &&
        geometry.coordinates.some(
          (polygon) => Array.isArray(polygon) && isDrawableRing(polygon[0]),
        )
      );
    case 'LineString':
      return isDrawableLine(geometry.coordinates);
    case 'MultiLineString':
      return (
        Array.isArray(geometry.coordinates) &&
        geometry.coordinates.some(isDrawableLine)
      );
    case 'GeometryCollection':
      return (
        Array.isArray(geometry.geometries) &&
        geometry.geometries.some(hasDrawableGeometry)
      );
    case 'Point':
    case 'MultiPoint':
      // Points are valid GeoJSON, but neither the map nor the globe draws them.
      return false;
    default:
      return false;
  }
}

function readFeatureCollection(
  topology: Topology,
  objectName: string,
): FeatureCollection | null {
  const geometry = topology.objects[objectName] as GeometryObject | undefined;
  if (!geometry) return null;

  const result = feature(topology, geometry);
  const collection: FeatureCollection =
    result.type === 'FeatureCollection'
      ? result
      : {
          type: 'FeatureCollection',
          features: [result as Feature],
        };

  // A feature without drawable geometry cannot draw anything; treat it as
  // empty so the store does not report a successful load with a blank map.
  const features = Array.isArray(collection.features)
    ? collection.features.filter((item) =>
        hasDrawableGeometry(item?.geometry ?? null),
      )
    : [];
  return features.length > 0
    ? { type: 'FeatureCollection', features }
    : null;
}

function parseLayerSet(payload: unknown): GeoLayerSet {
  if (typeof payload !== 'object' || payload === null) {
    throw new Error('TopoJSON payload is not an object');
  }

  const topology = payload as Topology;
  if (topology.type !== 'Topology' || !topology.objects) {
    throw new Error('Payload is not a TopoJSON topology');
  }

  const land = readFeatureCollection(topology, 'land');
  const countries = readFeatureCollection(topology, 'countries');
  if (!land && !countries) {
    throw new Error('TopoJSON contains neither "land" nor "countries"');
  }

  return { land, countries };
}

async function loadLayerSet(
  url: string,
  fetchImpl: FetchLike,
): Promise<GeoLayerSet> {
  const response = await fetchImpl(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return parseLayerSet(await response.json());
}

export interface GeoDataLoadResult {
  data: GeoData;
  failed: GeoResolution[];
}

/**
 * Load every source in parallel. A failed file does not abort the others: the
 * failed resolution is stored as null and reported in `failed`.
 */
export async function loadAllGeoData(
  fetchImpl: FetchLike = fetch,
): Promise<GeoDataLoadResult> {
  const entries = await Promise.all(
    GEO_SOURCES.map(async (source) => {
      try {
        const layers = await loadLayerSet(source.url, fetchImpl);
        return [source.key, layers] as const;
      } catch (error) {
        console.error(`loadGeoData: failed to load ${source.url}`, error);
        return [source.key, null] as const;
      }
    }),
  );

  const data: GeoData = { detailed: null, lightweight: null };
  const failed: GeoResolution[] = [];
  for (const [key, layers] of entries) {
    data[key] = layers;
    if (!layers) failed.push(key);
  }

  return { data, failed };
}

/** True when a collection contains at least one drawable feature. */
export function hasDrawableFeatures(
  collection: FeatureCollection<Geometry | null> | null | undefined,
): boolean {
  if (!collection || !Array.isArray(collection.features)) return false;
  return collection.features.some((item) =>
    hasDrawableGeometry(item?.geometry ?? null),
  );
}

/** True when at least one resolution provides a non-empty land layer. */
export function hasGeoLand(data: GeoData | null): boolean {
  return (
    hasDrawableFeatures(data?.detailed?.land) ||
    hasDrawableFeatures(data?.lightweight?.land)
  );
}

/** First non-null collection that has at least one drawable feature. */
function firstDrawable(
  ...collections: Array<FeatureCollection | null | undefined>
): FeatureCollection | null {
  for (const collection of collections) {
    if (collection && hasDrawableFeatures(collection)) return collection;
  }
  return null;
}

/** Prefer the lightweight land for the 3D globe; fall back to the detailed one. */
export function selectGlobeLand(
  data: GeoData | null,
): FeatureCollection | null {
  return firstDrawable(data?.lightweight?.land, data?.detailed?.land);
}

/**
 * Map layers for the current detail mode. Both directions fall back, so a
 * failed or empty 50m/110m layer never hides a map that can use the other
 * resolution. Land and borders fall back independently.
 */
export function selectMapLayers(
  data: GeoData | null,
  detailed: boolean,
): MapLayers {
  const primary = detailed ? data?.detailed : data?.lightweight;
  const fallback = detailed ? data?.lightweight : data?.detailed;

  return {
    land: firstDrawable(primary?.land, fallback?.land),
    borders: firstDrawable(primary?.countries, fallback?.countries),
  };
}

// GeoJSON ring/line arrays are immutable once loaded, so their latitude
// intervals are cached across slider ticks (selectFeaturesInLatitudeBand runs
// on every deferred parameter change and would otherwise rescan ~80k points
// of the 50m layer each time). WeakMap keys let discarded datasets be GC'd.
const latitudeIntervalCache = new WeakMap<
  readonly unknown[],
  [number, number] | null
>();

/** Latitude interval covered by a ring/line, or null without finite points. */
function latitudeInterval(positions: unknown): [number, number] | null {
  if (!Array.isArray(positions)) return null;
  const cached = latitudeIntervalCache.get(positions);
  if (cached !== undefined) return cached;

  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const point of positions) {
    if (!isFinitePosition(point)) continue;
    const lat = point[1];
    if (lat < min) min = lat;
    if (lat > max) max = lat;
  }
  const interval: [number, number] | null =
    min <= max ? [min, max] : null;
  latitudeIntervalCache.set(positions, interval);
  return interval;
}

/** True when a ring/line reaches into the latitude band `[minLat, maxLat]`. */
function partIntersectsBand(
  part: unknown,
  minLat: number,
  maxLat: number,
): boolean {
  const interval = latitudeInterval(part);
  return interval !== null && interval[1] >= minLat && interval[0] <= maxLat;
}

/**
 * Drop the rings/lines of a geometry that cannot reach the latitude band.
 * Returns the same geometry object when nothing is dropped, `null` when
 * nothing is left.
 */
function restrictGeometry(
  geometry: Geometry | null,
  minLat: number,
  maxLat: number,
): Geometry | null {
  if (!geometry || typeof geometry !== 'object') return null;

  switch (geometry.type) {
    case 'Polygon':
      return geometry.coordinates.some((ring) =>
        partIntersectsBand(ring, minLat, maxLat),
      )
        ? geometry
        : null;
    case 'MultiPolygon': {
      const polygons = geometry.coordinates.filter(
        (polygon) =>
          Array.isArray(polygon) &&
          polygon.some((ring) => partIntersectsBand(ring, minLat, maxLat)),
      );
      if (polygons.length === geometry.coordinates.length) return geometry;
      return polygons.length > 0
        ? { ...geometry, coordinates: polygons }
        : null;
    }
    case 'LineString':
      return partIntersectsBand(geometry.coordinates, minLat, maxLat)
        ? geometry
        : null;
    case 'MultiLineString': {
      const lines = geometry.coordinates.filter((line) =>
        partIntersectsBand(line, minLat, maxLat),
      );
      if (lines.length === geometry.coordinates.length) return geometry;
      return lines.length > 0 ? { ...geometry, coordinates: lines } : null;
    }
    case 'GeometryCollection': {
      const children = geometry.geometries
        .map((child) => restrictGeometry(child, minLat, maxLat))
        .filter((child): child is Geometry => child !== null);
      if (children.length === geometry.geometries.length) return geometry;
      return children.length > 0
        ? { ...geometry, geometries: children }
        : null;
    }
    default:
      // Points carry no line work for the map; leave them untouched.
      return geometry;
  }
}

/**
 * Keep only the parts of a layer that can reach the latitude band
 * `[minLat, maxLat]`.
 *
 * The 2D map is clipped to the region it is fitted to, so a ring that lies
 * completely outside that region can never be visible. Dropping it before the
 * projection avoids the pathological cases: a polygon around the far pole of a
 * conformal cone projects to hundreds of millions of pixels and makes d3
 * subdivide the arc to the pole tens of thousands of times.
 *
 * The original collection is returned unchanged when nothing is dropped, so
 * memoized consumers keep their identity.
 */
export function selectFeaturesInLatitudeBand(
  collection: FeatureCollection,
  minLat: number,
  maxLat: number,
): FeatureCollection {
  if (
    !Number.isFinite(minLat) ||
    !Number.isFinite(maxLat) ||
    minLat > maxLat
  ) {
    return collection;
  }

  let changed = false;
  const features: Feature[] = [];
  for (const item of collection.features) {
    const geometry = item?.geometry ?? null;
    const restricted = restrictGeometry(geometry, minLat, maxLat);
    if (restricted === geometry) {
      features.push(item);
      continue;
    }
    changed = true;
    if (restricted) features.push({ ...item, geometry: restricted });
  }

  return changed ? { type: 'FeatureCollection', features } : collection;
}
