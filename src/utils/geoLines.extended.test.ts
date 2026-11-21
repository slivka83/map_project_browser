import { describe, expect, it } from 'vitest';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { collectGeoLines } from './geoLines';

const feature = (geometry: Geometry | null): Feature<Geometry | null> => ({
  type: 'Feature',
  properties: {},
  geometry,
});

describe('collectGeoLines extended', () => {
  it('returns empty for a collection with no features array', () => {
    expect(
      collectGeoLines({ type: 'FeatureCollection' } as unknown as FeatureCollection),
    ).toEqual([]);
  });

  it('returns empty for a null geometry', () => {
    expect(
      collectGeoLines({
        type: 'FeatureCollection',
        features: [feature(null)],
      } as FeatureCollection),
    ).toEqual([]);
  });

  it('extracts LineString geometry', () => {
    const collection: FeatureCollection<Geometry | null> = {
      type: 'FeatureCollection',
      features: [
        feature({
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        }),
      ],
    };
    expect(collectGeoLines(collection)).toHaveLength(1);
  });

  it('extracts MultiLineString geometry', () => {
    const collection: FeatureCollection<Geometry | null> = {
      type: 'FeatureCollection',
      features: [
        feature({
          type: 'MultiLineString',
          coordinates: [
            [
              [0, 0],
              [1, 1],
            ],
            [
              [2, 2],
              [3, 3],
            ],
          ],
        }),
      ],
    };
    expect(collectGeoLines(collection)).toHaveLength(2);
  });

  it('extracts Polygon exterior and interior rings', () => {
    const collection: FeatureCollection<Geometry | null> = {
      type: 'FeatureCollection',
      features: [
        feature({
          type: 'Polygon',
          coordinates: [
            [
              [0, 0],
              [10, 0],
              [10, 10],
              [0, 0],
            ],
            [
              [2, 2],
              [3, 2],
              [3, 3],
              [2, 2],
            ],
          ],
        }),
      ],
    };
    expect(collectGeoLines(collection)).toHaveLength(2);
  });

  it('extracts MultiPolygon rings', () => {
    const collection: FeatureCollection<Geometry | null> = {
      type: 'FeatureCollection',
      features: [
        feature({
          type: 'MultiPolygon',
          coordinates: [
            [
              [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 0],
              ],
            ],
            [
              [
                [10, 10],
                [11, 10],
                [11, 11],
                [10, 10],
              ],
            ],
          ],
        }),
      ],
    };
    expect(collectGeoLines(collection)).toHaveLength(2);
  });

  it('recurses into nested GeometryCollections', () => {
    const collection: FeatureCollection<Geometry | null> = {
      type: 'FeatureCollection',
      features: [
        feature({
          type: 'GeometryCollection',
          geometries: [
            {
              type: 'GeometryCollection',
              geometries: [
                {
                  type: 'LineString',
                  coordinates: [
                    [0, 0],
                    [1, 1],
                  ],
                },
              ],
            },
          ],
        }),
      ],
    };
    expect(collectGeoLines(collection)).toHaveLength(1);
  });

  it('ignores Point and MultiPoint geometries', () => {
    const collection: FeatureCollection<Geometry | null> = {
      type: 'FeatureCollection',
      features: [
        feature({ type: 'Point', coordinates: [0, 0] }),
        feature({ type: 'MultiPoint', coordinates: [[0, 0], [1, 1]] }),
      ],
    };
    expect(collectGeoLines(collection)).toEqual([]);
  });

  it('ignores unknown geometry types', () => {
    const collection = {
      type: 'FeatureCollection',
      features: [
        feature({ type: 'Unknown', coordinates: [[0, 0], [1, 1]] } as unknown as Geometry),
      ],
    } as FeatureCollection<Geometry | null>;
    expect(collectGeoLines(collection)).toEqual([]);
  });

  it('unwraps a large eastward jump', () => {
    const collection: FeatureCollection<Geometry | null> = {
      type: 'FeatureCollection',
      features: [
        feature({
          type: 'LineString',
          coordinates: [
            [10, 0],
            [370, 0],
          ],
        }),
      ],
    };
    const lines = collectGeoLines(collection);
    expect(lines[0]).toEqual([[10, 0], [10, 0]]);
  });

  it('unwraps a large westward jump', () => {
    const collection: FeatureCollection<Geometry | null> = {
      type: 'FeatureCollection',
      features: [
        feature({
          type: 'LineString',
          coordinates: [
            [-10, 0],
            [-370, 0],
          ],
        }),
      ],
    };
    const lines = collectGeoLines(collection);
    expect(lines[0]).toEqual([[-10, 0], [-10, 0]]);
  });

  it('keeps short antimeridian jumps continuous', () => {
    const collection: FeatureCollection<Geometry | null> = {
      type: 'FeatureCollection',
      features: [
        feature({
          type: 'LineString',
          coordinates: [
            [179, 0],
            [-179, 0],
            [179, 0],
          ],
        }),
      ],
    };
    const lines = collectGeoLines(collection);
    expect(lines[0]).toEqual([[179, 0], [181, 0], [179, 0]]);
  });

  it('drops lines with missing coordinates', () => {
    const collection = {
      type: 'FeatureCollection',
      features: [
        feature({
          type: 'LineString',
          coordinates: [[0, 0], [1]],
        } as unknown as Geometry),
      ],
    } as FeatureCollection<Geometry | null>;
    expect(collectGeoLines(collection)).toEqual([]);
  });

  it('drops lines with non-finite latitude', () => {
    const collection: FeatureCollection<Geometry | null> = {
      type: 'FeatureCollection',
      features: [
        feature({
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, Number.NaN],
          ],
        }),
      ],
    };
    expect(collectGeoLines(collection)).toEqual([]);
  });

  it('keeps three-dimensional coordinates', () => {
    const collection: FeatureCollection<Geometry | null> = {
      type: 'FeatureCollection',
      features: [
        feature({
          type: 'LineString',
          coordinates: [
            [0, 0, 5],
            [1, 1, 10],
          ],
        }),
      ],
    };
    expect(collectGeoLines(collection)).toEqual([
      [
        [0, 0, 5],
        [1, 1, 10],
      ],
    ]);
  });

  it('handles multiple features in order', () => {
    const collection: FeatureCollection<Geometry | null> = {
      type: 'FeatureCollection',
      features: [
        feature({
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        }),
        feature({
          type: 'LineString',
          coordinates: [
            [2, 2],
            [3, 3],
          ],
        }),
      ],
    };
    expect(collectGeoLines(collection)).toEqual([
      [
        [0, 0],
        [1, 1],
      ],
      [
        [2, 2],
        [3, 3],
      ],
    ]);
  });
});
