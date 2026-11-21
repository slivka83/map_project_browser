import { useMemo } from 'react';
import { Line } from '@react-three/drei';
import { NEON_ORANGE } from '../constants/designTokens';
import { computeAuxGraticule } from '../utils/auxSurface';
import type { ProjectionParams } from '../domain/projection';

// Auxiliary (developable) surface, drawn as a fully transparent neon wireframe.
// The wireframe is the projection's own graticule mapped onto the surface, so
// the 3D figure and the 2D map always show exactly the same meridians and
// parallels (the conic map keeps its flat sector cut, while the rolled cone is
// a complete surface of revolution).
export default function AuxSurface({ params }: { params: ProjectionParams }) {
  const { meridians, parallels } = useMemo(
    () => computeAuxGraticule(params),
    [params],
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
