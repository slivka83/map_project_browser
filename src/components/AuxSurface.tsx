import { Line } from '@react-three/drei';
import { NEON_ORANGE } from '../constants/designTokens';
import type { AuxGraticule } from '../utils/auxSurface';

// Auxiliary (developable) surface, drawn as a fully transparent neon wireframe.
// The wireframe is the projection's own graticule mapped onto the surface, so
// the 3D figure and the 2D map always show exactly the same meridians and
// parallels (the conic map keeps its flat sector cut, while the rolled cone is
// a complete surface of revolution).
//
// The graticule arrives already computed from the shared `SceneGeometry`: one
// mapping for the surface, the rings and the rays.
export default function AuxSurface({ graticule }: { graticule: AuxGraticule }) {
  const { meridians, parallels } = graticule;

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
