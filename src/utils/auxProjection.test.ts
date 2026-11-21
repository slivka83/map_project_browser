import { describe, expect, it } from 'vitest';
import { RADIUS, degToRad } from '../constants/geometry';
import type { ProjectionParams } from '../domain/projection';
import { createSurfaceMapping } from './auxProjection';
import type { Vec3 } from './sphereGeometry';

const makeParams = (
  over: Partial<ProjectionParams> = {},
): ProjectionParams => ({
  family: 'conic',
  distortion: 'equalArea',
  lambda0: 0,
  phiOrigin: 45,
  scaleFactor: 1,
  ...over,
});

const azimuth = (point: Vec3) => Math.atan2(point[0], point[2]);
const radiusFromY = (point: Vec3) => Math.hypot(point[0], point[2]);

describe('createSurfaceMapping', () => {
  it('wraps a conic standard parallel around the full physical cone', () => {
    const mapping = createSurfaceMapping(makeParams());
    const point = mapping.toWorld(90, 45);
    expect(point).not.toBeNull();
    const value = point as Vec3;

    // The flat map is a sector, but the rolled cone is complete: longitude 90°
    // is physically at azimuth 90°, not at the sector angle n·90° ≈ 63.6°.
    expect(azimuth(value)).toBeCloseTo(Math.PI / 2, 9);
    expect(value[0]).toBeCloseTo(
      RADIUS * Math.cos(degToRad(45)),
      9,
    );
    expect(radiusFromY(value)).toBeCloseTo(
      RADIUS * Math.cos(degToRad(45)),
      9,
    );
    expect(value[1]).toBeCloseTo(RADIUS * Math.sin(degToRad(45)), 9);
  });

  it('uses physical longitude for every meridian of the cone', () => {
    const mapping = createSurfaceMapping(makeParams());
    for (const lon of [-180, -120, -60, 0, 60, 120, 180]) {
      const point = mapping.toWorld(lon, 45);
      expect(point, `lon ${lon}`).not.toBeNull();
      const actual = azimuth(point as Vec3);
      const expected = degToRad(lon);
      // Compare on the circle to handle ±180.
      expect(
        Math.abs(
          Math.atan2(
            Math.sin(actual - expected),
            Math.cos(actual - expected),
          ),
        ),
        `lon ${lon}`,
      ).toBeLessThan(1e-9);
    }
  });

  it('keeps a southern cone south of the equator and eastward-positive', () => {
    const mapping = createSurfaceMapping(makeParams({ phiOrigin: -45 }));
    const point = mapping.toWorld(90, -45);
    expect(point).not.toBeNull();
    const value = point as Vec3;
    expect(azimuth(value)).toBeCloseTo(Math.PI / 2, 9);
    expect(value[1]).toBeCloseTo(
      -RADIUS * Math.sin(degToRad(45)),
      9,
    );
    expect(radiusFromY(value)).toBeCloseTo(
      RADIUS * Math.cos(degToRad(45)),
      9,
    );
  });

  it('wraps a cylindrical standard parallel around the cylinder', () => {
    const mapping = createSurfaceMapping(
      makeParams({ family: 'cylindrical', phiOrigin: 30 }),
    );
    const point = mapping.toWorld(90, 30);
    expect(point).not.toBeNull();
    const value = point as Vec3;
    expect(azimuth(value)).toBeCloseTo(Math.PI / 2, 9);
    expect(radiusFromY(value)).toBeCloseTo(
      RADIUS * Math.cos(degToRad(30)),
      9,
    );
  });

  it('places the azimuthal tangent point on the plane centre', () => {
    const mapping = createSurfaceMapping(
      makeParams({
        family: 'azimuthal',
        distortion: 'equalArea',
        phiOrigin: 0,
      }),
    );
    const point = mapping.toWorld(0, 0);
    expect(point).not.toBeNull();
    const value = point as Vec3;
    expect(value[0]).toBeCloseTo(0, 9);
    expect(value[1]).toBeCloseTo(0, 9);
    expect(value[2]).toBeCloseTo(RADIUS, 9);
  });

  it('returns null outside the fitted region', () => {
    const conic = createSurfaceMapping(makeParams());
    expect(conic.toWorld(0, -60)).toBeNull();

    const cylinder = createSurfaceMapping(
      makeParams({ family: 'cylindrical', phiOrigin: 0 }),
    );
    expect(cylinder.toWorld(0, 90)).toBeNull();

    const plane = createSurfaceMapping(
      makeParams({ family: 'azimuthal', phiOrigin: 0 }),
    );
    expect(plane.toWorld(180, 0)).toBeNull();
    expect(plane.toWorld(0, 89)).not.toBeNull();
  });

  it('normalizes out-of-range direct parameters', () => {
    const mapping = createSurfaceMapping(
      makeParams({
        lambda0: 300,
        phiOrigin: 120,
        scaleFactor: 5,
      }),
    );
    expect(mapping.params.lambda0).toBe(180);
    // A conic standard parallel is limited to ±85°.
    expect(mapping.params.phiOrigin).toBe(85);
    expect(mapping.params.scaleFactor).toBe(1.1);
  });
});
