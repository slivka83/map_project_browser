import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { useGlobeLand, useProjectionParams } from '../store/selectors';
import { createSceneGeometry } from '../utils/sceneGeometry';
import { figureExtent, framingDistance } from '../utils/figureFraming';
import type { AuxSurfaceParams } from '../utils/auxProjection';
import type { ProjectionParams } from '../domain/projection';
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

// The orbit controls are stored in the R3F state by `makeDefault`; only the two
// members the framing needs are used here.
interface OrbitControlsLike {
  target: { set: (x: number, y: number, z: number) => void };
  update: () => void;
}

// Framing: the auxiliary surface is derived from the projection, so its size
// changes with the projection family (a Mercator cylinder is ~2πR tall, a cone
// can reach several radii). The view is fitted to the figure when the scene
// mounts, when the family changes and when the canvas is resized, and never
// while the user is already exploring a slider — the camera must stay still
// while they compare.
function FigureFraming({
  params,
  surface,
}: {
  params: ProjectionParams;
  surface: AuxSurfaceParams;
}) {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const controls = useThree(
    (state) => state.controls,
  ) as unknown as OrbitControlsLike | null;
  const framed = useRef<{
    family: string;
    width: number;
    height: number;
    controls: OrbitControlsLike | null;
  } | null>(null);

  useEffect(() => {
    if (!(size.width > 0) || !(size.height > 0)) return;

    const previous = framed.current;
    if (
      previous &&
      previous.family === params.family &&
      previous.width === size.width &&
      previous.height === size.height &&
      previous.controls === controls
    ) {
      return;
    }

    const extent = figureExtent(surface);
    const distance = framingDistance(
      extent,
      size.width / size.height,
      CAMERA.fov,
    );

    // Keep the viewing direction, but pivot on the figure's vertical centre so a
    // tall asymmetric cone is framed as a whole instead of hanging above the
    // globe.
    const direction = camera.position.clone();
    if (direction.lengthSq() === 0) direction.set(0, 0, 1);
    direction.normalize();
    camera.position
      .set(0, extent.centerY, 0)
      .addScaledVector(direction, distance);
    camera.updateMatrixWorld();

    controls?.target.set(0, extent.centerY, 0);
    controls?.update();

    framed.current = {
      family: params.family,
      width: size.width,
      height: size.height,
      controls,
    };
  }, [camera, controls, params.family, surface, size.width, size.height]);

  return null;
}

export default function GlobeScene() {
  const params = useProjectionParams();
  const geoJson = useGlobeLand();

  // One mapping for the whole scene: the wireframe, the rings and the ray fan
  // are derived from the same projection, the same auxiliary surface and the
  // same fitted region, so they can never disagree about where the map lies.
  const scene = useMemo(() => createSceneGeometry(params), [params]);

  return (
    <Canvas
      camera={CAMERA}
      dpr={DPR}
      gl={GL}
      role="img"
      aria-label="3D-сцена: глобус и вспомогательная фигура выбранной проекции"
    >
      <OrbitControls
        makeDefault
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        minDistance={15}
        maxDistance={600}
      />
      <FigureFraming params={params} surface={scene.surface} />
      <Globe geoJson={geoJson} />
      <AuxSurface graticule={scene.graticule} />
      <IntersectionRings rings={scene.rings} />
      <Rays segments={scene.rays} />
    </Canvas>
  );
}
