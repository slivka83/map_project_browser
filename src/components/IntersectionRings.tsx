import { Line } from '@react-three/drei';
import { NEON_WHITE } from '../constants/designTokens';
import type { Vec3 } from '../utils/sphereGeometry';

// Hollow white neon rings marking where the auxiliary surface actually meets
// the globe: 0, 1 or 2 circles for a cylinder/cone, or a small marker at the
// azimuthal tangency point. Nothing is drawn when the surface misses the globe.
//
// The rings come from the shared `SceneGeometry`, so they belong to the very
// same surface descriptor the wireframe and the ray fan were built from.
export default function IntersectionRings({ rings }: { rings: Vec3[][] }) {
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
