import { describe, expect, it, vi } from 'vitest';

// Force every candidate sample outside the fit target. This isolates the
// "nothing measurable" branch without inventing a public testing hook.
vi.mock('./projection', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./projection')>();
  return { ...actual, isInsideFitTarget: () => false };
});

import { computeAreaDistortion } from './areaDistortion';

describe('computeAreaDistortion without samples', () => {
  it('returns null instead of a fake 0%', () => {
    expect(
      computeAreaDistortion({
        family: 'cylindrical',
        distortion: 'conformal',
        lambda0: 0,
        phiOrigin: 0,
        scaleFactor: 1,
      }),
    ).toBeNull();
  });
});
