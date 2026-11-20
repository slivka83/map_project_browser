import { describe, expect, it } from 'vitest';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { collectGeoLines } from './geoLines';

const feature = (geometry: Geometry | null): Feature<Geometry | null> => ({
  type: 'Feature',
  properties: {},
  geometry,
});

describe('collectGeoLines', () => {
  it('returns an empty list for missing or empty collections', () => {
    expect(collectGeoLines(null)).toEqual([]);
    expect(collectGeoLines({ type: 'FeatureCollection', features: [] })).toEqual(
      [],
    );
    expect(
      collectGeoLines({
        type: 'FeatureCollection',
        features: null,
      } as unknown as FeatureCollection),
    ).toEqual([]);
  });

  it('extracts polygon rings and multipolygon rings', () => {
    const collection: FeatureCollection<Geometry | null> = {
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
          },
        },
        {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'MultiPolygon',
            coordinates: [
              [
                [
                  [20, 20],
                  [30, 20],
                  [30, 30],
                  [20, 20],
                ],
              ],
              [
                [
                  [-10, -10],
                  [-20, -10],
                  [-20, -20],
                  [-10, -10],
                ],
              ],
            ],
          },
        },
      ],
    };

    const lines = collectGeoLines(collection);
    expect(lines).toHaveLength(4);
    expect(lines[0][0]).toEqual([0, 0]);
    expect(lines[3][0]).toEqual([-10, -10]);
  });

  it('recurses into GeometryCollection and line geometries', () => {
    const collection: FeatureCollection<Geometry | null> = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'GeometryCollection',
            geometries: [
              {
                type: 'LineString',
                coordinates: [
                  [0, 0],
                  [1, 1],
                ],
              },
              {
                type: 'GeometryCollection',
                geometries: [
                  {
                    type: 'MultiLineString',
                    coordinates: [
                      [
                        [2, 2],
                        [3, 3],
                      ],
                      [
                        [4, 4],
                        [5, 5],
                      ],
                    ],
                  },
                ],
              },
            ],
          },
        },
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
      [
        [4, 4],
        [5, 5],
      ],
    ]);
  });

  it('unwraps longitudes so antimeridian edges stay short', () => {
    const collection: FeatureCollection<Geometry | null> = {
      type: 'FeatureCollection',
      features: [
        feature({
          type: 'LineString',
          coordinates: [
            [179, 10],
            [-179, 12],
            [-170, 14],
          ],
        }),
        feature({
          type: 'LineString',
          coordinates: [
            [180, 0],
            [-180, 0],
          ],
        }),
      ],
    };

    expect(collectGeoLines(collection)).toEqual([
      [
        [179, 10],
        [181, 12],
        [190, 14],
      ],
      // A full 360° jump is the same meridian, not a chord through the globe.
      [
        [180, 0],
        [180, 0],
      ],
    ]);
  });

  it('unwraps without mutating the source coordinates', () => {
    const coordinates: number[][] = [
      [179, 0],
      [-179, 0],
    ];
    const collection: FeatureCollection<Geometry | null> = {
      type: 'FeatureCollection',
      features: [feature({ type: 'LineString', coordinates })],
    };

    const lines = collectGeoLines(collection);
    expect(lines[0][1][0]).toBe(181);
    expect(coordinates[1][0]).toBe(-179);
  });

  it('preserves extra position dimensions while unwrapping', () => {
    const collection: FeatureCollection<Geometry | null> = {
      type: 'FeatureCollection',
      features: [
        feature({
          type: 'LineString',
          coordinates: [
            [179, 0, 123],
            [-179, 0, 456],
          ],
        }),
      ],
    };

    expect(collectGeoLines(collection)).toEqual([
      [
        [179, 0, 123],
        [181, 0, 456],
      ],
    ]);
  });

  it('ignores malformed nested coordinate arrays instead of throwing', () => {
    const collection = {
      type: 'FeatureCollection',
      features: [
        feature({
          type: 'Polygon',
          coordinates: [null],
        } as unknown as Geometry),
        feature({
          type: 'MultiPolygon',
          coordinates: [[null]],
        } as unknown as Geometry),
        feature({
          type: 'MultiLineString',
          coordinates: [null],
        } as unknown as Geometry),
        feature({
          type: 'GeometryCollection',
          geometries: [null],
        } as unknown as Geometry),
        feature({
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        }),
      ],
    } as FeatureCollection<Geometry | null>;

    expect(collectGeoLines(collection)).toEqual([
      [
        [0, 0],
        [1, 1],
      ],
    ]);
  });

  it('drops empty, single-point and non-finite lines', () => {
    const collection: FeatureCollection<Geometry | null> = {
      type: 'FeatureCollection',
      features: [
        feature({
          type: 'LineString',
          coordinates: [[0, 0]],
        }),
        feature({
          type: 'LineString',
          coordinates: [
            [0, 0],
            [Number.NaN, 1],
          ],
        }),
        feature({
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        }),
        feature(null),
        feature({ type: 'Point', coordinates: [0, 0] }),
      ],
    };

    expect(collectGeoLines(collection)).toEqual([
      [
        [0, 0],
        [1, 1],
      ],
    ]);
  });
});
