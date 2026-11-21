import { describe, expect, it } from 'vitest';
import type { ProjectionParams } from '../domain/projection';
import { createSceneGeometry } from './sceneGeometry';
import { PROJECTION_FAMILIES, DISTORTION_MODELS } from '../domain/projection';

const makeParams = (
  over: Partial<ProjectionParams> = {},
): ProjectionParams => ({
  family: 'cylindrical',
  distortion: 'conformal',
  lambda0: 0,
  phiOrigin: 0,
  scaleFactor: 1,
  ...over,
});

const phiOriginsFor = (family: 'cylindrical' | 'conic' | 'azimuthal'): number[] => {
  if (family === 'conic') return [-85, -45, -10.5, 10.5, 45, 85];
  if (family === 'azimuthal') return [-90, -45, 0, 45, 90];
  return [-85, -45, 0, 45, 85];
};

describe('createSceneGeometry extended', () => {
  for (const family of PROJECTION_FAMILIES) {
    for (const distortion of DISTORTION_MODELS) {
      for (const phiOrigin of phiOriginsFor(family)) {
        const params = makeParams({ family, distortion, phiOrigin });
        const label = `${family}/${distortion}/φ₀=${phiOrigin}`;

        it(`produces a consistent scene for ${label}`, () => {
          const scene = createSceneGeometry(params);
          expect(scene.model.params).toEqual(scene.params);
          expect(scene.mapping.params).toEqual(scene.params);
          expect(scene.surface).toBe(scene.mapping.surface);
        });

        it(`produces finite graticule points for ${label}`, () => {
          const scene = createSceneGeometry(params);
          let count = 0;
          for (const line of [...scene.graticule.meridians, ...scene.graticule.parallels]) {
            for (const point of line) {
              expect(point.every(Number.isFinite)).toBe(true);
              count++;
            }
          }
          expect(count).toBeGreaterThan(0);
        });

        it(`produces finite rings for ${label}`, () => {
          const scene = createSceneGeometry(params);
          for (const ring of scene.rings) {
            for (const point of ring) {
              expect(point.every(Number.isFinite)).toBe(true);
            }
          }
        });

        it(`produces finite rays for ${label}`, () => {
          const scene = createSceneGeometry(params);
          for (const [start, end] of scene.rays) {
            expect(start.every(Number.isFinite)).toBe(true);
            expect(end.every(Number.isFinite)).toBe(true);
          }
        });
      }
    }
  }

  it('accepts custom graticule options', () => {
    const scene = createSceneGeometry(makeParams(), {
      meridianStepDeg: 60,
      parallelStepDeg: 30,
      sampleStepDeg: 10,
    });
    expect(scene.graticule.meridians.length).toBeGreaterThan(0);
    expect(scene.graticule.parallels.length).toBeGreaterThan(0);
  });

  it('accepts a custom radius', () => {
    const scene = createSceneGeometry(makeParams(), {}, 5);
    expect(scene.mapping.radius).toBe(5);
  });

  it('uses the same mapping for graticule, rings and rays', () => {
    const scene = createSceneGeometry(makeParams());
    expect(scene.mapping.model).toBe(scene.model);
  });

  it('produces a surface kind matching the family', () => {
    const cylinder = createSceneGeometry(makeParams({ family: 'cylindrical' }));
    expect(cylinder.surface.kind).toBe('cylinder');

    const cone = createSceneGeometry(makeParams({ family: 'conic', phiOrigin: 45 }));
    expect(cone.surface.kind).toBe('cone');

    const plane = createSceneGeometry(makeParams({ family: 'azimuthal' }));
    expect(plane.surface.kind).toBe('plane');
  });
});
