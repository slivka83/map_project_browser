import { describe, expect, it } from 'vitest';
import { RADIUS, degToRad } from '../constants/geometry';
import { computeAuxSurfaceParams } from './auxProjection';
import {
  FRAME_MARGIN,
  FRAME_MAX_DISTANCE,
  FRAME_MIN_DISTANCE,
  figureExtent,
  framingDistance,
} from './figureFraming';
import type { ProjectionParams } from '../domain/projection';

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

describe('figureExtent', () => {
  it('always contains the globe', () => {
    for (const params of [
      makeParams(),
      makeParams({ family: 'conic', phiOrigin: 45 }),
      makeParams({ family: 'conic', phiOrigin: 10 }),
      makeParams({ family: 'azimuthal', phiOrigin: 52, lambda0: 10 }),
      makeParams({ family: 'azimuthal', phiOrigin: 90 }),
    ]) {
      const extent = figureExtent(computeAuxSurfaceParams(params));
      expect(extent.minY).toBeLessThanOrEqual(-RADIUS);
      expect(extent.maxY).toBeGreaterThanOrEqual(RADIUS);
      expect(extent.halfWidth).toBeGreaterThanOrEqual(RADIUS);
      expect(extent.centerY).toBeCloseTo((extent.minY + extent.maxY) / 2, 12);
      expect(extent.halfHeight).toBeCloseTo((extent.maxY - extent.minY) / 2, 12);
    }
  });

  it('is symmetric about the equator for a cylinder', () => {
    const extent = figureExtent(computeAuxSurfaceParams(makeParams()));
    expect(extent.centerY).toBe(0);
    expect(extent.halfHeight).toBeGreaterThanOrEqual(RADIUS);
  });

  it('reports the asymmetric cone interval and its midpoint', () => {
    const surface = computeAuxSurfaceParams(
      makeParams({ family: 'conic', phiOrigin: 10 }),
    );
    if (surface.kind !== 'cone') throw new Error('expected a cone');
    const extent = figureExtent(surface);
    expect(extent.minY).toBeCloseTo(Math.min(surface.apexY, surface.baseY), 12);
    expect(extent.maxY).toBeCloseTo(Math.max(surface.apexY, surface.baseY), 12);
    // A cone at φ₀ = 10° reaches far above the sphere, so the midpoint is not 0.
    expect(extent.centerY).toBeGreaterThan(0);
  });

  it('follows the plane along its normal', () => {
    const surface = computeAuxSurfaceParams(
      makeParams({ family: 'azimuthal', phiOrigin: 90, scaleFactor: 0.9 }),
    );
    if (surface.kind !== 'plane') throw new Error('expected a plane');
    const extent = figureExtent(surface);
    const distance = RADIUS - surface.offset;
    expect(extent.centerY).toBeCloseTo(surface.normal[1] * distance, 12);
  });
});

describe('framingDistance', () => {
  it('fits a tall figure into a wide viewport', () => {
    const extent = {
      halfWidth: 10,
      minY: -30,
      maxY: 30,
      centerY: 0,
      halfHeight: 30,
    };
    const distance = framingDistance(extent, 16 / 9, 45);
    expect(distance).toBeCloseTo(
      (FRAME_MARGIN * 30) / Math.tan(degToRad(22.5)),
      9,
    );
  });

  it('lets the width decide in a narrow viewport', () => {
    const extent = {
      halfWidth: 40,
      minY: -10,
      maxY: 10,
      centerY: 0,
      halfHeight: 10,
    };
    const distance = framingDistance(extent, 0.5, 45);
    expect(distance).toBeCloseTo(
      (FRAME_MARGIN * (40 / 0.5)) / Math.tan(degToRad(22.5)),
      9,
    );
  });

  it('clamps to the range the orbit controls allow', () => {
    const tiny = { halfWidth: 0.1, minY: -0.1, maxY: 0.1, centerY: 0, halfHeight: 0.1 };
    expect(framingDistance(tiny, 1, 45)).toBe(FRAME_MIN_DISTANCE);
    const huge = { halfWidth: 1e6, minY: -1e6, maxY: 1e6, centerY: 0, halfHeight: 1e6 };
    expect(framingDistance(huge, 1, 45)).toBe(FRAME_MAX_DISTANCE);
  });

  it('falls back to a square viewport and a sane field of view for bad input', () => {
    const extent = { halfWidth: 10, minY: -10, maxY: 10, centerY: 0, halfHeight: 10 };
    expect(framingDistance(extent, Number.NaN, 45)).toBeCloseTo(
      framingDistance(extent, 1, 45),
      12,
    );
    expect(framingDistance(extent, 1, Number.NaN)).toBeCloseTo(
      framingDistance(extent, 1, 45),
      12,
    );
    expect(Number.isFinite(framingDistance(extent, 1, 0))).toBe(true);
    expect(Number.isFinite(framingDistance(extent, 1, 180))).toBe(true);
  });
});
