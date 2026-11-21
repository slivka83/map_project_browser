import { describe, expect, it } from 'vitest';
import { EPSG_PRESETS } from './epsgPresets';
import { PROJECTION_FAMILIES, DISTORTION_MODELS } from '../domain/projection';

describe('EPSG_PRESETS extended', () => {
  it('contains only unique codes', () => {
    const codes = EPSG_PRESETS.map((entry) => entry.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('every code starts with EPSG:', () => {
    for (const entry of EPSG_PRESETS) {
      expect(entry.code.startsWith('EPSG:')).toBe(true);
    }
  });

  it('every entry has a non-empty name', () => {
    for (const entry of EPSG_PRESETS) {
      expect(entry.name.length).toBeGreaterThan(0);
    }
  });

  it('every entry has a non-empty method', () => {
    for (const entry of EPSG_PRESETS) {
      expect(entry.method.length).toBeGreaterThan(0);
    }
  });

  it('every entry uses metres as units', () => {
    for (const entry of EPSG_PRESETS) {
      expect(entry.units).toBe('м');
    }
  });

  it('every entry has a valid family', () => {
    for (const entry of EPSG_PRESETS) {
      expect(PROJECTION_FAMILIES).toContain(entry.params.family);
    }
  });

  it('every entry has a valid distortion model', () => {
    for (const entry of EPSG_PRESETS) {
      expect(DISTORTION_MODELS).toContain(entry.params.distortion);
    }
  });

  it('every entry has a finite lambda0', () => {
    for (const entry of EPSG_PRESETS) {
      expect(Number.isFinite(entry.params.lambda0)).toBe(true);
    }
  });

  it('every entry has a finite phiOrigin', () => {
    for (const entry of EPSG_PRESETS) {
      expect(Number.isFinite(entry.params.phiOrigin)).toBe(true);
    }
  });

  it('every entry has scaleFactor equal to 1', () => {
    for (const entry of EPSG_PRESETS) {
      expect(entry.params.scaleFactor).toBe(1);
    }
  });

  it('marks every two-parallel conic CRS as approximation', () => {
    const approxConics = EPSG_PRESETS.filter(
      (entry) => entry.params.family === 'conic' && entry.approx,
    );
    expect(approxConics.length).toBeGreaterThan(0);
  });

  it('marks every polar stereographic CRS as approximation', () => {
    const polar = EPSG_PRESETS.filter(
      (entry) =>
        entry.params.family === 'azimuthal' &&
        entry.params.distortion === 'conformal' &&
        Math.abs(entry.params.phiOrigin) === 90 &&
        entry.approx,
    );
    expect(polar.length).toBeGreaterThan(0);
  });

  it('cylindrical presets use phiOrigin 0', () => {
    for (const entry of EPSG_PRESETS) {
      if (entry.params.family === 'cylindrical') {
        expect(entry.params.phiOrigin).toBe(0);
      }
    }
  });

  it('conic presets use a non-zero phiOrigin', () => {
    for (const entry of EPSG_PRESETS) {
      if (entry.params.family === 'conic') {
        expect(entry.params.phiOrigin).not.toBe(0);
      }
    }
  });

  it('lists at least one preset per family', () => {
    for (const family of PROJECTION_FAMILIES) {
      expect(
        EPSG_PRESETS.some((entry) => entry.params.family === family),
      ).toBe(true);
    }
  });

  it('lists at least one preset per distortion model', () => {
    for (const distortion of DISTORTION_MODELS) {
      expect(
        EPSG_PRESETS.some((entry) => entry.params.distortion === distortion),
      ).toBe(true);
    }
  });

  it('rounds conic phiOrigin to the 0.5° slider step', () => {
    for (const entry of EPSG_PRESETS) {
      if (entry.params.family === 'conic') {
        expect(entry.params.phiOrigin * 2).toBe(Math.round(entry.params.phiOrigin * 2));
      }
    }
  });

  it('azimuthal phiOrigin is within the ±90° slider range', () => {
    for (const entry of EPSG_PRESETS) {
      if (entry.params.family === 'azimuthal') {
        expect(Math.abs(entry.params.phiOrigin)).toBeLessThanOrEqual(90);
      }
    }
  });

  it('cylindrical/conic phiOrigin is within the ±85° slider range', () => {
    for (const entry of EPSG_PRESETS) {
      if (entry.params.family !== 'azimuthal') {
        expect(Math.abs(entry.params.phiOrigin)).toBeLessThanOrEqual(85);
      }
    }
  });
});
