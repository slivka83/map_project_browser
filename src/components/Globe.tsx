import { memo, useMemo } from 'react';
import * as THREE from 'three';
import { Line } from '@react-three/drei';
import { BG, NEON_BLUE } from '../constants/designTokens';
import { GLOBE_INFLATE, RADIUS } from '../constants/geometry';
import { collectGeoLines } from '../utils/geoLines';
import {
  greatCircleArc,
  lonLatToVec3,
  polylineSegments,
  type Vec3,
} from '../utils/sphereGeometry';
import type { FeatureCollection } from 'geojson';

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
  const segments = useMemo<Vec3[]>(() => {
    const raw: Vec3[][] = [];
    // -180 and +180 are the same meridian; stop before the duplicate.
    for (let lon = -180; lon < 180; lon += 30) {
      const points: Vec3[] = [];
      for (let lat = -90; lat <= 90; lat += 3) {
        points.push(lonLatToVec3(lon, lat));
      }
      raw.push(points);
    }
    for (const lat of [-60, -30, 0, 30, 60]) {
      const points: Vec3[] = [];
      for (let lon = -180; lon <= 180; lon += 3) {
        points.push(lonLatToVec3(lon, lat));
      }
      raw.push(points);
    }

    // Subdivide every straight chord into a great-circle arc so the graticule
    // lies exactly on the sphere surface, matching the coastline handling.
    const lines: Vec3[][] = [];
    for (const points of raw) {
      const subdivided: Vec3[] = [points[0]];
      for (let i = 1; i < points.length; i++) {
        const arc = greatCircleArc(points[i - 1], points[i]);
        for (let j = 1; j < arc.length; j++) {
          subdivided.push(arc[j]);
        }
      }
      lines.push(subdivided);
    }
    // One segmented line for the whole graticule: same material, one draw call.
    return polylineSegments(lines);
  }, []);

  return (
    <Line
      segments
      points={segments}
      color={NEON_BLUE}
      lineWidth={0.6}
      transparent
      opacity={0.28}
    />
  );
}

// One Line component with all coastline segments merged into a single draw
// call: the 110m land layer has hundreds of rings, and one draw call keeps the
// scene cheap.
function Coastlines({ geoJson }: { geoJson: FeatureCollection }) {
  const segments = useMemo<Vec3[]>(() => {
    const result: Vec3[] = [];
    for (const line of collectGeoLines(geoJson)) {
      let previous = lonLatToVec3(
        line[0][0],
        line[0][1],
        RADIUS * GLOBE_INFLATE,
      );
      for (let i = 1; i < line.length; i++) {
        const next = lonLatToVec3(
          line[i][0],
          line[i][1],
          RADIUS * GLOBE_INFLATE,
        );
        const arc = greatCircleArc(previous, next);
        for (let j = 1; j < arc.length; j++) {
          result.push(arc[j - 1], arc[j]);
        }
        previous = next;
      }
    }
    return result;
  }, [geoJson]);

  if (segments.length === 0) return null;

  return (
    <Line
      segments
      points={segments}
      color={NEON_BLUE}
      lineWidth={1}
      transparent
      opacity={0.95}
    />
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
