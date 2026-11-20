# AGENTS.md

## Project status
Working MVP of «Carto-Space» — an interactive cartographic-projection simulator (educational tool showing the 3D Earth ↔ 2D map relationship). Client-side SPA only: **no backend, no external APIs**; all projection math runs in-browser. Product/legacy specs live in `docs/BRD.md` (business, Russian) and `docs/specification.md` (technical, Russian); **this `AGENTS.md` is the authoritative implementation reference.** The app UI language must be Russian.

## Commands
Run from the project root:
- `npm run dev` — Vite dev server
- `npm run build` — `tsc -b && vite build` (typecheck + production build)
- `npm run lint` — ESLint
- `npm run test` — Vitest (`vitest run`); `npm run test:watch` for watch mode
- `npm run preview` — preview the built app

On Windows PowerShell `npm.ps1` may be blocked by execution policy; use `npm.cmd run <script>`.
Typecheck is part of `build` (`tsc -b`); there is no separate `typecheck` script. `lint` runs before `build` in CI, so lint errors fail the build there.

## Toolchain pins (do not upgrade)
Vite 6, React 19.1, TypeScript 5.8, Vitest 4, `jsdom` `^25.0.1`. Do not upgrade to Vite 8 / TS 6: they require Node ≥ 20.19, while CI uses Node 20. `jsdom` v27 pulls an ESM-only CSS parser that breaks on older Node 20 releases.

## Architecture (how it is wired)
- Single Zustand store `src/store/useAppStore.ts` is the **only** source of truth; UI / 2D / 3D components only read from it or call its actions. Actions: `setParam(key, value)` for the numeric params (`lambda0`, `phiOrigin`, `scaleFactor`), `setDistortion`, `setShowTissot`, `setShowBorders`, `setDetailedMap`, `setFamily`, `resetParams`, `applyPreset`, `loadGeoData`.
- `setFamily(family)` switches the projection class **and resets all params to the family defaults** (`lambda0=0, phiOrigin=0, scaleFactor=1`, plus the family-default `distortion`). `resetParams()` does the same reset for the *current* family without changing the family. Default distortion per family (exported as `DEFAULT_DISTORTION`, see `defaultParamsForFamily`): cylindrical → conformal, conic → equidistant, azimuthal → equal-area.
- `src/utils/projectionMapper.ts` maps (`family` × `distortion`) → a D3 projection:
  - **cylindrical**: Mercator (conformal), `geoCylindricalEqualArea().parallel(|phiOrigin|)` (equal-area), or a custom secant equirectangular `[λ·cos(|phiOrigin|), φ]` (equidistant). Rotate `[-lambda0, 0]` only; a normal cylinder must not rotate latitude.
  - **conic**: ConicConformal / ConicEqualArea / ConicEquidistant with **signed** `parallels([phiOrigin, phiOrigin])`, rotate `[-lambda0, 0]`. Negative φ₀ gives a southern cone. `|phiOrigin| < 10°` uses the exact cylinder limit (the apex is at infinity).
  - **azimuthal**: Stereographic / AzimuthalEqualArea / AzimuthalEquidistant, rotate `[-lambda0, -phiOrigin]` (the tangent point moves to the projection centre).
  - Standard parallels are clamped to 85° (`CYLINDER_MAX_PARALLEL`, `CONE_MAX_PARALLEL`). The raw projection uses `.scale(MAP_SCALE)` (Mercator secant: `MAP_SCALE·cos(φ₀)`) and `.translate([VIEW_CENTER_X, VIEW_CENTER_Y])`; the fixed scale/translate are used only by the 3D ray maths.
- `scaleFactor` (0.9…1.1) is **auxiliary-figure immersion only**. It does not alter the 2D projection or zoom the map. `fitProjectionToView` always fits the map to its container with `FIT_MARGIN`.
- `makeFitTarget(params)` picks a finite fit region: `±85°` latitude band for cylindrical, `φ₀ ± 75°` band for conic, and a `100°` spherical cap for stereographic; other azimuthal projections use the `±85°` band. A full `{type:'Sphere'}` is infinite for Mercator (poles), conic conformal (far pole) and stereographic (antipode), so a full-Sphere `fitExtent` would collapse the map.
- `src/utils/sphereGeometry.ts` is the **pure math core**: world coordinates (`+Z` = lon 0, `+X` = east, `+Y` = north), `lonLatToVec3`, tangent basis, cylinder/cone parameters, cone–sphere intersections. No Three.js.
- `src/utils/auxSurfaceGeometry.ts` builds the auxiliary surface, its wireframe graticule in **world coordinates**, real surface↔globe intersection rings, and the central-meridian ray fan. Surface, rings and rays share `sphereGeometry.ts`, so they can never drift apart.
- 3D scene `src/components/GlobeScene.tsx` composes four thin components (all flat under `components/`): `Globe.tsx` (transparent dark sphere with neon-blue 3D-line coastlines + graticule), `AuxSurface.tsx` (neon-orange wireframe of the developable surface — cylinder/cone/plane), `IntersectionRings.tsx` (white rings where the surface actually meets the globe; 0/1/2 circles, or a small marker at an azimuthal tangency point), and `Rays.tsx` (yellow beams from the **globe surface** to the auxiliary surface). `GlobeScene` adds `OrbitControls` (`makeDefault`, pan disabled) so the user can rotate/zoom and see the surface's true 3D orientation. There is no light-source mesh: rays start on the sphere per BRD §5.3.
- Cylinder radius is `R·cos(φ₀)·s`; a cone is tangent at `φ₀` and shifted along its axis by `(s−1)·CONE_SHIFT_PER_SCALE` (immersed for `s<1`, detached for `s>1`), truncated at `CONE_MAX_RADIUS_FACTOR`; an azimuthal plane is tangent at `(λ₀, φ₀)` and its size scales with `s`.
- `src/store/selectors.ts` exposes `useProjectionParams()` (memoized `ProjectionParams` slice), `useMapProjectionParams()` (same without `scaleFactor`, so the 2D map does not re-render on immersion changes) and `useGeoData()` so consumers read data as one object instead of subscribing to every field. `GlobeScene`, `Map2D`, `ControlPanel` use them.
- `src/components/ui/` holds shared styling extracted from `ControlPanel`: `icons.tsx` (all SVG icons), `styles.ts` (`labelClass`, `activeTab`, `inactiveTab`, `iconBtn`, `iconBtnPlain`, `iconGlow`), and `labels.ts` (Russian `FAMILY_*` / `DISTORTION_*` option lists + label maps). Keep cross-component UI here, not in a component file, to avoid `react-refresh` export warnings.
- `src/components/Dropdown.tsx` is a generic `Dropdown<T extends string>` (a `button` + popover, variants `button` / `inline`) — it backs the math-model selector in `ControlPanel.tsx` and the EPSG-filter selects in `EpsgCatalog.tsx`. It is unit-tested.
- `src/components/EpsgCatalog.tsx`: modal rendered via `createPortal` to `document.body` (so it isn't trapped by the panel's `backdrop-blur` containing block). It lists real EPSG CRS whose projection is representable by the nine models; entries that need two standard parallels are marked `≈` (approximation). Selecting a row calls `applyPreset(row.params)` and closes.

## Store shape (verified in code)
```ts
family: 'cylindrical' | 'conic' | 'azimuthal';
distortion: 'conformal' | 'equalArea' | 'equidistant';
lambda0: number;       // -180...180  central meridian
phiOrigin: number;     // -90...90    standard parallel / tangent latitude
scaleFactor: number;   // 0.9...1.1   auxiliary-figure immersion
showTissot: boolean;
showBorders: boolean;                 // 2D country-border layer toggle (default false)
detailedMap: boolean;                 // 2D map detail toggle (default false)
geoJsonData: FeatureCollection | null;       // land-110m, 3D globe + lightweight 2D land
land50GeoJson: FeatureCollection | null;     // land-50m, detailed 2D land
countriesGeoJson: FeatureCollection | null;  // countries-50m, detailed 2D borders
countries110GeoJson: FeatureCollection | null; // countries-110m, lightweight 2D borders
geoDataStatus: 'idle' | 'loading' | 'ready' | 'error';
geoDataError: string | null;
```
`falseEasting` / `falseNorthing` were removed: the map auto-fits, so a projected-space translation has no visible effect. `isEllipsoid` was removed — the model is **spherical** (D3 projections are spherical too; ellipsoidal support is out of scope).

Map data is bundled locally (no runtime/external API): `public/world-110m.topojson` (Natural Earth 1:110m land), plus `public/land-50m.json`, `public/countries-50m.json`, `public/countries-110m.json`. All four are **TopoJSON** (`{type:'Topology'}` with `objects.land` / `objects.countries`); despite the `.json` extension they are parsed via `topojson-client`'s `feature()`, not fetched as GeoJSON. `loadGeoData` fetches all four in parallel; one failed file does not abort the others. It is idempotent: a second call while `loading` or after `ready` is a no-op (React StrictMode-safe). If every fetch fails, `geoDataStatus='error'` and `Map2D` shows a retry button.

## 2D map
`Map2D` measures its container via `ResizeObserver`, fits the projection with `fitProjectionToView`, and memoizes:
- the D3 `pathGenerator` (projection + fit) on the params and viewport size;
- land / border / Tissot path strings on the data and `pathGenerator`, so toggling overlays does not re-run D3 path generation for thousands of coordinates.

Layers: graticule (`geoGraticule10`), land (lightweight 110m or detailed 50m), optional country borders (110m/50m), optional Tissot indicatrices (`geoCircle` radius 5° on a staggered 30° grid). The **Индикатрисы Тиссо**, **Детализация карты** and **Границы стран** buttons are always visible together in the map's top-right corner. If the detailed 50m land/borders fail to load, the map falls back to the 110m counterparts instead of blanking.

The map's **bottom-right corner** shows `Искажение площади: NN%` — `computeAreaDistortion(params)` samples local area-scale factors on a 10° lon/lat grid inside the same fit target that sizes the map, discards folded/clipped cells and discontinuity artifacts, and reports the area-weighted mean excess over the least-distorted sampled cell. Equal-area projections → ~0%; the metric is scale-invariant. The azimuthal antipode (a boundary/singularity) is excluded from the sample.

## Hard rules / conventions (from spec, enforced in code)
- Strict TypeScript: no `any` in component props; type TopoJSON/GeoJSON collections.
- Wrap D3 projection / `pathGenerator` / geometry / ray math in `useMemo` — real-time perf requirement, never recompute per frame.
- All controls visible at once (no hidden/nested control levels).
- Earth model is spherical; do not add ellipsoid math.
- Do not rotate latitude for cylindrical or conic projections; only azimuthal is oblique.
- Do not reintroduce `scaleFactor` into the 2D projection/fit (it is 3D immersion).
- Per spec §9.3, WebGL/`<Canvas>` and SVG `d` attributes are intentionally **not** unit-tested.

## Gotchas an agent will likely miss
- **Native `<select>` popups ignore CSS `background` on most browsers (they render white).** Use `Dropdown.tsx`; do NOT replace it with a native `<select>`.
- The three family buttons in `ControlPanel` are a single segmented control (overlapping borders via `-ml-px`, `z-10` on the active one) — keep the segmented look when editing.
- The EPSG modal is a fixed `920px × 80vh` (capped by `max-w-[calc(100vw-2rem)]`) with `table-fixed` + `<colgroup>` so column widths never shift when filtering.
- The EPSG catalog contains **real** authority codes only; do not add invented codes or ESRI codes presented as EPSG. Entries with two standard parallels are marked `approx`.
- `public/world-110m.topojson`, `land-50m.json`, `countries-50m.json`, `countries-110m.json` are TopoJSON despite the `.json` names. `public/favicon.svg` is the app icon.
- The 3D coordinate convention is `+Z` = lon 0, `+X` = east, `+Y` = north. Changing `lonLatToVec3` changes both the globe and the aux figure; update the tests.
- The cone is a **signed** standard parallel: `phiOrigin=-40` is a southern cone, not `|φ₀|` with a flipped group.

## Design tokens
`src/constants/designTokens.ts`: `BG = '#05050A'`, `NEON_BLUE = '#00e5ff'` (globe, coastlines, active text), `NEON_ORANGE = '#ff6a00'` (aux wireframe, Tissot), `NEON_YELLOW = '#ffe600'` (rays + distortion value), `NEON_WHITE = '#ffffff'` (intersection rings), `GRATICULE = '#334155'` (2D structural grid), `NEON_BLUE_LINE` / `NEON_ORANGE_SOFT` alpha variants, `NEON_DIVIDER` / `NEON_DIVIDER_GLOW`. Import these — do not hard-code hex in components. Glass panels: `bg-white/5 backdrop-blur-md border-white/10`; body text `text-gray-300`; active `text-neon-blue`. The three top-level regions — `ControlPanel`, `GlobeScene` (left column) and `Map2D` (right) — have **no** glass panel background; they are separated only by thin `border-white/10`/neon divider lines.

## CI
`.github/workflows/ci.yml` runs `npm ci` → `lint` → `build` → `test` on push/PR (GitHub-hosted Ubuntu, Node 20).

## Workflow rules (standing, set by user)
Apply these after **any** code change in this repo:
1. **Keep tests in sync with code.** After editing any source, add or update tests so every changed behaviour is covered (aim for all realistic scenarios). Per spec §9.3, WebGL/`<Canvas>` and SVG `d` attributes stay intentionally untested.
2. **Run the whole suite.** After any code change, run `npm run test` (and ideally `npm run lint` + `npm run build`) and do not leave failing tests.
3. **Keep docs in sync.** If a code change alters functionality, update the affected docs to match: `docs/BRD.md`, `docs/specification.md`, `AGENTS.md`, and `README.md`.
4. **Commit after every change.** After changing any file, stage and commit all modifications to Git (with a concise, repo-style message). Do not leave edits uncommitted between turns.
