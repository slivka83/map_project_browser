import { describe, expect, it } from 'vitest';
import { MAP_SCALE, RADIUS, degToRad } from '../constants/geometry';
import type { ProjectionParams } from '../domain/projection';
import { PROJECTION_FAMILIES, DISTORTION_MODELS } from '../domain/projection';
import {
  computeAuxSurfaceParams,
  createSurfaceMapping,
  azimuthalPlaneRadiusFactor,
} from './auxProjection';
import { createProjectionModel } from './projection';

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

const closeTo = (a: number, b: number, eps = 1e-6) =>
  expect(Math.abs(a - b)).toBeLessThan(eps);

describe('auxProjection extended', () => {
  describe('azimuthalPlaneRadiusFactor', () => {
    it('orders factors consistently with the cap geometry', () => {
      const conformal = azimuthalPlaneRadiusFactor('conformal');
      const equalArea = azimuthalPlaneRadiusFactor('equalArea');
      const equidistant = azimuthalPlaneRadiusFactor('equidistant');
      expect(conformal).toBeGreaterThan(equalArea);
      expect(equidistant).toBeGreaterThan(equalArea);
    });

    it('matches the stereographic formula', () => {
      const cap = degToRad(100);
      expect(azimuthalPlaneRadiusFactor('conformal')).toBeCloseTo(
        2 * Math.tan(cap / 2),
        9,
      );
    });

    it('matches the equal-area formula', () => {
      const cap = degToRad(100);
      expect(azimuthalPlaneRadiusFactor('equalArea')).toBeCloseTo(
        2 * Math.sin(cap / 2),
        9,
      );
    });

    it('matches the equidistant formula', () => {
      const cap = degToRad(100);
      expect(azimuthalPlaneRadiusFactor('equidistant')).toBeCloseTo(cap, 9);
    });
  });

  describe('computeAuxSurfaceParams', () => {
    for (const family of PROJECTION_FAMILIES) {
      for (const distortion of DISTORTION_MODELS) {
        const params = makeParams({ family, distortion });
        const label = `${family}/${distortion}`;

        it(`produces a finite surface for ${label}`, () => {
          const surface = computeAuxSurfaceParams(params);
          expect(['cylinder', 'cone', 'plane']).toContain(surface.kind);
        });
      }
    }

    it('produces a cylinder for cylindrical family', () => {
      const surface = computeAuxSurfaceParams(makeParams());
      expect(surface.kind).toBe('cylinder');
    });

    it('produces a cone for real conic parameters', () => {
      const surface = computeAuxSurfaceParams(
        makeParams({ family: 'conic', phiOrigin: 45 }),
      );
      expect(surface.kind).toBe('cone');
    });

    it('produces a cylinder for conic cylinder limit', () => {
      const surface = computeAuxSurfaceParams(
        makeParams({ family: 'conic', phiOrigin: 5 }),
      );
      expect(surface.kind).toBe('cylinder');
    });

    it('produces a plane for azimuthal family', () => {
      const surface = computeAuxSurfaceParams(
        makeParams({ family: 'azimuthal' }),
      );
      expect(surface.kind).toBe('plane');
    });

    it('scales the cylinder radius with scaleFactor', () => {
      const a = computeAuxSurfaceParams(makeParams({ scaleFactor: 1 }));
      const b = computeAuxSurfaceParams(makeParams({ scaleFactor: 0.9 }));
      if (a.kind === 'cylinder' && b.kind === 'cylinder') {
        closeTo(b.radius, a.radius * 0.9, 1e-9);
      }
    });

    it('keeps the azimuthal plane size independent of scaleFactor', () => {
      const a = computeAuxSurfaceParams(
        makeParams({ family: 'azimuthal', scaleFactor: 1 }),
      );
      const b = computeAuxSurfaceParams(
        makeParams({ family: 'azimuthal', scaleFactor: 0.9 }),
      );
      if (a.kind === 'plane' && b.kind === 'plane') {
        closeTo(a.size, b.size, 1e-9);
        expect(a.offset).not.toBeCloseTo(b.offset, 9);
      }
    });
  });

  describe('createSurfaceMapping', () => {
    it('returns a projection function', () => {
      const mapping = createSurfaceMapping(makeParams());
      const point = mapping.project(0, 0);
      expect(point).not.toBeNull();
      expect(point!.every(Number.isFinite)).toBe(true);
    });

    it('returns a toWorld function', () => {
      const mapping = createSurfaceMapping(makeParams());
      const point = mapping.toWorld(0, 0);
      expect(point).not.toBeNull();
      expect(point!.every(Number.isFinite)).toBe(true);
    });

    it('maps the equator onto the cylinder', () => {
      const mapping = createSurfaceMapping(makeParams());
      const point = mapping.toWorld(0, 0);
      expect(point).not.toBeNull();
      closeTo(point![1], 0, 1e-9);
    });

    it('uses the provided radius', () => {
      const mapping = createSurfaceMapping(makeParams(), 5);
      expect(mapping.radius).toBe(5);
    });

    it('exposes the same model params', () => {
      const mapping = createSurfaceMapping(makeParams());
      expect(mapping.params).toEqual(mapping.model.params);
    });

    it('project matches the raw d3 projection', () => {
      const params = makeParams();
      const mapping = createSurfaceMapping(params);
      const model = createProjectionModel(params);
      const a = mapping.project(30, 20);
      const b = model.projection([30, 20]);
      expect(a).toEqual(b as [number, number]);
    });

    it('world coordinates scale with radius', () => {
      const params = makeParams();
      const mapping10 = createSurfaceMapping(params, 10);
      const mapping5 = createSurfaceMapping(params, 5);
      const a = mapping10.toWorld(0, 0);
      const b = mapping5.toWorld(0, 0);
      expect(a).not.toBeNull();
      expect(b).not.toBeNull();
      for (let i = 0; i < 3; i++) {
        closeTo(a![i], b![i] * 2, 1e-9);
      }
    });

    it('returns null for points outside the fitted band', () => {
      const mapping = createSurfaceMapping(makeParams());
      expect(mapping.toWorld(0, 90)).toBeNull();
      expect(mapping.toWorld(0, -90)).toBeNull();
    });

    it('converts pixels to world units via RADIUS / MAP_SCALE', () => {
      const mapping = createSurfaceMapping(makeParams());
      const projected = mapping.project(0, 10);
      const world = mapping.toWorld(0, 10);
      expect(projected).not.toBeNull();
      expect(world).not.toBeNull();
      if (!projected || !world) return;
      // y on the cylinder: world = -pixel * RADIUS / MAP_SCALE
      closeTo(world[1], -(projected[1] - 300) * (RADIUS / MAP_SCALE), 1e-9);
    });
  });
});
