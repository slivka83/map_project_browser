// Cross-module geometric invariants.
//
// The 2D map, the 3D auxiliary surface, the wireframe and the ray fan are
// four views of the same projection. These tests pin down the relations
// between them, so a change in one module cannot silently break the others:
//
//   * at the standard parallel the map is *isometric* to the surface it is
//     developed on — the map's local horizontal scale there equals the
//     surface's radius, and the map's radial distance from the sector's apex
//     equals the slant distance along the cone's generator;
//   * the intersection rings lie on the globe *and* on the surface;
//   * the ray fan starts on the globe and ends on the surface;
//   * the 3D wireframe uses the same meridians as the 2D map;
//   * the distortion metric measures the region the map is actually fitted to.

import { describe, expect, it } from 'vitest';
import {
  MAP_SCALE,
  RADIUS,
  degToRad,
} from '../constants/geometry';
import type { ProjectionParams } from '../domain/projection';
import {
  createProjectionModel,
  getD3Projection,
  type LatitudeBand,
} from './projection';
import {
  createSurfaceMapping,
  computeAuxSurfaceParams,
} from './auxProjection';
import { computeAuxGraticule, computeAuxSphereIntersections } from './auxSurface';
import { computeCentralMeridianRays } from './rays';
import { areaDistortionSampleLatitudes } from './areaDistortion';
import type { Vec3 } from './sphereGeometry';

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

const radiusFromY = (point: Vec3) => Math.hypot(point[0], point[2]);

const azimuth = (point: Vec3) => Math.atan2(point[0], point[2]);

/** Width of the flat map between two longitudes, in world units. */
function mapWidthBetween(
  params: ProjectionParams,
  lat: number,
  lonA: number,
  lonB: number,
): number {
  const projection = getD3Projection(params);
  const a = projection([lonA, lat]) as [number, number];
  const b = projection([lonB, lat]) as [number, number];
  return Math.abs(b[0] - a[0]) * (RADIUS / MAP_SCALE);
}

/**
 * Local horizontal scale of the flat map at (lon, lat): world units per radian
 * of longitude. Measured with a central difference over one degree.
 */
function mapHorizontalScale(
  params: ProjectionParams,
  lon: number,
  lat: number,
): number {
  const projection = getD3Projection(params);
  const half = 0.25;
  const a = projection([lon - half, lat]) as [number, number];
  const b = projection([lon + half, lat]) as [number, number];
  const perDegree = Math.abs(b[0] - a[0]) * (RADIUS / MAP_SCALE);
  return perDegree / ((2 * half * Math.PI) / 180);
}

describe('the map is isometric to the auxiliary surface at the standard parallel', () => {
  it('wraps the cylinder exactly at its standard parallel', () => {
    for (const distortion of ['conformal', 'equalArea', 'equidistant'] as const) {
      for (const phiOrigin of [0, 30, 60, 85]) {
        const params = makeParams({
          family: 'cylindrical',
          distortion,
          phiOrigin,
        });
        const surface = computeAuxSurfaceParams(params);
        expect(surface.kind, `${distortion}/${phiOrigin}`).toBe('cylinder');
        if (surface.kind !== 'cylinder') continue;

        // The map's width at the standard parallel is 2π·cos φ₀·R; the
        // cylinder's circumference is 2π·R·cos φ₀·s. At s = 1 they must be
        // equal, otherwise the map would be stretched around the cylinder.
        const width = mapWidthBetween(params, phiOrigin, -180, 180);
        closeTo(width, 2 * Math.PI * surface.radius, 1e-6);

        // The local horizontal scale of the map equals the cylinder's radius:
        // the map is not stretched where it touches the standard parallel.
        closeTo(
          mapHorizontalScale(params, params.lambda0, phiOrigin),
          surface.radius,
          1e-5,
        );
      }
    }
  });

  it('wraps the cone exactly at its tangent circle', () => {
    for (const distortion of ['conformal', 'equalArea', 'equidistant'] as const) {
      for (const phiOrigin of [15, 45, 75, -30, -60]) {
        const params = makeParams({
          family: 'conic',
          distortion,
          phiOrigin,
        });
        const surface = computeAuxSurfaceParams(params);
        expect(surface.kind, `${distortion}/${phiOrigin}`).toBe('cone');
        if (surface.kind !== 'cone') continue;

        const tangentRadius =
          Math.abs(surface.apexY - surface.tangentY) *
          Math.tan(surface.standardParallelRad);

        // The sector's edge is the whole circumference of the tangent circle:
        // the flat map is the development of the cone, so its angular span
        // (n·2π) must match the physical longitude (2π).
        const coneConstant = Math.sin(surface.standardParallelRad);
        const sectorArc = mapHorizontalScale(params, params.lambda0, phiOrigin);
        closeTo(sectorArc, tangentRadius, 1e-4);

        // The map's full width at the standard parallel is the chord of the
        // sector, whose length follows from the same radius.
        const width = mapWidthBetween(params, phiOrigin, -180, 180);
        const sectorRadius = sectorArc / coneConstant;
        const chord = 2 * sectorRadius * Math.sin(Math.PI * coneConstant);
        closeTo(width, chord, 1e-4);
      }
    }
  });

  it('maps the plane isometrically at the tangent point', () => {
    for (const distortion of ['conformal', 'equalArea', 'equidistant'] as const) {
      const params = makeParams({
        family: 'azimuthal',
        distortion,
        phiOrigin: 25,
        lambda0: 10,
      });
      const surface = computeAuxSurfaceParams(params);
      expect(surface.kind).toBe('plane');
      if (surface.kind !== 'plane') continue;

      const mapping = createSurfaceMapping(params);
      // A tangent plane is isometric to the sphere at the contact point: the
      // map's distance from the tangent point equals the true arc distance.
      for (const [dLon, dLat] of [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ] as const) {
        const point = mapping.toWorld(10 + dLon, 25 + dLat);
        if (!point) throw new Error('point outside the fitted region');
        const delta: Vec3 = [
          point[0] - surface.center[0],
          point[1] - surface.center[1],
          point[2] - surface.center[2],
        ];
        const planeDistance = Math.hypot(
          delta[0] * surface.east[0] +
            delta[1] * surface.east[1] +
            delta[2] * surface.east[2],
          delta[0] * surface.north[0] +
            delta[1] * surface.north[1] +
            delta[2] * surface.north[2],
        );
        // The true distance on the sphere, in world units.
        const trueDistance =
          RADIUS *
          Math.acos(
            Math.sin(degToRad(25)) * Math.sin(degToRad(25 + dLat)) +
              Math.cos(degToRad(25)) *
                Math.cos(degToRad(25 + dLat)) *
                Math.cos(degToRad(dLon)),
          );
        closeTo(planeDistance, trueDistance, 1e-4);
      }
    }
  });

  it('turns the map’s radial distance into the cone’s slant distance', () => {
    // The flat conic map is a sector; its radial coordinate *is* the slant
    // distance along the cone's generator. If the 3D figure used anything else
    // (for instance the raw vertical distance), the cone would no longer be
    // the development of the map.
    for (const distortion of ['conformal', 'equalArea', 'equidistant'] as const) {
      for (const phiOrigin of [15, 30, 45, 60, 85]) {
        const params = makeParams({
          family: 'conic',
          distortion,
          phiOrigin,
        });
        const surface = computeAuxSurfaceParams(params);
        if (surface.kind !== 'cone') continue;
        const mapping = createSurfaceMapping(params);
        const projection = getD3Projection(params);

        const anchor = projection([0, phiOrigin]) as [number, number];
        const other = projection([0, phiOrigin - 10]) as [number, number];
        const flatRadial = Math.abs(other[1] - anchor[1]) * (RADIUS / MAP_SCALE);

        const a = mapping.toWorld(0, phiOrigin);
        const b = mapping.toWorld(0, phiOrigin - 10);
        if (!a || !b) throw new Error('point outside the fitted region');
        const slantA =
          Math.abs(surface.apexY - a[1]) / Math.cos(surface.standardParallelRad);
        const slantB =
          Math.abs(surface.apexY - b[1]) / Math.cos(surface.standardParallelRad);

        closeTo(Math.abs(slantB - slantA), flatRadial, 1e-6);
      }
    }
  });
});

describe('the 3D figure describes the same geometry as the globe', () => {
  it('draws the intersection rings on the globe and on the surface', () => {
    const cases: ProjectionParams[] = [
      makeParams({
        family: 'cylindrical',
        distortion: 'conformal',
        phiOrigin: 30,
      }),
      makeParams({
        family: 'cylindrical',
        distortion: 'equalArea',
        phiOrigin: 0,
      }),
      makeParams({
        family: 'conic',
        distortion: 'conformal',
        phiOrigin: 45,
      }),
      makeParams({
        family: 'conic',
        distortion: 'equidistant',
        phiOrigin: -45,
      }),
      makeParams({
        family: 'conic',
        distortion: 'equalArea',
        phiOrigin: 30,
      }),
      makeParams({
        family: 'azimuthal',
        distortion: 'equalArea',
        phiOrigin: 20,
      }),
    ];

    for (const params of cases) {
      const surface = computeAuxSurfaceParams(params);
      const rings = computeAuxSphereIntersections(params);
      for (const ring of rings) {
        for (const [x, y, z] of ring) {
          closeTo(Math.hypot(x, y, z), RADIUS, 1e-6);
          if (surface.kind === 'cylinder') {
            closeTo(Math.hypot(x, z), surface.radius, 1e-6);
          } else if (surface.kind === 'cone') {
            closeTo(
              Math.hypot(x, z),
              Math.abs(surface.apexY - y) *
                Math.tan(surface.standardParallelRad),
              1e-6,
            );
          } else if (surface.offset > 0) {
            // The immersed plane really cuts the globe: the circle lies in
            // the plane, at the plane's distance from the sphere's centre.
            const distance =
              x * surface.normal[0] +
              y * surface.normal[1] +
              z * surface.normal[2];
            closeTo(distance, RADIUS - surface.offset, 1e-6);
          } else {
            // A tangent plane touches the globe at a single point; the marker
            // is a small circle *on the sphere* around that contact point.
            const dot =
              x * surface.normal[0] +
              y * surface.normal[1] +
              z * surface.normal[2];
            closeTo(dot, RADIUS * Math.cos(degToRad(4)), 1e-6);
          }
        }
      }
    }
  });

  it('starts every ray on the globe and ends it on the surface', () => {
    for (const params of [
      makeParams({ family: 'cylindrical', distortion: 'conformal' }),
      makeParams({ family: 'conic', distortion: 'equidistant', phiOrigin: 45 }),
      makeParams({ family: 'azimuthal', distortion: 'equalArea' }),
    ]) {
      const surface = computeAuxSurfaceParams(params);
      const rays = computeCentralMeridianRays(params);
      expect(rays.length).toBeGreaterThan(1);
      for (const [start, end] of rays) {
        closeTo(Math.hypot(start[0], start[1], start[2]), RADIUS, 1e-9);
        if (surface.kind === 'cylinder') {
          closeTo(radiusFromY(end), surface.radius, 1e-9);
        } else if (surface.kind === 'cone') {
          closeTo(
            radiusFromY(end),
            Math.abs(surface.apexY - end[1]) *
              Math.tan(surface.standardParallelRad),
            1e-9,
          );
        } else {
          const distance =
            end[0] * surface.normal[0] +
            end[1] * surface.normal[1] +
            end[2] * surface.normal[2];
          closeTo(distance, RADIUS - surface.offset, 1e-9);
        }
      }
    }
  });

  it('uses the same meridians as the 2D map', () => {
    for (const params of [
      makeParams({
        family: 'cylindrical',
        distortion: 'conformal',
        phiOrigin: 30,
      }),
      makeParams({
        family: 'conic',
        distortion: 'equidistant',
        phiOrigin: 45,
      }),
    ]) {
      const model = createProjectionModel(params);
      const { meridians } = computeAuxGraticule(params);
      const angles = meridians.map((line) => azimuth(line[0]));

      // The 3D wireframe draws meridians every 30° starting at the central
      // meridian; the 2D map draws them every 10° from the same meridian.
      for (const offset of [0, 30, 60, -30, -60]) {
        const expected = degToRad(model.params.lambda0 + offset);
        expect(
          angles.some(
            (angle) =>
              Math.abs(
                Math.atan2(
                  Math.sin(angle - expected),
                  Math.cos(angle - expected),
                ),
              ) < 1e-9,
          ),
          `${offset}°`,
        ).toBe(true);
      }
    }
  });
});

describe('the distortion metric measures the fitted region', () => {
  it('samples the outer rows of the fitted band', () => {
    for (const params of [
      makeParams({ family: 'cylindrical' }),
      makeParams({ family: 'conic', phiOrigin: 45 }),
      makeParams({ family: 'conic', phiOrigin: -45 }),
    ]) {
      const model = createProjectionModel(params);
      const band = model.band as LatitudeBand;
      const latitudes = areaDistortionSampleLatitudes(model);
      expect(latitudes.length).toBeGreaterThan(0);
      // The first and the last sample must sit within half a cell of the
      // band's edges: the rows with the largest distortion are measured too.
      expect(latitudes[0]).toBeLessThanOrEqual(band.minLat + 0.5);
      expect(latitudes[0]).toBeGreaterThanOrEqual(band.minLat);
      expect(latitudes[latitudes.length - 1]).toBeGreaterThanOrEqual(
        band.maxLat - 0.5,
      );
      expect(latitudes[latitudes.length - 1]).toBeLessThanOrEqual(band.maxLat);
    }
  });

  it('reports the reference latitude as the point of true local scale', () => {
    for (const family of ['cylindrical', 'conic', 'azimuthal'] as const) {
      for (const distortion of [
        'conformal',
        'equalArea',
        'equidistant',
      ] as const) {
        const phiOrigin =
          family === 'conic' ? 45 : family === 'azimuthal' ? 25 : 30;
        const params = makeParams({ family, distortion, phiOrigin });
        const model = createProjectionModel(params);
        const projection = model.projection;

        const h = 1e-5;
        const centre = projection([
          model.params.lambda0,
          model.referenceLatitude,
        ]) as [number, number];
        const east = projection([
          model.params.lambda0 + h,
          model.referenceLatitude,
        ]) as [number, number];
        const north = projection([
          model.params.lambda0,
          model.referenceLatitude + h,
        ]) as [number, number];

        const cosLat = Math.cos(degToRad(model.referenceLatitude));
        const trueEast = (h * Math.PI / 180) * cosLat;
        const trueNorth = (h * Math.PI) / 180;

        // The projected distance is in pixels: the ratio to the true distance
        // is the nominal scale MAP_SCALE at the reference point.
        if (Math.abs(cosLat) > 1e-6) {
          closeTo(
            Math.hypot(east[0] - centre[0], east[1] - centre[1]) / trueEast,
            MAP_SCALE,
            1e-2,
          );
        }
        closeTo(
          Math.hypot(north[0] - centre[0], north[1] - centre[1]) / trueNorth,
          MAP_SCALE,
          1e-2,
        );
      }
    }
  });

  it('keeps the model’s landmarks consistent with the domain policy', () => {
    for (const family of ['cylindrical', 'conic', 'azimuthal'] as const) {
      for (const phiOrigin of [0, 5, 10, 45, 85, 90, -45]) {
        const model = createProjectionModel(
          makeParams({ family, phiOrigin }),
        );
        if (family === 'azimuthal') {
          expect(model.standardParallelDeg).toBeNull();
          expect(model.band).toBeNull();
          expect(model.capRadiusDeg).toBe(100);
          expect(model.referenceLatitude).toBe(phiOrigin);
        } else {
          expect(model.capRadiusDeg).toBeNull();
          expect(model.band).not.toBeNull();
          expect(
            Math.abs(model.standardParallelDeg as number),
          ).toBeLessThanOrEqual(85);
        }
        // A southern cone keeps its sign everywhere.
        if (family === 'conic' && Math.abs(phiOrigin) >= 10) {
          expect(Math.sign(model.referenceLatitude)).toBe(Math.sign(phiOrigin));
          expect(Math.sign(model.anchorLatitude)).toBe(Math.sign(phiOrigin));
        }
      }
    }
  });
});

describe('the reference latitude is documented consistently', () => {
  it('uses the magnitude of the standard parallel for a cylinder', () => {
    const model = createProjectionModel(
      makeParams({ family: 'cylindrical', phiOrigin: -30 }),
    );
    // The cylinder is symmetric: the reference parallel is |φ₀|, while the
    // map stays anchored at the equator.
    expect(model.referenceLatitude).toBe(30);
    expect(model.anchorLatitude).toBe(0);
  });

  it('anchors the conic map at the tangent circle', () => {
    const model = createProjectionModel(
      makeParams({ family: 'conic', phiOrigin: -40 }),
    );
    expect(model.referenceLatitude).toBe(-40);
    expect(model.anchorLatitude).toBe(-40);
  });
});
