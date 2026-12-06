import { describe, it, expect } from 'vitest';
import {
  AUX_SIZE_MARGIN,
  CONE_MAX_RADIUS_FACTOR,
  CYLINDER_MIN_HEIGHT_FACTOR,
  RADIUS,
  degToRad,
  radToDeg,
} from '../constants/geometry';
import {
  circlePoints,
  computeCone,
  computeCylinder,
  computeTangentBasis,
  coneRadiusAt,
  coneRadiusAtHeight,
  coneSphereIntersections,
  greatCircleArc,
  lonLatToVec3,
  polylineSegments,
  type Vec3,
} from './sphereGeometry';
import { isConicCylinderLimit } from '../domain/parallels';

const closeTo = (a: number, b: number, eps = 1e-6) =>
  expect(Math.abs(a - b)).toBeLessThan(eps);

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);

describe('lonLatToVec3', () => {
  it('puts lon 0 / lat 0 on +Z (facing the default camera)', () => {
    const [x, y, z] = lonLatToVec3(0, 0);
    closeTo(x, 0);
    closeTo(y, 0);
    closeTo(z, RADIUS);
  });

  it('puts east (lon +90) on +X', () => {
    const [x, y, z] = lonLatToVec3(90, 0);
    closeTo(x, RADIUS);
    closeTo(y, 0);
    closeTo(z, 0);
  });

  it('puts the north pole on +Y and the south pole on -Y', () => {
    closeTo(lonLatToVec3(0, 90)[1], RADIUS);
    closeTo(lonLatToVec3(123, -90)[1], -RADIUS);
  });

  it('treats +180 and -180 identically', () => {
    const a = lonLatToVec3(180, 30);
    const b = lonLatToVec3(-180, 30);
    for (let i = 0; i < 3; i++) closeTo(a[i], b[i], 1e-9);
  });

  it('always lies on the requested sphere', () => {
    for (const [lon, lat] of [[0, 0], [123, -45], [-77, 60], [360, 0]]) {
      closeTo(norm(lonLatToVec3(lon, lat, 2.5)), 2.5, 1e-9);
    }
  });
});

describe('greatCircleArc', () => {
  it('subdivides a long edge along the sphere instead of a chord', () => {
    const start = lonLatToVec3(170, 80);
    const end = lonLatToVec3(-170, 80);
    const arc = greatCircleArc(start, end);
    expect(arc.length).toBeGreaterThan(2);
    for (const point of arc) {
      closeTo(norm(point), RADIUS, 1e-9);
    }

    const middle = arc[Math.floor(arc.length / 2)];
    const lon = radToDeg(Math.atan2(middle[0], middle[2]));
    const lat = radToDeg(Math.asin(middle[1] / RADIUS));
    expect(Math.abs(Math.abs(lon) - 180)).toBeLessThan(1e-6);
    // A geodesic between two high-latitude points bulges slightly poleward.
    expect(lat).toBeGreaterThan(80);
    expect(lat).toBeLessThan(81);
  });

  it('keeps a short edge as a single segment', () => {
    const start = lonLatToVec3(0, 0);
    const end = lonLatToVec3(1, 0);
    expect(greatCircleArc(start, end)).toEqual([start, end]);
  });

  it('does not invent a great circle for antipodal or invalid input', () => {
    const north = lonLatToVec3(0, 90);
    const south = lonLatToVec3(0, -90);
    expect(greatCircleArc(north, south)).toEqual([north, south]);
    expect(greatCircleArc([0, 0, 0], south)).toEqual([[0, 0, 0], south]);
  });
});

describe('computeTangentBasis', () => {
  it('is the standard east/north/up frame at the prime meridian', () => {
    const basis = computeTangentBasis(0, 0);
    closeTo(basis.normal[2], 1);
    closeTo(basis.east[0], 1);
    closeTo(basis.north[1], 1);
  });

  it('is orthonormal and outward at arbitrary points', () => {
    for (const [lon, lat] of [[0, 0], [60, 30], [-120, -45], [0, 90], [0, -90]]) {
      const basis = computeTangentBasis(lon, lat);
      for (const vector of [basis.normal, basis.east, basis.north]) {
        closeTo(norm(vector), 1, 1e-9);
      }
      closeTo(dot(basis.normal, basis.east), 0, 1e-9);
      closeTo(dot(basis.normal, basis.north), 0, 1e-9);
      closeTo(dot(basis.east, basis.north), 0, 1e-9);

      const point = lonLatToVec3(lon, lat, 1);
      closeTo(dot(basis.normal, point), 1, 1e-9);
    }
  });

  it('falls back to the sphere radius for a non-positive radius', () => {
    expect(computeTangentBasis(10, 20, 0)).toEqual(
      computeTangentBasis(10, 20, RADIUS),
    );
    expect(computeTangentBasis(10, 20, Number.NaN)).toEqual(
      computeTangentBasis(10, 20, RADIUS),
    );
  });

  it('keeps east/north/up right-handed', () => {
    const basis = computeTangentBasis(25, 40);
    const crossEN: Vec3 = [
      basis.east[1] * basis.north[2] - basis.east[2] * basis.north[1],
      basis.east[2] * basis.north[0] - basis.east[0] * basis.north[2],
      basis.east[0] * basis.north[1] - basis.east[1] * basis.north[0],
    ];
    for (let i = 0; i < 3; i++) closeTo(crossEN[i], basis.normal[i], 1e-9);
  });

  it('orients the polar basis along the requested meridian', () => {
    const atZero = computeTangentBasis(0, 90);
    expect(atZero.normal[1]).toBeCloseTo(1, 12);
    closeTo(atZero.east[0], 1, 1e-12);
    closeTo(atZero.east[2], 0, 1e-12);
    closeTo(atZero.north[0], 0, 1e-12);
    closeTo(atZero.north[2], -1, 1e-12);

    const atNinety = computeTangentBasis(90, 90);
    closeTo(atNinety.east[0], 0, 1e-12);
    closeTo(atNinety.east[2], -1, 1e-12);
    closeTo(atNinety.north[0], -1, 1e-12);
    closeTo(atNinety.north[2], 0, 1e-12);
  });

  it('remains a right-handed frame at both poles', () => {
    for (const [lon, lat] of [[0, 90], [45, 90], [0, -90], [120, -90]]) {
      const basis = computeTangentBasis(lon, lat);
      const crossEN: Vec3 = [
        basis.east[1] * basis.north[2] - basis.east[2] * basis.north[1],
        basis.east[2] * basis.north[0] - basis.east[0] * basis.north[2],
        basis.east[0] * basis.north[1] - basis.east[1] * basis.north[0],
      ];
      for (let i = 0; i < 3; i++) closeTo(crossEN[i], basis.normal[i], 1e-9);
    }
  });
});

describe('circlePoints', () => {
  it('returns a closed circle at constant height and radius', () => {
    const points = circlePoints(5, 2, 8);
    expect(points).toHaveLength(9);
    for (const [x, y, z] of points) {
      closeTo(Math.hypot(x, z), 5, 1e-9);
      closeTo(y, 2, 1e-9);
    }
    for (let i = 0; i < 3; i++) closeTo(points[0][i], points[8][i], 1e-9);
  });

  it('never divides by zero when the segment count is invalid', () => {
    const points = circlePoints(5, 2, 0);
    expect(points).toHaveLength(2);
    for (const [x, y, z] of points) {
      expect([x, y, z].every(Number.isFinite)).toBe(true);
    }
  });

  it('falls back to the default segment count for NaN', () => {
    expect(circlePoints(5, 2, Number.NaN)).toHaveLength(97);
  });
});

describe('computeCylinder', () => {
  it('is tangent at the equator when the standard parallel is 0', () => {
    const cylinder = computeCylinder(0, 1);
    closeTo(cylinder.radius, RADIUS, 1e-9);
    expect(cylinder.standardParallelDeg).toBe(0);
  });

  it('is secant at ±φ and scales with scaleFactor', () => {
    const cylinder = computeCylinder(45, 1);
    closeTo(cylinder.radius, RADIUS * Math.cos(degToRad(45)), 1e-9);

    const immersed = computeCylinder(45, 0.9);
    closeTo(immersed.radius, cylinder.radius * 0.9, 1e-9);
  });

  it('clamps near-polar standard parallels', () => {
    const cylinder = computeCylinder(90, 1);
    expect(cylinder.standardParallelDeg).toBe(85);
    expect(cylinder.radius).toBeGreaterThan(0);
  });

  it('grows with the map it has to hold and keeps its minimum size', () => {
    const minimum = CYLINDER_MIN_HEIGHT_FACTOR * RADIUS;
    expect(computeCylinder(0, 1).height).toBeCloseTo(minimum, 9);
    // A 60-world-unit tall map needs 60·margin, not the fixed minimum.
    expect(computeCylinder(0, 1, RADIUS, 60).height).toBeCloseTo(
      60 * AUX_SIZE_MARGIN,
      9,
    );
    // A map shorter than the minimum (or an invalid request) keeps it.
    expect(computeCylinder(0, 1, RADIUS, 4).height).toBeCloseTo(minimum, 9);
    expect(
      computeCylinder(0, 1, RADIUS, Number.NaN).height,
    ).toBeCloseTo(minimum, 9);
    expect(computeCylinder(0, 1, RADIUS, -20).height).toBeCloseTo(
      minimum,
      9,
    );
  });
});

describe('computeCone', () => {
  it('returns null in the cylinder limit', () => {
    expect(computeCone(0, 1)).toBeNull();
    expect(computeCone(9.99, 1)).toBeNull();
    expect(isConicCylinderLimit(0)).toBe(true);
    expect(isConicCylinderLimit(10)).toBe(false);
  });

  it('builds a northern tangent cone at φ', () => {
    const cone = computeCone(45, 1);
    expect(cone).not.toBeNull();
    if (!cone) return;
    closeTo(cone.standardParallelRad, degToRad(45), 1e-12);
    expect(cone.sign).toBe(1);
    closeTo(cone.apexY, RADIUS / Math.sin(degToRad(45)), 1e-9);
    expect(cone.baseY).toBeLessThan(0);
    expect(cone.baseRadius).toBeGreaterThan(0);
    closeTo(cone.tangentY, RADIUS * Math.sin(degToRad(45)), 1e-9);
  });

  it('builds a southern tangent cone at -φ', () => {
    const cone = computeCone(-45, 1);
    expect(cone).not.toBeNull();
    if (!cone) return;
    expect(cone.sign).toBe(-1);
    expect(cone.apexY).toBeLessThan(0);
    expect(cone.baseY).toBeGreaterThan(0);
    closeTo(cone.tangentY, -RADIUS * Math.sin(degToRad(45)), 1e-9);
  });

  it('shifts the cone for immersion (sf < 1 → secant, sf > 1 → detached)', () => {
    const tangent = computeCone(45, 1);
    const immersed = computeCone(45, 0.9);
    const detached = computeCone(45, 1.1);
    expect(tangent && immersed && detached).toBeTruthy();
    if (!tangent || !immersed || !detached) return;

    expect(immersed.apexY).toBeLessThan(tangent.apexY);
    expect(detached.apexY).toBeGreaterThan(tangent.apexY);
    expect(coneSphereIntersections(tangent)).toHaveLength(1);
    expect(coneSphereIntersections(immersed)).toHaveLength(2);
    expect(coneSphereIntersections(detached)).toHaveLength(0);
  });

  it('truncates near-polar cones to a finite cap', () => {
    const cone = computeCone(85, 1);
    expect(cone).not.toBeNull();
    if (!cone) return;
    expect(cone.baseRadius).toBeLessThanOrEqual(2.6 * RADIUS + 1e-9);
    expect(cone.height).toBeLessThan(2.6 * RADIUS);
  });

  it('clamps standard parallels beyond ±85', () => {
    const cone = computeCone(90, 1);
    expect(cone).not.toBeNull();
    if (!cone) return;
    expect(cone.standardParallelDeg).toBe(85);
  });

  it('normalizes out-of-range direct inputs', () => {
    expect(computeCone(120, 5)).toEqual(computeCone(90, 1.1));
    expect(computeCylinder(-120, 5)).toEqual(computeCylinder(85, 1.1));
  });

  it('grows with the map reach but never past the radius cap', () => {
    const base = computeCone(45, 1);
    const long = computeCone(45, 1, RADIUS, 50);
    expect(base && long).toBeTruthy();
    if (!base || !long) return;

    expect(long.height).toBeGreaterThan(base.height);
    expect(long.baseRadius).toBeGreaterThan(base.baseRadius);
    // The reach is measured on the tangent circle, so it is shift-invariant:
    // immersion moves apex and tangent circle together.
    const shifted = computeCone(45, 0.9, RADIUS, 50);
    expect(shifted).not.toBeNull();
    if (shifted) {
      expect(shifted.height).toBeCloseTo(long.height, 9);
      expect(shifted.baseRadius).toBeCloseTo(long.baseRadius, 9);
    }

    // The hard cap still wins over an absurd request.
    const capped = computeCone(85, 1, RADIUS, 1e6);
    expect(capped).not.toBeNull();
    if (capped) {
      expect(capped.baseRadius).toBeLessThanOrEqual(
        CONE_MAX_RADIUS_FACTOR * RADIUS + 1e-9,
      );
      expect(capped.height).toBeLessThanOrEqual(
        (CONE_MAX_RADIUS_FACTOR * RADIUS) /
          Math.tan(degToRad(85)) +
          1e-9,
      );
    }

    // Invalid requests never change the geometry.
    expect(computeCone(45, 1, RADIUS, Number.NaN)).toEqual(base);
    expect(computeCone(45, 1, RADIUS, -10)).toEqual(base);
  });

  it('converts the map drop from a generator distance to an axial one', () => {
    // `mapDrop` is measured along the cone's generator (the flat map's radial
    // coordinate). The cone's axial extent past the tangent circle must be
    // drop·cos(φ₀), not the raw drop: adding it unconverted inflated the cone
    // by up to 1/cos(φ₀) and tripped the near-polar radius cap early.
    const apexToTangent = (phiOrigin: number): number => {
      const rad = degToRad(Math.abs(phiOrigin));
      return (RADIUS * Math.cos(rad) ** 2) / Math.sin(rad);
    };

    const cone45 = computeCone(45, 1, RADIUS, 20);
    const cone30 = computeCone(30, 1, RADIUS, 15);
    expect(cone45).not.toBeNull();
    expect(cone30).not.toBeNull();
    if (!cone45 || !cone30) return;

    const beyondTangent45 = cone45.height - apexToTangent(45);
    const beyondTangent30 = cone30.height - apexToTangent(30);
    closeTo(beyondTangent45, 20 * Math.cos(degToRad(45)) * AUX_SIZE_MARGIN, 1e-9);
    closeTo(beyondTangent30, 15 * Math.cos(degToRad(30)) * AUX_SIZE_MARGIN, 1e-9);
    // A larger generator angle converts the same slant into less axial
    // extent: 15·cos30° < 20·cos45° must still hold after the margin.
    expect(beyondTangent30).toBeLessThan(beyondTangent45);
  });
});

describe('coneRadiusAt / coneSphereIntersections', () => {
  it('reports the cone radius on the axial height', () => {
    const cone = computeCone(45, 1);
    if (!cone) throw new Error('expected a cone');
    closeTo(coneRadiusAt(cone, cone.tangentY), RADIUS * Math.cos(degToRad(45)), 1e-6);
    closeTo(coneRadiusAt(cone, cone.baseY), cone.baseRadius, 1e-9);
    expect(coneRadiusAt(cone, 0)).toBeGreaterThan(RADIUS);
    closeTo(
      coneRadiusAtHeight(cone.apexY, cone.tangentY, cone.standardParallelRad),
      coneRadiusAt(cone, cone.tangentY),
      1e-12,
    );
  });

  it('every intersection point lies on the sphere and on the cone', () => {
    const cone = computeCone(45, 0.9);
    if (!cone) throw new Error('expected a cone');
    const intersections = coneSphereIntersections(cone);
    expect(intersections.length).toBe(2);
    for (const intersection of intersections) {
      closeTo(
        Math.hypot(intersection.radius, intersection.y),
        RADIUS,
        1e-6,
      );
      closeTo(
        intersection.radius,
        coneRadiusAt(cone, intersection.y),
        1e-9,
      );
      closeTo(
        Math.sin(degToRad(intersection.latitudeDeg)) * RADIUS,
        intersection.y,
        1e-9,
      );
    }
  });

  it('returns latitudes around the standard parallel for a secant cone', () => {
    const cone = computeCone(45, 0.9);
    if (!cone) throw new Error('expected a cone');
    const latitudes = coneSphereIntersections(cone)
      .map((intersection) => intersection.latitudeDeg)
      .sort((a, b) => a - b);
    expect(latitudes[0]).toBeLessThan(45);
    expect(latitudes[1]).toBeGreaterThan(45);
  });

  it('returns a southern latitude for a southern tangent cone', () => {
    const cone = computeCone(-45, 1);
    if (!cone) throw new Error('expected a cone');
    const intersections = coneSphereIntersections(cone);
    expect(intersections).toHaveLength(1);
    expect(intersections[0].latitudeDeg).toBeCloseTo(-45, 6);
  });

  it('detects tangency robustly for every standard parallel', () => {
    for (let parallel = 10; parallel <= 85; parallel++) {
      for (const signed of [parallel, -parallel]) {
        const cone = computeCone(signed, 1);
        if (!cone) throw new Error('expected a cone');
        const intersections = coneSphereIntersections(cone);
        expect(intersections, `parallel ${signed}`).toHaveLength(1);
        expect(
          intersections[0].latitudeDeg,
          `parallel ${signed}`,
        ).toBeCloseTo(signed, 5);
      }
    }
  });

  it('rejects invalid sphere radii instead of returning NaN intersections', () => {
    const cone = computeCone(45, 1);
    if (!cone) throw new Error('expected a cone');
    expect(coneSphereIntersections(cone, 0)).toEqual([]);
    expect(coneSphereIntersections(cone, -1)).toEqual([]);
    expect(coneSphereIntersections(cone, Number.NaN)).toEqual([]);
  });

  it('skips intersections outside the truncated cone', () => {
    const cone = computeCone(85, 0.5);
    if (!cone) throw new Error('expected a cone');
    for (const intersection of coneSphereIntersections(cone)) {
      const fromApex = (cone.apexY - intersection.y) * cone.sign;
      expect(fromApex).toBeGreaterThanOrEqual(-1e-9);
      expect(fromApex).toBeLessThanOrEqual(cone.height + 1e-9);
    }
  });

  it('keeps every intersection on the sphere and inside the truncated cone', () => {
    for (let parallel = -85; parallel <= 85; parallel += 5) {
      if (isConicCylinderLimit(parallel)) continue;
      for (const scaleFactor of [0.9, 0.95, 1, 1.05, 1.1]) {
        const cone = computeCone(parallel, scaleFactor);
        if (!cone) continue;
        const intersections = coneSphereIntersections(cone);
        expect(intersections.length).toBeLessThanOrEqual(2);
        if (scaleFactor === 1 && !isConicCylinderLimit(parallel)) {
          expect(intersections, `parallel ${parallel}`).toHaveLength(1);
        }
        for (const intersection of intersections) {
          closeTo(
            Math.hypot(intersection.radius, intersection.y),
            RADIUS,
            1e-6,
          );
          closeTo(
            intersection.radius,
            coneRadiusAt(cone, intersection.y),
            1e-9,
          );
          const fromApex = (cone.apexY - intersection.y) * cone.sign;
          expect(fromApex).toBeGreaterThanOrEqual(-1e-7);
          expect(fromApex).toBeLessThanOrEqual(cone.height + 1e-7);
        }
      }
    }
  });
});

describe('polylineSegments', () => {
  it('emits consecutive start/end pairs for every polyline', () => {
    const a: Vec3 = [0, 0, 0];
    const b: Vec3 = [1, 0, 0];
    const c: Vec3 = [1, 1, 0];
    const d: Vec3 = [2, 1, 0];
    expect(polylineSegments([[a, b, c], [d, a]])).toEqual([a, b, b, c, d, a]);
  });

  it('skips polylines with fewer than two points', () => {
    expect(polylineSegments([])).toEqual([]);
    expect(polylineSegments([[]])).toEqual([]);
    expect(polylineSegments([[[1, 2, 3]]])).toEqual([]);
  });

  it('keeps the geometry of a closed ring intact', () => {
    const ring = circlePoints(2, 1, 8);
    const segments = polylineSegments([ring]);
    expect(segments).toHaveLength((ring.length - 1) * 2);
    for (let i = 0; i < segments.length; i += 2) {
      expect(norm(segments[i])).toBeCloseTo(Math.hypot(2, 1), 9);
      expect(norm(segments[i + 1])).toBeCloseTo(Math.hypot(2, 1), 9);
    }
  });
});
