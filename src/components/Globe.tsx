import { memo, useMemo } from 'react';
import * as THREE from 'three';
import { Line } from '@react-three/drei';
import { BG, NEON_BLUE } from '../constants/designTokens';
import { GLOBE_INFLATE, RADIUS } from '../constants/geometry';
import { lonLatToVec3, type Vec3 } from '../utils/sphereGeometry';
import type { FeatureCollection, Geometry } from 'geojson';

function GlobeShell() {
  return (
    <mesh>
      <sphereGeometry args={[RADIUS, 64, 64]} />
      <meshBasicMaterial
        color={BG}
        transparent
        opacity={0.18}
        side={THREE.DoubleSide}
        depthWrite={false}
      />
    </mesh>
  );
}

function Graticule() {
  const lines = useMemo<Vec3[][]>(() => {
    const result: Vec3[][] = [];
    for (let lon = -180; lon <= 180; lon += 30) {
      const points: Vec3[] = [];
      for (let lat = -90; lat <= 90; lat += 3) {
        points.push(lonLatToVec3(lon, lat));
      }
      result.push(points);
    }
    for (const lat of [-60, -30, 0, 30, 60]) {
      const points: Vec3[] = [];
      for (let lon = -180; lon <= 180; lon += 3) {
        points.push(lonLatToVec3(lon, lat));
      }
      result.push(points);
    }
    return result;
  }, []);

  return (
    <group>
      {lines.map((points, index) => (
        <Line
          key={index}
          points={points}
          color={NEON_BLUE}
          lineWidth={0.6}
          transparent
          opacity={0.28}
        />
      ))}
    </group>
  );
}

function Coastlines({ geoJson }: { geoJson: FeatureCollection }) {
  const rings = useMemo<Vec3[][]>(() => {
    const result: Vec3[][] = [];
    const collect = (geometry: Geometry) => {
      const addRing = (ring: number[][]) =>
        result.push(
          ring.map(([lon, lat]) =>
            lonLatToVec3(lon, lat, RADIUS * GLOBE_INFLATE),
          ),
        );

      if (geometry.type === 'Polygon') {
        geometry.coordinates.forEach(addRing);
      } else if (geometry.type === 'MultiPolygon') {
        geometry.coordinates.forEach((polygon) => polygon.forEach(addRing));
      }
    };

    for (const feature of geoJson.features) {
      if (feature.geometry) collect(feature.geometry);
    }
    return result;
  }, [geoJson]);

  return (
    <group>
      {rings.map((points, index) => (
        <Line
          key={index}
          points={points}
          color={NEON_BLUE}
          lineWidth={1}
          transparent
          opacity={0.95}
        />
      ))}
    </group>
  );
}

export default memo(function Globe({
  geoJson,
}: {
  geoJson: FeatureCollection | null;
}) {
  return (
    <group>
      <GlobeShell />
      {geoJson && <Coastlines geoJson={geoJson} />}
      <Graticule />
    </group>
  );
});
