import { useShallow } from 'zustand/react/shallow';
import type { FeatureCollection } from 'geojson';
import { useAppStore } from './useAppStore';
import type { ProjectionParams } from '../domain/projection';
import { selectGlobeLand } from '../domain/geoData';
import type { GeoData } from '../domain/geoData';

// Memoized selector returning the projection-parameter slice as a single object,
// so 3D/2D consumers can read it without subscribing to every individual field.
export const useProjectionParams = (): ProjectionParams =>
  useAppStore(
    useShallow((s): ProjectionParams => ({
      family: s.family,
      distortion: s.distortion,
      lambda0: s.lambda0,
      phiOrigin: s.phiOrigin,
      scaleFactor: s.scaleFactor,
    })),
  );

// The 2D map only depends on the projection shape; scaleFactor is 3D-only.
// A separate selector keeps the map from re-rendering on every immersion tick.
export type MapProjectionParams = Omit<ProjectionParams, 'scaleFactor'>;

export const useMapProjectionParams = (): MapProjectionParams =>
  useAppStore(
    useShallow((s): MapProjectionParams => ({
      family: s.family,
      distortion: s.distortion,
      lambda0: s.lambda0,
      phiOrigin: s.phiOrigin,
    })),
  );

export const useGeoData = (): GeoData | null =>
  useAppStore((s) => s.geoData);

/** Land layer for the 3D globe (lightweight first, detailed fallback). */
export const useGlobeLand = (): FeatureCollection | null =>
  useAppStore((s) => selectGlobeLand(s.geoData));
