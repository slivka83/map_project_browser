import { useMemo } from 'react';
import { Line } from '@react-three/drei';
import { NEON_YELLOW } from '../constants/designTokens';
import {
  computeCentralMeridianRays,
  type Vec3,
} from '../utils/auxSurfaceGeometry';
import type { ProjectionParams } from '../store/useAppStore';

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
    <group renderOrder={10}>
      {segments.map(([start, end], index) => (
        <Line
          key={index}
          points={[start, end]}
          color={NEON_YELLOW}
          lineWidth={1.2}
          transparent
          opacity={0.85}
          depthTest={false}
        />
      ))}
    </group>
  );
}
