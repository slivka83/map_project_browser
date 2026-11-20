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

export interface GeoSource {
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

  // A feature without geometry cannot draw anything; treat it as empty so the
  // store does not report a successful load with a blank map.
  const features = collection.features.filter(
    (item) => item.geometry !== null,
  );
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

/** True when a collection contains at least one feature with geometry. */
export function hasDrawableFeatures(
  collection: FeatureCollection<Geometry | null> | null | undefined,
): boolean {
  return Boolean(
    collection &&
      collection.features.some((item) => item.geometry !== null),
  );
}

/** True when at least one resolution provides a non-empty land layer. */
export function hasGeoLand(data: GeoData | null): boolean {
  return (
    hasDrawableFeatures(data?.detailed?.land) ||
    hasDrawableFeatures(data?.lightweight?.land)
  );
}

/** Prefer the lightweight land for the 3D globe; fall back to the detailed one. */
export function selectGlobeLand(
  data: GeoData | null,
): FeatureCollection | null {
  return data?.lightweight?.land ?? data?.detailed?.land ?? null;
}

/**
 * Map layers for the current detail mode. Both directions fall back, so a
 * failed 50m/110m file never blanks a map that can use the other resolution.
 */
export function selectMapLayers(
  data: GeoData | null,
  detailed: boolean,
): MapLayers {
  const primary = detailed ? data?.detailed : data?.lightweight;
  const fallback = detailed ? data?.lightweight : data?.detailed;

  return {
    land: primary?.land ?? fallback?.land ?? null,
    borders: primary?.countries ?? fallback?.countries ?? null,
  };
}
