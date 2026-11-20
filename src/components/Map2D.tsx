import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import * as d3Geo from 'd3-geo';
import { useAppStore } from '../store/useAppStore';
import type { ProjectionParams } from '../store/useAppStore';
import { useGeoData, useMapProjectionParams } from '../store/selectors';
import {
  computeAreaDistortion,
  fitProjectionToView,
  getD3Projection,
  makeFitTarget,
} from '../utils/projectionMapper';
import { computeTissotCircles } from '../utils/tissot';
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

function useElementSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;

    const update = () =>
      setSize({ width: element.clientWidth, height: element.clientHeight });
    update();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return { ref, size };
}

const containerStyle: CSSProperties = {
  position: 'relative',
  width: '100%',
  height: '100%',
  background: BG,
};

function formatDistortion(value: number): string {
  if (!Number.isFinite(value) || value < 0.5) return '0';
  if (value < 10) return value.toFixed(1);
  return String(Math.round(value));
}

export default function Map2D() {
  const mapView = useMapProjectionParams();
  const { geoJsonData, land50GeoJson, countriesGeoJson, countries110GeoJson } =
    useGeoData();
  const showTissot = useAppStore((s) => s.showTissot);
  const setShowTissot = useAppStore((s) => s.setShowTissot);
  const showBorders = useAppStore((s) => s.showBorders);
  const setShowBorders = useAppStore((s) => s.setShowBorders);
  const detailedMap = useAppStore((s) => s.detailedMap);
  const setDetailedMap = useAppStore((s) => s.setDetailedMap);
  const geoDataStatus = useAppStore((s) => s.geoDataStatus);
  const geoDataError = useAppStore((s) => s.geoDataError);
  const loadGeoData = useAppStore((s) => s.loadGeoData);

  // Detailed 2D map (50m land + 50m borders) when enabled; otherwise the
  // lightweight 110m land shared with the 3D globe. If a 50m dataset failed to
  // load, fall back to its 110m counterpart instead of blanking the map.
  const baseLand = detailedMap ? (land50GeoJson ?? geoJsonData) : geoJsonData;
  const borders = detailedMap
    ? (countriesGeoJson ?? countries110GeoJson)
    : countries110GeoJson;

  const { ref, size } = useElementSize();
  const width = size.width || 800;
  const height = size.height || 600;

  // The 2D map's maths does not depend on scaleFactor (3D immersion only), so
  // keep it out of every heavy memo to avoid re-running D3 on that slider.
  const mapParams = useMemo<ProjectionParams>(
    () => ({ ...mapView, scaleFactor: 1 }),
    [mapView],
  );

  const pathGenerator = useMemo(() => {
    const projection = getD3Projection(mapParams);
    fitProjectionToView(
      projection,
      width,
      height,
      makeFitTarget(mapParams),
    );
    return d3Geo.geoPath().projection(projection);
  }, [mapParams, width, height]);

  const graticulePath = useMemo(
    () => pathGenerator(d3Geo.geoGraticule10()) ?? '',
    [pathGenerator],
  );

  const areaDistortion = useMemo(
    () => computeAreaDistortion(mapParams),
    [mapParams],
  );

  const tissotCircles = useMemo(
    () => (showTissot ? computeTissotCircles() : []),
    [showTissot],
  );

  const landPaths = useMemo(() => {
    if (!baseLand) return [];
    return baseLand.features.map((feature) => pathGenerator(feature) ?? '');
  }, [baseLand, pathGenerator]);

  const borderPaths = useMemo(() => {
    if (!showBorders || !borders) return [];
    return borders.features.map((feature) => pathGenerator(feature) ?? '');
  }, [borders, showBorders, pathGenerator]);

  const tissotPaths = useMemo(
    () => tissotCircles.map((circle) => pathGenerator(circle) ?? ''),
    [tissotCircles, pathGenerator],
  );

  const mapAvailable = baseLand !== null;

  return (
    <div ref={ref} style={containerStyle}>
      {mapAvailable && (
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="xMidYMid meet"
          data-map="true"
          style={{ display: 'block' }}
        >
          <path d={graticulePath} fill="none" stroke={GRATICULE} strokeWidth={0.5} />
          {landPaths.map((d, index) => (
            <path
              key={`land-${index}`}
              d={d}
              fill={BG}
              stroke={NEON_BLUE}
              strokeWidth={1}
            />
          ))}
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
        </svg>
      )}

      {!mapAvailable && (
        <div
          data-testid="map-status"
          className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center text-[12px] text-gray-400"
        >
          {geoDataStatus === 'error' ? (
            <>
              <span>{geoDataError ?? 'Не удалось загрузить геоданные'}</span>
              <button
                type="button"
                onClick={() => void loadGeoData()}
                className="rounded border border-neon-blue/50 px-3 py-1 text-neon-blue transition hover:bg-neon-blue/10"
              >
                Повторить
              </button>
            </>
          ) : geoDataStatus === 'ready' ? (
            <span>Геоданные недоступны</span>
          ) : (
            <span>Загрузка карты…</span>
          )}
        </div>
      )}

      <div className="absolute right-3 top-3 z-10 flex items-start gap-1">
        <button
          type="button"
          title="Индикатрисы Тиссо"
          aria-label="Индикатрисы Тиссо"
          aria-pressed={showTissot}
          onClick={() => setShowTissot(!showTissot)}
          className={iconBtnPlain}
          style={{
            color: showTissot ? NEON_BLUE : undefined,
            filter: iconGlow(showTissot),
          }}
        >
          <TissotIcon />
        </button>
        <button
          type="button"
          title="Детализация карты"
          aria-label="Детализация карты"
          aria-pressed={detailedMap}
          onClick={() => setDetailedMap(!detailedMap)}
          className={iconBtnPlain}
          style={{
            color: detailedMap ? NEON_BLUE : undefined,
            filter: iconGlow(detailedMap),
          }}
        >
          <DetailIcon />
        </button>
        <button
          type="button"
          title="Границы стран"
          aria-label="Границы стран"
          aria-pressed={showBorders}
          onClick={() => setShowBorders(!showBorders)}
          className={iconBtnPlain}
          style={{
            color: showBorders ? NEON_BLUE : undefined,
            filter: iconGlow(showBorders),
          }}
        >
          <BorderIcon />
        </button>
      </div>

      <div
        data-testid="area-distortion-label"
        className="absolute bottom-2 right-2 z-10 rounded border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-gray-300 backdrop-blur-md"
        title="Средневзвешенное искажение площадей в видимой области при текущих настройках"
      >
        Искажение площади:{' '}
        <span style={{ color: NEON_YELLOW }}>{formatDistortion(areaDistortion)}</span>%
      </div>
    </div>
  );
}
