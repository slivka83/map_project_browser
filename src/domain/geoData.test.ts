import { describe, expect, it, vi } from 'vitest';
import type { Topology } from 'topojson-specification';
import {
  GEO_SOURCES,
  hasDrawableFeatures,
  hasGeoLand,
  loadAllGeoData,
  selectGlobeLand,
  selectMapLayers,
} from './geoData';
import type { Feature, FeatureCollection } from 'geojson';

const topology = {
  type: 'Topology',
  transform: { scale: [1, 1], translate: [0, 0] },
  objects: {
    land: {
      type: 'GeometryCollection',
      geometries: [{ type: 'Polygon', arcs: [[0]] }],
    },
    countries: {
      type: 'GeometryCollection',
      geometries: [{ type: 'Polygon', arcs: [[0]] }],
    },
  },
  arcs: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
} as unknown as Topology;

const ok = (payload: unknown = topology) => ({
  ok: true,
  json: () => Promise.resolve(payload),
});

const fc = (): FeatureCollection => ({ type: 'FeatureCollection', features: [] });

const landFc = (): FeatureCollection => ({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
        ],
      },
    },
  ],
});

describe('geoData', () => {
  it('uses two TopoJSON sources, one per resolution', () => {
    expect(GEO_SOURCES.map((source) => source.key)).toEqual([
      'detailed',
      'lightweight',
    ]);
    expect(GEO_SOURCES.map((source) => source.url)).toEqual([
      '/countries-50m.json',
      '/countries-110m.json',
    ]);
  });

  it('loads both resolutions in parallel', async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok());
    const result = await loadAllGeoData(fetchMock as unknown as typeof fetch);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.failed).toEqual([]);
    expect(result.data.detailed?.land).not.toBeNull();
    expect(result.data.detailed?.countries).not.toBeNull();
    expect(result.data.lightweight?.land).not.toBeNull();
    expect(result.data.lightweight?.countries).not.toBeNull();
    expect(hasGeoLand(result.data)).toBe(true);
  });

  it('isolates a failed resolution', async () => {
    const fetchMock = vi.fn((url: string) =>
      url === '/countries-50m.json'
        ? Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) })
        : Promise.resolve(ok()),
    );
    const result = await loadAllGeoData(fetchMock as unknown as typeof fetch);

    expect(result.failed).toEqual(['detailed']);
    expect(result.data.detailed).toBeNull();
    expect(result.data.lightweight?.land).not.toBeNull();
    expect(hasGeoLand(result.data)).toBe(true);
  });

  it('treats malformed payloads as failures', async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok({ type: 'NotTopology' }));
    const result = await loadAllGeoData(fetchMock as unknown as typeof fetch);

    expect(result.failed).toEqual(['detailed', 'lightweight']);
    expect(hasGeoLand(result.data)).toBe(false);
  });

  it('treats a topology without land as no land', async () => {
    const countriesOnly = {
      ...topology,
      objects: { countries: topology.objects.countries },
    };
    const fetchMock = vi.fn().mockResolvedValue(ok(countriesOnly));
    const result = await loadAllGeoData(fetchMock as unknown as typeof fetch);

    expect(result.data.detailed?.countries).not.toBeNull();
    expect(result.data.detailed?.land).toBeNull();
    expect(hasGeoLand(result.data)).toBe(false);
  });

  it('detects drawable features', () => {
    expect(hasDrawableFeatures(null)).toBe(false);
    expect(hasDrawableFeatures(fc())).toBe(false);
    expect(hasDrawableFeatures(landFc())).toBe(true);
    expect(
      hasDrawableFeatures({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {},
            geometry: null,
          },
        ],
      }),
    ).toBe(false);

    const collectionWith = (geometry: Feature['geometry']): FeatureCollection => ({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry }],
    });

    expect(
      hasDrawableFeatures(
        collectionWith({ type: 'Polygon', coordinates: [[[0, 0]]] }),
      ),
    ).toBe(false);
    expect(
      hasDrawableFeatures(
        collectionWith({ type: 'GeometryCollection', geometries: [] }),
      ),
    ).toBe(false);
    expect(
      hasDrawableFeatures(
        collectionWith({ type: 'Point', coordinates: [0, 0] }),
      ),
    ).toBe(false);
    expect(
      hasDrawableFeatures(
        collectionWith({
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        }),
      ),
    ).toBe(true);
  });

  it('rejects malformed geometry structures without throwing', () => {
    const collectionWith = (geometry: unknown): FeatureCollection =>
      ({
        type: 'FeatureCollection',
        features: [{ type: 'Feature', properties: {}, geometry }],
      }) as FeatureCollection;

    expect(
      hasDrawableFeatures({
        type: 'FeatureCollection',
        features: null,
      } as unknown as FeatureCollection),
    ).toBe(false);

    for (const geometry of [
      { type: 'Polygon', coordinates: null },
      { type: 'Polygon', coordinates: [null] },
      { type: 'MultiPolygon', coordinates: [null] },
      { type: 'MultiPolygon', coordinates: [[null]] },
      { type: 'LineString', coordinates: null },
      { type: 'LineString', coordinates: [null] },
      { type: 'MultiLineString', coordinates: [null] },
      { type: 'GeometryCollection', geometries: null },
      { type: 'GeometryCollection', geometries: [null] },
      42,
      'not a geometry',
    ]) {
      expect(
        hasDrawableFeatures(collectionWith(geometry)),
        JSON.stringify(geometry),
      ).toBe(false);
    }
  });

  it('selects the globe land with a lightweight-first fallback', () => {
    const lightweightLand = landFc();
    const detailedLand = landFc();
    const empty = fc();

    expect(hasGeoLand(null)).toBe(false);
    expect(
      hasGeoLand({
        detailed: { land: empty, countries: null },
        lightweight: null,
      }),
    ).toBe(false);
    expect(
      hasGeoLand({
        detailed: { land: detailedLand, countries: null },
        lightweight: null,
      }),
    ).toBe(true);

    expect(selectGlobeLand(null)).toBeNull();
    expect(
      selectGlobeLand({
        detailed: { land: empty, countries: null },
        lightweight: { land: empty, countries: null },
      }),
    ).toBeNull();
    expect(
      selectGlobeLand({
        detailed: { land: detailedLand, countries: null },
        lightweight: null,
      }),
    ).toBe(detailedLand);
    expect(
      selectGlobeLand({
        detailed: { land: detailedLand, countries: null },
        lightweight: { land: lightweightLand, countries: null },
      }),
    ).toBe(lightweightLand);
    // An empty lightweight layer must not hide a drawable detailed one.
    expect(
      selectGlobeLand({
        detailed: { land: detailedLand, countries: null },
        lightweight: { land: empty, countries: null },
      }),
    ).toBe(detailedLand);
  });

  it('falls back in both directions for map layers', () => {
    const detailedLand = landFc();
    const detailedBorders = landFc();
    const lightweightLand = landFc();
    const lightweightBorders = landFc();
    const data = {
      detailed: { land: detailedLand, countries: detailedBorders },
      lightweight: { land: lightweightLand, countries: lightweightBorders },
    };

    expect(selectMapLayers(data, true)).toEqual({
      land: detailedLand,
      borders: detailedBorders,
    });
    expect(selectMapLayers(data, false)).toEqual({
      land: lightweightLand,
      borders: lightweightBorders,
    });

    expect(
      selectMapLayers(
        { detailed: null, lightweight: data.lightweight },
        true,
      ),
    ).toEqual({
      land: lightweightLand,
      borders: lightweightBorders,
    });
    expect(
      selectMapLayers(
        { detailed: data.detailed, lightweight: null },
        false,
      ),
    ).toEqual({
      land: detailedLand,
      borders: detailedBorders,
    });
    expect(selectMapLayers(null, true)).toEqual({
      land: null,
      borders: null,
    });
  });

  it('falls back for land and borders independently', () => {
    const detailedLand = landFc();
    const lightweightBorders = landFc();
    const data = {
      detailed: { land: detailedLand, countries: null },
      lightweight: { land: null, countries: lightweightBorders },
    };

    expect(selectMapLayers(data, true)).toEqual({
      land: detailedLand,
      borders: lightweightBorders,
    });
    expect(selectMapLayers(data, false)).toEqual({
      land: detailedLand,
      borders: lightweightBorders,
    });
  });

  it('treats empty primary layers as missing and uses the fallback', () => {
    const empty = fc();
    const detailedBorders = landFc();
    const lightweightLand = landFc();
    const data = {
      detailed: {
        land: empty,
        countries: detailedBorders,
      },
      lightweight: {
        land: lightweightLand,
        countries: empty,
      },
    };

    expect(selectMapLayers(data, true)).toEqual({
      land: lightweightLand,
      borders: detailedBorders,
    });
    expect(selectMapLayers(data, false)).toEqual({
      land: lightweightLand,
      borders: detailedBorders,
    });
  });
});
