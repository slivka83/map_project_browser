import { useMemo } from 'react';
import { Line } from '@react-three/drei';
import { NEON_WHITE } from '../constants/designTokens';
import { computeAuxSphereIntersections } from '../utils/auxSurface';
import type { ProjectionParams } from '../domain/projection';

// Hollow white neon rings marking where the auxiliary surface actually meets
// the globe: 0, 1 or 2 circles for a cylinder/cone, or a small marker at the
// azimuthal tangency point. Nothing is drawn when the surface misses the globe.
export default function IntersectionRings({
  params,
}: {
  params: ProjectionParams;
}) {
  const { family, lambda0, phiOrigin, scaleFactor } = params;
  const rings = useMemo(
    () => computeAuxSphereIntersections(family, lambda0, phiOrigin, scaleFactor),
    [family, lambda0, phiOrigin, scaleFactor],
  );

  if (rings.length === 0) return null;

  return (
    <group>
      {rings.map((points, index) => (
        <Line
          key={index}
          points={points}
          color={NEON_WHITE}
          lineWidth={1.5}
          transparent
          opacity={0.95}
          depthTest={false}
          renderOrder={9}
        />
      ))}
    </group>
  );
}
