import { describe, expect, it } from 'vitest';
import {
  conicStandardParallel,
  cylindricalStandardParallel,
  isConicCylinderLimit,
} from './parallels';

describe('standard-parallel rules', () => {
  it('uses the absolute cylindrical parallel and clamps it to 85°', () => {
    expect(cylindricalStandardParallel(0)).toBe(0);
    expect(cylindricalStandardParallel(45)).toBe(45);
    expect(cylindricalStandardParallel(-45)).toBe(45);
    expect(cylindricalStandardParallel(90)).toBe(85);
    expect(cylindricalStandardParallel(-90)).toBe(85);
    expect(cylindricalStandardParallel(120)).toBe(85);
    expect(cylindricalStandardParallel(Number.NaN)).toBe(0);
  });

  it('keeps the cone sign and clamps the magnitude to 85°', () => {
    expect(conicStandardParallel(0)).toBe(0);
    expect(conicStandardParallel(45)).toBe(45);
    expect(conicStandardParallel(-45)).toBe(-45);
    expect(conicStandardParallel(90)).toBe(85);
    expect(conicStandardParallel(-90)).toBe(-85);
    expect(conicStandardParallel(120)).toBe(85);
    expect(conicStandardParallel(-120)).toBe(-85);
    expect(conicStandardParallel(Number.NaN)).toBe(0);
  });

  it('marks only |φ₀| < 10° as the conic cylinder limit', () => {
    expect(isConicCylinderLimit(0)).toBe(true);
    expect(isConicCylinderLimit(9.99)).toBe(true);
    expect(isConicCylinderLimit(-9.99)).toBe(true);
    expect(isConicCylinderLimit(10)).toBe(false);
    expect(isConicCylinderLimit(-10)).toBe(false);
    expect(isConicCylinderLimit(90)).toBe(false);
    expect(isConicCylinderLimit(Number.NaN)).toBe(true);
  });
});
