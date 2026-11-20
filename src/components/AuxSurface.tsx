import { useMemo } from 'react';
import { Line } from '@react-three/drei';
import { NEON_ORANGE } from '../constants/designTokens';
import {
  computeAuxGraticule,
  computeAuxSurfaceParams,
} from '../utils/auxSurface';
import type { ProjectionParams } from '../domain/projection';

// Auxiliary (developable) surface, drawn as a fully transparent neon wireframe
// of its own meridians and parallels. Geometry comes from the single source of
// truth in utils/auxSurface (already in world coordinates).
export default function AuxSurface({ params }: { params: ProjectionParams }) {
  const { family, lambda0, phiOrigin, scaleFactor } = params;
  const surface = useMemo(
    () => computeAuxSurfaceParams(family, lambda0, phiOrigin, scaleFactor),
    [family, lambda0, phiOrigin, scaleFactor],
  );
  const { meridians, parallels } = useMemo(
    () => computeAuxGraticule(surface),
    [surface],
  );

  return (
    <group>
      {[...parallels, ...meridians].map((points, index) => (
        <Line
          key={index}
          points={points}
          color={NEON_ORANGE}
          lineWidth={0.8}
          transparent
          opacity={0.5}
        />
      ))}
    </group>
  );
}
