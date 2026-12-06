import { useMemo } from 'react';
import { Line } from '@react-three/drei';
import { NEON_YELLOW } from '../constants/designTokens';
import { polylineSegments, type Vec3 } from '../utils/sphereGeometry';

// Projection light beams: a fan along the central meridian from the globe's
// surface to the auxiliary surface. The far endpoint follows the 2D projection,
// so the beams visualise the projection's stretch. The fan is analytic and
// renders independently of whether the geo dataset has loaded.
//
// The segments come from the shared `SceneGeometry`: they end on exactly the
// surface the wireframe is drawn on. All beams share one material, so the fan
// is a single segmented line.
export default function Rays({ segments }: { segments: [Vec3, Vec3][] }) {
  const points = useMemo(() => polylineSegments(segments), [segments]);

  if (points.length === 0) return null;

  return (
    <Line
      segments
      points={points}
      color={NEON_YELLOW}
      lineWidth={1.2}
      transparent
      opacity={0.85}
      depthTest={false}
      renderOrder={10}
    />
  );
}
