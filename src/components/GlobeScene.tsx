import { useEffect, useRef } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { useGlobeLand, useProjectionParams } from '../store/selectors';
import { RADIUS, clamp, degToRad } from '../constants/geometry';
import type { ProjectionParams } from '../domain/projection';
import { computeAuxSurfaceParams } from '../utils/auxProjection';
import Globe from './Globe';
import AuxSurface from './AuxSurface';
import IntersectionRings from './IntersectionRings';
import Rays from './Rays';

const CAMERA = {
  position: [0, 6, 40] as [number, number, number],
  fov: 45,
  near: 0.1,
  far: 1000,
};
const GL = { antialias: true, alpha: true };
const DPR: [number, number] = [1, 2];

// Framing: the auxiliary surface is derived from the projection, so its size
// changes with the projection family (a Mercator cylinder is ~2πR tall, a cone
// can reach several radii). The view is fitted to the figure when the family
// changes or when the scene mounts, and never while the user is already
// exploring a slider — the camera must stay still while they compare.
const FRAME_MARGIN = 1.08;
const FRAME_MIN_DISTANCE = 20;
const FRAME_MAX_DISTANCE = 400;

/** Half-extents (world units) of the globe plus the auxiliary figure. */
function figureExtent(params: ProjectionParams): {
  width: number;
  height: number;
} {
  const surface = computeAuxSurfaceParams(params);
  let width = RADIUS;
  let height = RADIUS;

  if (surface.kind === 'cylinder') {
    width = Math.max(width, surface.radius);
    height = Math.max(height, surface.height / 2);
  } else if (surface.kind === 'cone') {
    width = Math.max(width, surface.baseRadius);
    height = Math.max(
      height,
      Math.abs(surface.apexY),
      Math.abs(surface.baseY),
    );
  } else {
    // The plane is tilted with respect to the camera, so bound it by the
    // diagonal of its square around the plane's centre.
    const bound = Math.hypot(RADIUS - surface.offset, surface.size / Math.SQRT2);
    width = Math.max(width, bound);
    height = Math.max(height, bound);
  }

  return { width, height };
}

function FigureFraming({ params }: { params: ProjectionParams }) {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const framedFamily = useRef<string | null>(null);

  useEffect(() => {
    if (framedFamily.current === params.family) return;
    if (!(size.width > 0) || !(size.height > 0)) return;

    const { width, height } = figureExtent(params);
    const aspect = size.width / size.height;
    const halfFov = degToRad(CAMERA.fov / 2);
    const distance = clamp(
      (FRAME_MARGIN * Math.max(height, width / Math.max(aspect, 1e-3))) /
        Math.tan(halfFov),
      FRAME_MIN_DISTANCE,
      FRAME_MAX_DISTANCE,
    );

    camera.position.setLength(distance);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    framedFamily.current = params.family;
  }, [camera, params, size.width, size.height]);

  return null;
}

export default function GlobeScene() {
  const params = useProjectionParams();
  const geoJson = useGlobeLand();

  return (
    <Canvas camera={CAMERA} dpr={DPR} gl={GL}>
      <OrbitControls
        makeDefault
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        minDistance={15}
        maxDistance={600}
      />
      <FigureFraming params={params} />
      <Globe geoJson={geoJson} />
      <AuxSurface params={params} />
      <IntersectionRings params={params} />
      <Rays params={params} />
    </Canvas>
  );
}
