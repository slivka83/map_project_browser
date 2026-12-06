import { useMemo } from 'react';
import { Line } from '@react-three/drei';
import { NEON_ORANGE } from '../constants/designTokens';
import type { AuxGraticule } from '../utils/auxSurface';
import { polylineSegments } from '../utils/sphereGeometry';

// Auxiliary (developable) surface, drawn as a fully transparent neon wireframe.
// The wireframe is the projection's own graticule mapped onto the surface, so
// the 3D figure and the 2D map always show exactly the same meridians and
// parallels (the conic map keeps its flat sector cut, while the rolled cone is
// a complete surface of revolution).
//
// The graticule arrives already computed from the shared `SceneGeometry`: one
// mapping for the surface, the rings and the rays. Every meridian and parallel
// shares one material, so the whole wireframe is a single segmented line — one
// object and one draw call instead of thirty-odd.
export default function AuxSurface({ graticule }: { graticule: AuxGraticule }) {
  const { meridians, parallels } = graticule;
  const segments = useMemo(
    () => polylineSegments([...parallels, ...meridians]),
    [parallels, meridians],
  );

  if (segments.length === 0) return null;

  return (
    <Line
      segments
      points={segments}
      color={NEON_ORANGE}
      lineWidth={0.8}
      transparent
      opacity={0.5}
    />
  );
}
