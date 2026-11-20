import { useEffect } from 'react';
import { useAppStore } from './store/useAppStore';
import ControlPanel from './components/ControlPanel';
import Map2D from './components/Map2D';
import GlobeScene from './components/GlobeScene';
import { NEON_DIVIDER, NEON_DIVIDER_GLOW } from './constants/designTokens';

export default function App() {
  const loadGeoData = useAppStore((s) => s.loadGeoData);

  useEffect(() => {
    void loadGeoData();
  }, [loadGeoData]);

  return (
    <div className="relative flex h-full w-full overflow-hidden p-3">
      <div className="relative flex w-1/3 min-w-0 flex-col pr-3">
        <div className="shrink-0 pb-3">
          <ControlPanel />
        </div>
        <div
          className="h-px shrink-0"
          style={{ background: NEON_DIVIDER, boxShadow: NEON_DIVIDER_GLOW }}
        />
        <div className="min-h-0 flex-1 pt-3">
          <GlobeScene />
        </div>
        <div
          className="pointer-events-none absolute bottom-0 top-0"
          style={{
            left: '100%',
            width: 1,
            background: NEON_DIVIDER,
            boxShadow: NEON_DIVIDER_GLOW,
          }}
        />
      </div>
      <div className="w-2/3 min-w-0 pl-3">
        <Map2D />
      </div>
    </div>
  );
}
