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
- `src/domain/projection.ts` is the **type + parameter-rules source**: `ProjectionFamily`, `DistortionModel`, `ProjectionParams`, numeric ranges, `DEFAULT_DISTORTION`, `DEFAULT_PHI_ORIGIN`, `defaultParamsForFamily`, `normalizeProjectionParams`, `mergeProjectionParams`. It has no React/D3/Three imports. The store re-exports the public types/defaults for compatibility.
- `src/domain/parallels.ts` is the shared **standard-parallel policy**: `cylindricalStandardParallel` (absolute, clamped to 85°), `conicStandardParallel` (signed, clamped to ±85°) and `isConicCylinderLimit` (`|φ₀| < 10°`). `utils/projection.ts`, `utils/sphereGeometry.ts` and `utils/rays.ts` all consume it, so the 2D map and the 3D surface can never disagree about the sign or the clamp.
- `src/domain/geoData.ts` owns TopoJSON loading and layer selection: two sources (`countries-50m.json`, `countries-110m.json`, resolved against Vite's `BASE_URL`), each containing both `land` and `countries` objects. `GeoData` is `{ detailed: GeoLayerSet | null; lightweight: GeoLayerSet | null }`; a set has nullable `land`/`countries`. Features with a null or structurally non-drawable geometry are discarded. Helpers: `hasDrawableGeometry`, `hasDrawableFeatures`, `hasGeoLand`, `selectGlobeLand`, `selectMapLayers`; selection treats an empty layer as missing and falls back per layer.
- Single Zustand store `src/store/useAppStore.ts` is the **only** source of truth; UI / 2D / 3D components only read from it or call its actions. Actions: `setParam(key, value)` for the numeric params (`lambda0`, `phiOrigin`, `scaleFactor`), `setDistortion`, `setShowTissot`, `setShowBorders`, `setDetailedMap`, `setFamily`, `resetParams`, `applyPreset`, `loadGeoData`.
- `setParam` clamps to the documented ranges and **ignores** non-finite values (`lambda0` ±180, `phiOrigin` ±90, `scaleFactor` 0.9…1.1): an invalid slider value leaves the current value untouched. `applyPreset` merges only defined, finite fields (invalid family/distortion/non-finite numerics keep the current value) and clamps the result; it preserves overlay/geo state. Unknown runtime action values are ignored.
- `setFamily(family)` switches the projection class **and resets all params to the family defaults** (`lambda0=0`, `scaleFactor=1`, plus the family-default `phiOrigin` and `distortion`). `phiOrigin` is 0 for cylindrical/azimuthal and **45° for conic**: a conic parallel at 0 would immediately hit the cylinder limit and show a cylinder, not a cone. `resetParams()` does the same reset for the *current* family without changing the family. Default distortion per family (exported as `DEFAULT_DISTORTION`): cylindrical → conformal, conic → equidistant, azimuthal → equal-area.
- `src/utils/projection.ts` maps (`family` × `distortion`) → a D3 projection and owns the fit target:
  - **cylindrical**: Mercator (conformal), a local Lambert cylindrical equal-area raw projection `[λ·cos(|phiOrigin|), sin φ / cos(|phiOrigin|)]` (equal-area), or a secant equirectangular `[λ·cos(|phiOrigin|), φ]` (equidistant). The equal-area model is implemented locally, so `d3-geo-projection` is not a dependency. Rotate `[-lambda0, 0]` only; a normal cylinder must not rotate latitude.
  - **conic**: ConicConformal / ConicEqualArea / ConicEquidistant with **signed** `parallels([phiOrigin, phiOrigin])`, rotate `[-lambda0, 0]`. Negative φ₀ gives a southern cone. `|phiOrigin| < 10°` uses the secant-cylinder approximation: the apex is at infinity at 0°, while keeping the same standard parallel keeps the 3D cylinder and the 2D map consistent.
  - **azimuthal**: Stereographic / AzimuthalEqualArea / AzimuthalEquidistant, rotate `[-lambda0, -phiOrigin]` (the tangent point moves to the projection centre).
  - Standard parallels are clamped to 85° (`CYLINDER_MAX_PARALLEL`, `CONE_MAX_PARALLEL`) through `domain/parallels.ts`. All projections call `.center([0, 0])` explicitly and use `.scale(MAP_SCALE)`, except **secant Mercator** (`MAP_SCALE·cos|φ₀|`) and **stereographic** (`2·MAP_SCALE`, because d3's raw stereographic is half-scale at the tangent point). This normalization makes “local scale = MAP_SCALE at the reference point” true for all nine models, which the rays and the area metric rely on. The raw projection uses `.translate([VIEW_CENTER_X, VIEW_CENTER_Y])`; the fixed scale/translate are also used by the area metric and the projected 3D graticule.
- `scaleFactor` (0.9…1.1) is **auxiliary-figure immersion only**. It does not alter the 2D projection or zoom the map. `fitProjectionToView` always fits the map to its container with `FIT_MARGIN`.
- `makeFitTarget(params)` picks a finite fit region: `±85°` latitude band for cylindrical, `φ₀ ± 75°` band for conic, and a `100°` spherical cap around `(λ₀, φ₀)` for **all** azimuthal models. A full `{type:'Sphere'}` is infinite for Mercator (poles), conic conformal (far pole) and stereographic (antipode), so a full-Sphere `fitExtent` would collapse the map. `isInsideFitTarget` uses the exact band/cap formulas for the distortion sampler.
- `src/utils/areaDistortion.ts` is the area-distortion metric: sample local area scale on a 5° lon/lat grid inside the fit target, skip the projection seam (λ₀ + 180° for cylindrical/conic) and folded quads, then report the **exact spherical-area-weighted** mean **absolute** deviation from the nominal area scale `MAP_SCALE²`. Each sample compares the projected cell with the exact spherical cell area `Δλ·(sin φ₂ − sin φ₁)`, and the cell weight is `sin φ₂ − sin φ₁` as well (not a flat `cos φ` approximation). Equal-area projections → 0; compression and stretching are both counted; a secant projection is at 0 on its standard parallel. The metric returns `null` when no sample is measurable, and `Map2D` hides the label instead of showing a fake 0%.
- `src/utils/sphereGeometry.ts` is the **pure math core**: world coordinates (`+Z` = lon 0, `+X` = east, `+Y` = north), `lonLatToVec3`, `greatCircleArc` (subdivides a long sphere chord along the geodesic), the analytic tangent basis (including a longitude-dependent basis at the poles), cylinder/cone parameters, cone–sphere intersections. No Three.js.
- `src/utils/auxSurface.ts` builds the auxiliary surface (`cylinder` / `cone` / `plane`), its **projected** wireframe graticule, real surface↔globe intersection rings, and the azimuthal tangency marker. `computeAuxGraticule(params)` runs the same d3 projection and the same `RADIUS / MAP_SCALE` factor as the rays, so the 3D figure shows the map's actual meridians/parallels. On a cone the map is a sector: meridian azimuths are `n·Δλ` with `n = sin|φ₀|`, parallels/rings are arcs of `2πn`, and the plane size comes from the 100° azimuthal cap (see `azimuthalPlaneRadiusFactor`) instead of a fixed constant. Surface, rings and rays share `sphereGeometry.ts`, so they can never drift apart.
- `src/utils/rays.ts` builds the central-meridian ray fan. Each segment starts on the globe surface and ends on the auxiliary surface; the cylinder uses the projection's vertical coordinate directly, the cone converts the projected distance to a **slant** distance and then to axial height with `cos φ₀`, and the plane maps `(dx, dy)` into its tangent frame.
- `src/utils/tissot.ts` builds the Tissot indicatrices. `src/utils/geoLines.ts` extracts finite polyline/ring coordinates from GeoJSON (Polygon, MultiPolygon, LineString, MultiLineString and nested GeometryCollection) and unwraps longitudes so an edge crossing the antimeridian stays a short segment instead of becoming a chord through the globe; `Globe.tsx` uses it to draw all coastlines as one merged `LineSegments` object, subdividing each edge with `greatCircleArc` so 3D coastlines follow the sphere exactly where the 2D map uses geodesics.
- 3D scene `src/components/GlobeScene.tsx` composes four thin components (all flat under `components/`): `Globe.tsx` (transparent dark sphere with neon-blue 3D-line coastlines + graticule), `AuxSurface.tsx` (neon-orange wireframe of the developable surface — cylinder/cone/plane), `IntersectionRings.tsx` (white lines where the surface actually meets the globe; 0/1/2 circles, cone-sector arcs, or a small marker at an azimuthal tangency point), and `Rays.tsx` (yellow beams from the **globe surface** to the auxiliary surface). `GlobeScene` adds `OrbitControls` (`makeDefault`, pan disabled) so the user can rotate/zoom and see the surface's true 3D orientation. There is no light-source mesh: rays start on the sphere per BRD §5.3.
- `App.tsx` lazy-loads `GlobeScene` (Three.js is the heaviest bundle part) and wraps it in `ErrorBoundary.tsx` + `Suspense`, so a WebGL/lazy-chunk failure shows a Russian fallback with a retry button instead of crashing the whole app. The initial bundle contains only the control panel and the 2D map.
- Cylinder radius is `R·cos(φ₀)·s`; a cone is tangent at `φ₀` and shifted along its axis by `(s−1)·CONE_SHIFT_PER_SCALE` (immersed for `s<1`, detached for `s>1`), truncated at `CONE_MAX_RADIUS_FACTOR`; an azimuthal plane is tangent at `(λ₀, φ₀)` and its side is `2·R·azimuthalPlaneRadiusFactor(distortion)·s·1.02`, so at `s = 1` the whole 100° fitted cap fits on the plane. A cone with `s<1` can produce one **or** two real intersection circles: when the shifted apex lies inside the sphere, the cone exits it only once. A tangent cone (`s=1`) always has exactly one circle.
- `src/store/selectors.ts` exposes `useProjectionParams()` (memoized `ProjectionParams` slice), `useMapProjectionParams()` (same without `scaleFactor`, so the 2D map does not re-render on immersion changes), `useGeoData()` (the `GeoData | null` object) and `useGlobeLand()` (lightweight land, detailed fallback). `GlobeScene`, `Map2D`, `ControlPanel` use them.
- `src/hooks/useElementSize.ts` is the `ResizeObserver`-based container-size hook used by `Map2D`.
- `src/components/ui/` holds shared styling extracted from `ControlPanel`: `icons.tsx` (all SVG icons), `styles.ts` (`labelClass`, `activeTab`, `inactiveTab`, `iconBtn`, `iconBtnPlain`, `iconGlow`), `Slider.tsx` (range control with degree/scale formatting), and `labels.ts` (Russian `FAMILY_*` / `DISTORTION_*` option lists + label maps). Keep cross-component UI here, not in a component file, to avoid `react-refresh` export warnings.
- `src/components/Dropdown.tsx` is a generic `Dropdown<T extends string>` (a `button` + popover, variants `button` / `inline`) — it backs the math-model selector in `ControlPanel.tsx` and the EPSG-filter selects in `EpsgCatalog.tsx`. It supports ArrowUp/ArrowDown/Home/End/Escape, moves focus to the selected option on open, and restores focus to the trigger on Escape/selection. It is unit-tested.
- `src/components/EpsgCatalog.tsx`: modal rendered via `createPortal` to `document.body` (so it isn't trapped by the panel's `backdrop-blur` containing block). It lists real EPSG CRS whose projection is representable by the nine models; entries that need two standard parallels **or** a polar-stereographic standard parallel are marked `≈` (approximation). Selecting a row calls `applyPreset(row.params)` and closes. The modal traps Tab focus, starts on its close button and restores focus to the opener on unmount.

## Store shape (verified in code)
```ts
family: 'cylindrical' | 'conic' | 'azimuthal';
distortion: 'conformal' | 'equalArea' | 'equidistant';
lambda0: number;       // -180...180  central meridian (clamped)
phiOrigin: number;     // -90...90    standard parallel / tangent latitude (clamped)
scaleFactor: number;   // 0.9...1.1   auxiliary-figure immersion (clamped)

showTissot: boolean;
showBorders: boolean;                 // 2D country-border layer toggle (default false)
detailedMap: boolean;                 // 2D map detail toggle (default false)

geoData: GeoData | null;              // { detailed, lightweight } — see domain/geoData.ts
geoDataStatus: 'idle' | 'loading' | 'ready' | 'error';
geoDataError: string | null;
```
`GeoData` replaces the old four flat `FeatureCollection | null` fields. Each `GeoLayerSet` contains `land` and `countries` (both `FeatureCollection | null`). `falseEasting` / `falseNorthing` and `isEllipsoid` were removed: the map auto-fits, so a projected-space translation has no visible effect; the model is **spherical** (D3 projections are spherical too; ellipsoidal support is out of scope).

Map data is bundled locally (no runtime/external API): `public/countries-110m.json` and `public/countries-50m.json`, fetched from Vite's `BASE_URL` so sub-path deployments work. Both are **TopoJSON** topologies with `objects.land` and `objects.countries`, parsed via `topojson-client`'s `feature()`; empty/null/non-drawable-geometry features are discarded. Two files replace the old four (the former `world-110m.topojson` and `land-50m.json` were redundant standalone land layers). `loadGeoData` fetches both in parallel; one failed file does not abort the other. It is idempotent: concurrent calls share one in-flight promise, and a call after `ready` **with land** is a no-op (React StrictMode-safe); a `loading` state without an in-flight promise is treated as stale and restarts the load. If neither resolution provides land, `geoDataStatus='error'` and `Map2D` shows a retry button; a `ready` state that still has no drawable land also offers retry. Consumers fall back in **both** directions and per layer: detailed mode uses 50m and falls back to 110m; lightweight mode uses 110m and falls back to 50m; an empty layer is treated as missing. Malformed geometry structures (null coordinates, non-array rings, null children) are rejected structurally rather than throwing.

## 2D map
`Map2D` measures its container via `useElementSize`, fits the projection with `fitProjectionToView`, and memoizes:
- the D3 `pathGenerator` (projection + fit) and graticule path on the params and viewport size;
- land / border / Tissot path strings on the data and `pathGenerator`, so toggling overlays does not re-run D3 path generation for thousands of coordinates.

Layers: graticule (`geoGraticule10`), land (lightweight 110m or detailed 50m), optional country borders (110m/50m), optional Tissot indicatrices (`geoCircle` radius 5° on a staggered 30° grid). The **Индикатрисы Тиссо**, **Детализация карты** and **Границы стран** buttons are always visible together in the map's top-right corner. If the selected 50m/110m layer is missing or empty, the map falls back to the other resolution instead of blanking.

The map's **bottom-right corner** shows `Искажение площади: NN%` once data is available — `computeAreaDistortion(params)` samples local area-scale factors on a 5° lon/lat grid inside the same finite fit target that sizes the map, skips the projection seam and folded cells, and reports the exact spherical-area-weighted mean absolute deviation from `MAP_SCALE²`. Equal-area projections → ~0%; the metric counts compression as well as stretching and is measured on the raw `MAP_SCALE` projection (the arbitrary fit scale cannot distort the ratio). The azimuthal antipode (a boundary/singularity) is outside the 100° cap and therefore never sampled. The function returns `null` when nothing is measurable; the label is hidden while the map is unavailable or the metric is null, so the UI never shows a misleading `0%`.

## Hard rules / conventions (from spec, enforced in code)
- Strict TypeScript: no `any` in component props; type TopoJSON/GeoJSON collections.
- Wrap D3 projection / `pathGenerator` / geometry / ray math in `useMemo` — real-time perf requirement, never recompute per frame.
- All controls visible at once (no hidden/nested control levels).
- Earth model is spherical; do not add ellipsoid math.
- Do not rotate latitude for cylindrical or conic projections; only azimuthal is oblique.
- Do not reintroduce `scaleFactor` into the 2D projection/fit (it is 3D immersion).
- A conic map is a **sector**, not a full cone: meridian azimuths are `n·Δλ` (`n = sin|φ₀|`), parallels are arcs of `2πn`, and intersection rings are sector arcs. Never draw a full 360° cone graticule/ring.
- Long globe coastline edges must be subdivided with `greatCircleArc`; a raw 3D chord cuts through the sphere and disagrees with d3's geodesic 2D paths.
- Per spec §9.3, WebGL/`<Canvas>` and SVG `d` attributes are intentionally **not** unit-tested.

## Gotchas an agent will likely miss
- **Native `<select>` popups ignore CSS `background` on most browsers (they render white).** Use `Dropdown.tsx`; do NOT replace it with a native `<select>`.
- The three family buttons in `ControlPanel` are a single segmented control (overlapping borders via `-ml-px`, `z-10` on the active one) — keep the segmented look when editing.
- The EPSG modal is a fixed `920px × 80vh` (capped by `max-w-[calc(100vw-2rem)]`) with `table-fixed` + `<colgroup>` so column widths never shift when filtering.
- The EPSG catalog contains **real** authority codes only; do not add invented codes or ESRI codes presented as EPSG. Entries with two standard parallels or a polar-stereographic standard parallel are marked `approx`.
- For two-parallel conic CRS the preset uses the equivalent tangent parallel `φ₀ = asin(n)` rounded to the 0.5° slider step, not the CRS latitude of origin. `n` is the LCC cone constant or the Albers `(sin φ₁ + sin φ₂) / 2`. For LCC this matches the two-parallel shape up to a uniform scale; for Albers it matches the sector angle but not the radial profile, so those entries are marked `≈`. Do not “fix” these back to `lat_0` (e.g. EPSG:3034 uses 51°, not 52°).
- `public/countries-50m.json` and `public/countries-110m.json` are TopoJSON, not GeoJSON, and each contains **both** `land` and `countries`; do not re-add the redundant standalone land files. `public/favicon.svg` is the app icon; `index.html` must keep using `%BASE_URL%` for it. Static geo-data URLs must stay relative to `import.meta.env.BASE_URL`; a leading slash breaks sub-path deployments.
- GeoJSON geometry handling lives in `utils/geoLines.ts`, not in `Globe.tsx`. It must recurse into `GeometryCollection` and accept LineString/MultiLineString as well as polygons; silently dropping a geometry type makes coastlines disappear for some datasets. It also **unwraps longitudes** (shifts by multiples of 360°) so antimeridian edges stay short; removing that turns parts of the 110m coastline into chords through the sphere.
- Cone–sphere intersection tangency is detected with a **scale-aware discriminant tolerance**. A fixed absolute epsilon classifies some tangent cones (e.g. 20°) as two roots and draws a duplicated white ring; any change here needs the `no duplicate tangent ring` test.
- The 3D coordinate convention is `+Z` = lon 0, `+X` = east, `+Y` = north. Changing `lonLatToVec3` changes both the globe and the aux figure; update the tests.
- The cone is a **signed** standard parallel: `phiOrigin=-40` is a southern cone, not `|φ₀|` with a flipped group.
- On a cylinder, the white geometric intersection rings and the orange projected standard parallel are different lines unless `s = 1` and `φ₀ = 0`; with `s ≠ 1` the rings are at `arccos(r/R)`, and at `φ₀ ≠ 0` the map's `y(φ₀)` is not `R·sin φ₀`. The cylinder is a map canvas, not a radial projection. Do not “fix” this by shifting the projection's y origin.
- The stereographic projection needs the `2·MAP_SCALE` factor; removing it silently breaks the ray scale and the area metric.
- The cone ray endpoint uses the **slant-to-axial** factor `cos φ₀`; do not map the 2D vertical distance directly to axial height.
- `computeAuxGraticule(params)` deliberately takes the projection parameters, not a pre-built surface: it must run the same d3 projection/scale as `Map2D` and `rays`. Replacing it with an evenly spaced generic grid breaks the core 3D↔2D correspondence.
- The cone azimuth is compressed by `n = sin|φ₀|`; meridians, parallels, and intersection rings must all use that cone constant and the same central-meridian offset. A full 360° cone graticule/ring is wrong.
- The azimuthal plane side is derived from the 100° cap and the distortion model (`azimuthalPlaneRadiusFactor`), not from `AUX_LENGTH`; a fixed 2.6·R plane clips stereographic rays at ~60°.
- The tangent basis at a pole depends on the requested longitude; it is intentionally analytic rather than a fixed `[1,0,0]` frame.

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
