import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { useAppStore } from '../store/useAppStore';
import { useProjectionParams } from '../store/selectors';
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

export default function GlobeScene() {
  const params = useProjectionParams();
  const geoJson = useAppStore((s) => s.geoJsonData);

  return (
    <Canvas camera={CAMERA} dpr={DPR} gl={GL}>
      <OrbitControls
        makeDefault
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        minDistance={15}
        maxDistance={120}
      />
      <Globe geoJson={geoJson} />
      <AuxSurface params={params} />
      <IntersectionRings params={params} />
      <Rays params={params} />
    </Canvas>
  );
}
