import { useMemo } from 'react';
import { Line } from '@react-three/drei';
import { NEON_YELLOW } from '../constants/designTokens';
import { computeCentralMeridianRays } from '../utils/rays';
import type { Vec3 } from '../utils/sphereGeometry';
import type { ProjectionParams } from '../domain/projection';

// Projection light beams: a fan along the central meridian from the globe's
// surface to the auxiliary surface. The far endpoint follows the 2D projection,
// so the beams visualise the projection's stretch. The fan is analytic and
// renders independently of whether the geo dataset has loaded.
export default function Rays({ params }: { params: ProjectionParams }) {
  const segments = useMemo<[Vec3, Vec3][]>(
    () => computeCentralMeridianRays(params),
    [params],
  );

  return (
    <group>
      {segments.map(([start, end], index) => (
        <Line
          key={index}
          points={[start, end]}
          color={NEON_YELLOW}
          lineWidth={1.2}
          transparent
          opacity={0.85}
          depthTest={false}
          renderOrder={10}
        />
      ))}
    </group>
  );
}
