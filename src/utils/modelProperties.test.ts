// Distortion properties of the nine (семейство × матмодель) models, checked
// against their defining property with independent formulas.
//
// Each model is normalized to MAP_SCALE at its reference latitude, and each
// advertises one further property that both the «Искажение площади» label and
// the whole 3D figure depend on:
//
//   conformality — the local metric is isotropic: equal scales in every
//     direction and no shear, everywhere;
//   equal area   — the local area scale is constant, MAP_SCALE², everywhere;
//   equidistance — MAP_SCALE along meridians for the band families, and every
//     distance from the tangent point preserved for the azimuthal family.

import { describe, expect, it } from 'vitest';
import { MAP_SCALE, degToRad } from '../constants/geometry';
import type {
  DistortionModel,
  ProjectionFamily,
  ProjectionParams,
} from '../domain/projection';
import { createProjectionModel } from './projection';

const FAMILIES: ProjectionFamily[] = ['cylindrical', 'conic', 'azimuthal'];
const MODELS: DistortionModel[] = ['conformal', 'equalArea', 'equidistant'];

const base: ProjectionParams = {
  family: 'cylindrical',
  distortion: 'conformal',
  lambda0: 27.5,
  phiOrigin: 0,
  scaleFactor: 1,
};

type Project = (point: [number, number]) => [number, number] | null;

/**
 * Local metric of the (lon, lat) frame mapped by `project`: `eastScale` and
 * `northScale` are map units per unit true distance, `shear` their dot product
 * and `area` their cross product (the local area scale).
 */
function metric(project: Project, lon: number, lat: number) {
  const eps = 1e-3; // degrees; central differences keep the error atO(step²)
  const go = (l: number, p: number): [number, number] => {
    const point = project([l, p]);
    if (!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
      throw new Error(`projection failed at ${l},${p}`);
    }
    return point;
  };
  const step = degToRad(eps);
  const lonStep = 2 * step * Math.cos(degToRad(lat));
  const east = [
    (go(lon + eps, lat)[0] - go(lon - eps, lat)[0]) / lonStep,
    (go(lon + eps, lat)[1] - go(lon - eps, lat)[1]) / lonStep,
  ];
  const north = [
    (go(lon, lat + eps)[0] - go(lon, lat - eps)[0]) / (2 * step),
    (go(lon, lat + eps)[1] - go(lon, lat - eps)[1]) / (2 * step),
  ];
  const E = east[0] * east[0] + east[1] * east[1];
  const G = north[0] * north[0] + north[1] * north[1];
  const F = east[0] * north[0] + east[1] * north[1];
  return {
    eastScale: Math.sqrt(E),
    northScale: Math.sqrt(G),
    shear: F,
    // |a × b| = sqrt(EG − F²) for two planar vectors.
    area: Math.sqrt(Math.max(0, E * G - F * F)),
  };
}

// Away from the poles and from every projection singularity.
const samples: Array<[number, number]> = [
  [17.5, 10],
  [17.5, -35],
  [-52.5, 60],
  [120, -5],
  [-140, 25],
];

describe('distortion properties of the nine models', () => {
  it('is isotropic everywhere for every conformal model', () => {
    for (const family of FAMILIES) {
      for (const phiOrigin of [0, 45, -45, 70]) {
        const params = {
          ...base,
          family,
          distortion: 'conformal' as const,
          phiOrigin,
        };
        const { projection } = createProjectionModel(params);
        for (const [offset, lat] of samples) {
          const m = metric(projection as Project, params.lambda0 + offset, lat);
          expect(m.eastScale).toBeGreaterThan(0);
          expect(
            Math.abs(m.eastScale - m.northScale) / m.northScale,
          ).toBeLessThan(1e-6);
          // No shear either: isotropy is more than two equal scales.
          expect(
            Math.abs(m.shear) / (m.eastScale * m.northScale),
          ).toBeLessThan(1e-6);
        }
      }
    }
  });

  it('keeps a constant local area scale for every equal-area model', () => {
    for (const family of FAMILIES) {
      for (const phiOrigin of [0, 45, -45, 70]) {
        const params = {
          ...base,
          family,
          distortion: 'equalArea' as const,
          phiOrigin,
        };
        const { projection } = createProjectionModel(params);
        for (const [offset, lat] of samples) {
          const m = metric(projection as Project, params.lambda0 + offset, lat);
          expect(
            Math.abs(m.area - MAP_SCALE ** 2) / MAP_SCALE ** 2,
          ).toBeLessThan(1e-6);
        }
      }
    }
  });

  it('preserves the promised distances for every equidistant model', () => {
    for (const family of FAMILIES) {
      const phiOrigin = family === 'azimuthal' ? 30 : 45;
      const params = {
        ...base,
        family,
        distortion: 'equidistant' as const,
        phiOrigin,
      };
      const { projection } = createProjectionModel(params);
      const go = (lon: number, lat: number): [number, number] =>
        projection([lon, lat]) as [number, number];

      if (family === 'azimuthal') {
        // Distances from the tangent point are preserved.
        const centre = go(params.lambda0, params.phiOrigin);
        for (const [offset, lat] of samples) {
          const point = go(params.lambda0 + offset, lat);
          const mapped = Math.hypot(
            point[0] - centre[0],
            point[1] - centre[1],
          );
          const cos =
            Math.sin(degToRad(phiOrigin)) * Math.sin(degToRad(lat)) +
            Math.cos(degToRad(phiOrigin)) *
              Math.cos(degToRad(lat)) *
              Math.cos(degToRad(offset));
          const truth = Math.acos(Math.min(1, Math.max(-1, cos))) * MAP_SCALE;
          expect(Math.abs(mapped - truth) / truth).toBeLessThan(1e-6);
        }
      } else {
        // Meridian distances are preserved.
        for (const [, lat] of samples) {
          const m = metric(projection as Project, params.lambda0, lat);
          expect(
            Math.abs(m.northScale - MAP_SCALE) / MAP_SCALE,
          ).toBeLessThan(1e-6);
        }
      }
    }
  });

  it('equals MAP_SCALE at the reference latitude of every model', () => {
    for (const family of FAMILIES) {
      for (const distortion of MODELS) {
        const params = {
          ...base,
          family,
          distortion,
          phiOrigin: family === 'azimuthal' ? 25 : 40,
        };
        const model = createProjectionModel(params);
        const m = metric(
          model.projection as Project,
          model.params.lambda0,
          model.referenceLatitude,
        );
        expect(Math.abs(m.eastScale - MAP_SCALE) / MAP_SCALE).toBeLessThan(
          1e-6,
        );
        expect(Math.abs(m.northScale - MAP_SCALE) / MAP_SCALE).toBeLessThan(
          1e-6,
        );
      }
    }
  });
});
