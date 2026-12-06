import { describe, expect, it } from 'vitest';
import { computeAreaDistortion } from './areaDistortion';
import type { ProjectionParams } from '../domain/projection';

const params: ProjectionParams = {
  family: 'cylindrical',
  distortion: 'conformal',
  lambda0: 0,
  phiOrigin: 0,
  scaleFactor: 1,
};

// The “nothing measurable” contract is exercised through the public region
// override: a degenerate region cannot hold a valid sample. Mocking the
// projection module would tie the test to the metric's internal imports.
describe('computeAreaDistortion without samples', () => {
  it('returns null instead of a fake 0% for a region with no latitude extent', () => {
    expect(
      computeAreaDistortion(params, { band: { minLat: 10, maxLat: 10 } }),
    ).toBeNull();
  });

  it('returns null when no cell fits inside the region', () => {
    // A strip thinner than one sample cell: the cell's corners cannot all lie
    // inside the region, so every candidate is rejected.
    expect(
      computeAreaDistortion(params, { band: { minLat: 10, maxLat: 10.05 } }),
    ).toBeNull();
  });

  it('returns null for a cap that covers no parallel at all', () => {
    expect(
      computeAreaDistortion(
        { ...params, family: 'azimuthal' },
        { band: null, capRadiusDeg: 0 },
      ),
    ).toBeNull();
  });

  it('still measures the default region when no override is given', () => {
    expect(computeAreaDistortion(params)).toBeGreaterThan(0);
  });
});
