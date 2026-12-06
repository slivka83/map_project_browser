import { useDeferredValue, useId, useMemo } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import * as d3Geo from 'd3-geo';
import { useAppStore } from '../store/useAppStore';
import type { ProjectionParams } from '../domain/projection';
import {
  GEO_DATA_ERROR,
  hasDrawableFeatures,
  selectFeaturesInLatitudeBand,
  selectMapLayers,
} from '../domain/geoData';
import { useGeoData, useMapProjectionParams } from '../store/selectors';
import {
  createProjectionModel,
  fitLatitudeBand,
  fitProjectionToView,
  makeFitTarget,
  type LatitudeBand,
} from '../utils/projection';
import { computeAreaDistortion } from '../utils/areaDistortion';
import { formatDistortion } from '../utils/formatDistortion';
import { buildGraticule } from '../utils/graticule';
import { computeTissotCircles } from '../utils/tissot';
import { useElementSize } from '../hooks/useElementSize';
import { AZIMUTHAL_FIT_CAP_DEG } from '../constants/geometry';
import {
  BG,
  GRATICULE,
  NEON_BLUE,
  NEON_BLUE_LINE,
  NEON_ORANGE,
  NEON_ORANGE_SOFT,
  NEON_YELLOW,
} from '../constants/designTokens';
import { iconBtnPlain, iconGlow } from './ui/styles';
import { TissotIcon, BorderIcon, DetailIcon } from './ui/icons';

const containerStyle: CSSProperties = {
  position: 'relative',
  width: '100%',
  height: '100%',
  background: BG,
};

const FALLBACK_WIDTH = 800;
const FALLBACK_HEIGHT = 600;

// The band families are fitted to ±85° (the Mercator / conic-conformal
// singularity is at the pole); an azimuthal map is centred on its tangent point
// and may be centred on a pole, so its meridians run pole to pole.
const BAND_MERIDIAN_LAT_LIMIT = 85;
const CAP_MERIDIAN_LAT_LIMIT = 90;

function OverlayButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={iconBtnPlain}
      style={{
        color: active ? NEON_BLUE : undefined,
        filter: iconGlow(active),
      }}
    >
      {children}
    </button>
  );
}

function MapStatus() {
  const geoDataStatus = useAppStore((s) => s.geoDataStatus);
  const geoDataError = useAppStore((s) => s.geoDataError);
  const loadGeoData = useAppStore((s) => s.loadGeoData);

  const failed = geoDataStatus === 'error';
  const empty = geoDataStatus === 'ready';
  const retryable = failed || empty;

  return (
    <div
      role="status"
      data-testid="map-status"
      className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center text-[12px] text-gray-400"
    >
      <span>
        {failed
          ? geoDataError || GEO_DATA_ERROR
          : empty
            ? 'Геоданные недоступны'
            : 'Загрузка карты…'}
      </span>
      {retryable && (
        <button
          type="button"
          onClick={() => void loadGeoData()}
          className="rounded border border-neon-blue/50 px-3 py-1 text-neon-blue transition hover:bg-neon-blue/10"
        >
          Повторить
        </button>
      )}
    </div>
  );
}

export default function Map2D() {
  const mapView = useMapProjectionParams();
  const geoData = useGeoData();
  const showTissot = useAppStore((s) => s.showTissot);
  const setShowTissot = useAppStore((s) => s.setShowTissot);
  const showBorders = useAppStore((s) => s.showBorders);
  const setShowBorders = useAppStore((s) => s.setShowBorders);
  const detailedMap = useAppStore((s) => s.detailedMap);
  const setDetailedMap = useAppStore((s) => s.setDetailedMap);

  // Both resolutions can serve both map modes; a failed file falls back to the
  // other resolution instead of blanking the map.
  const layers = useMemo(
    () => selectMapLayers(geoData, detailedMap),
    [geoData, detailedMap],
  );
  const mapAvailable = useMemo(
    () => hasDrawableFeatures(layers.land),
    [layers.land],
  );

  const { ref, size } = useElementSize();
  const width = size.width || FALLBACK_WIDTH;
  const height = size.height || FALLBACK_HEIGHT;

  // The 2D map's maths does not depend on scaleFactor (3D immersion only), so
  // keep it out of every heavy memo to avoid re-running D3 on that slider.
  const mapParams = useMemo<ProjectionParams>(
    () => ({ ...mapView, scaleFactor: 1 }),
    [mapView],
  );
  // Path generation and the distortion metric are the expensive part of a
  // slider tick (tens of milliseconds with the 50m layer). Deferring them keeps
  // the control itself responsive: React renders the urgent update first and
  // catches the map up in an interruptible low-priority render.
  const deferredParams = useDeferredValue(mapParams);

  const { pathGenerator, graticulePath, clipPathD } = useMemo(() => {
    const model = createProjectionModel(deferredParams);
    const projection = model.projection;
    // Bound the generated path data to the viewport. d3 clips the *output*, and
    // `fitExtent` lifts the clip while it measures, so the fit is unaffected —
    // but a ring that projects far outside the viewport (the far pole of a
    // conformal cone is hundreds of millions of pixels away) no longer inflates
    // the path data.
    projection.clipExtent([
      [0, 0],
      [width, height],
    ]);
    const target = makeFitTarget(deferredParams);
    fitProjectionToView(projection, width, height, target);
    // One decimal is 0.05 px at worst: invisible, and it keeps the path strings
    // (and the browser's parsing of them) about a third shorter.
    const generator = d3Geo.geoPath().projection(projection).digits(1);
    return {
      pathGenerator: generator,
      graticulePath:
        generator(
          buildGraticule(
            deferredParams.lambda0,
            undefined,
            deferredParams.family === 'azimuthal'
              ? CAP_MERIDIAN_LAT_LIMIT
              : BAND_MERIDIAN_LAT_LIMIT,
          ),
        ) ?? '',
      // The region the map is fitted to, in map pixels: the visible area is
      // exactly this polygon, so the 2D map, the 3D figure and the distortion
      // metric all describe the same region.
      clipPathD: generator(target) ?? '',
    };
  }, [deferredParams, width, height]);

  // Latitude range of the fitted region: the band, or the cap's latitude span
  // for an azimuthal map. Rings that cannot reach it are dropped before the
  // projection (they could never be visible, and a polygon around the far pole
  // of a conformal cone makes d3 subdivide an arc to infinity).
  const visibleLatitudes = useMemo<LatitudeBand>(() => {
    const band = fitLatitudeBand(deferredParams);
    if (band) return band;
    return {
      minLat: Math.max(-90, deferredParams.phiOrigin - AZIMUTHAL_FIT_CAP_DEG),
      maxLat: Math.min(90, deferredParams.phiOrigin + AZIMUTHAL_FIT_CAP_DEG),
    };
  }, [deferredParams]);

  const landSource = useMemo(
    () =>
      layers.land
        ? selectFeaturesInLatitudeBand(
            layers.land,
            visibleLatitudes.minLat,
            visibleLatitudes.maxLat,
          )
        : null,
    [layers.land, visibleLatitudes],
  );
  const borderSource = useMemo(
    () =>
      layers.borders
        ? selectFeaturesInLatitudeBand(
            layers.borders,
            visibleLatitudes.minLat,
            visibleLatitudes.maxLat,
          )
        : null,
    [layers.borders, visibleLatitudes],
  );

  // The metric is only meaningful once a map is actually rendered; while the
  // data is loading it is both invisible and needless work. It must use its own
  // raw projection: the fitted map scale is arbitrary, while the nominal area
  // scale is MAP_SCALE².
  const areaDistortion = useMemo(
    () => (mapAvailable ? computeAreaDistortion(deferredParams) : null),
    [mapAvailable, deferredParams],
  );

  const tissotCircles = useMemo(
    () => (mapAvailable && showTissot ? computeTissotCircles() : []),
    [mapAvailable, showTissot],
  );

  const landPaths = useMemo(() => {
    if (!landSource) return [];
    return landSource.features
      .map((feature) => pathGenerator(feature) ?? '')
      .filter((path) => path.length > 0);
  }, [landSource, pathGenerator]);

  const borderPaths = useMemo(() => {
    if (!showBorders || !borderSource) return [];
    return borderSource.features
      .map((feature) => pathGenerator(feature) ?? '')
      .filter((path) => path.length > 0);
  }, [borderSource, showBorders, pathGenerator]);

  const tissotPaths = useMemo(
    () =>
      tissotCircles
        .map((circle) => pathGenerator(circle) ?? '')
        .filter((path) => path.length > 0),
    [tissotCircles, pathGenerator],
  );

  // `useId` may return characters that are awkward inside `url(#…)`; keep the
  // clip-path id to plain ASCII.
  const clipId = `map-clip-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return (
    <div ref={ref} style={containerStyle}>
      {mapAvailable && (
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label="Карта мира в выбранной проекции"
          data-map="true"
          style={{ display: 'block' }}
        >
          <defs>
            <clipPath id={clipId}>
              <path d={clipPathD} />
            </clipPath>
          </defs>
          {/* Everything is clipped to the region the map is fitted to: the 2D
              map then shows exactly the part of the Earth the 3D figure and the
              distortion metric describe. */}
          <g clipPath={`url(#${clipId})`}>
            {landPaths.map((d, index) => (
              <path
                key={`land-${index}`}
                d={d}
                fill={BG}
                stroke={NEON_BLUE}
                strokeWidth={1}
              />
            ))}
            {/* Graticule above the land fill but below the borders/Tissot, so it
                stays visible over continents instead of being hidden by the
                opaque land background. */}
            <path
              d={graticulePath}
              fill="none"
              stroke={GRATICULE}
              strokeWidth={0.5}
            />
            {borderPaths.map((d, index) => (
              <path
                key={`border-${index}`}
                d={d}
                fill="none"
                stroke={NEON_BLUE_LINE}
                strokeWidth={0.6}
              />
            ))}
            {tissotPaths.map((d, index) => (
              <path
                key={`tissot-${index}`}
                d={d}
                fill={NEON_ORANGE_SOFT}
                stroke={NEON_ORANGE}
                strokeWidth={0.8}
              />
            ))}
          </g>
        </svg>
      )}

      {!mapAvailable && <MapStatus />}

      <div
        role="group"
        aria-label="Слои карты"
        className="absolute right-3 top-3 z-10 flex items-start gap-1"
      >
        <OverlayButton
          label="Индикатрисы Тиссо"
          active={showTissot}
          onClick={() => setShowTissot(!showTissot)}
        >
          <TissotIcon />
        </OverlayButton>
        <OverlayButton
          label="Детализация карты"
          active={detailedMap}
          onClick={() => setDetailedMap(!detailedMap)}
        >
          <DetailIcon />
        </OverlayButton>
        <OverlayButton
          label="Границы стран"
          active={showBorders}
          onClick={() => setShowBorders(!showBorders)}
        >
          <BorderIcon />
        </OverlayButton>
      </div>

      {areaDistortion !== null && (
        <div
          data-testid="area-distortion-label"
          className="absolute bottom-2 right-2 z-10 rounded border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-gray-300 backdrop-blur-md"
          title="Среднее абсолютное искажение площади в области, по которой вписана карта, относительно номинального масштаба проекции"
        >
          Искажение площади:{' '}
          <span style={{ color: NEON_YELLOW }}>
            {formatDistortion(areaDistortion)}
          </span>
          %
        </div>
      )}
    </div>
  );
}
