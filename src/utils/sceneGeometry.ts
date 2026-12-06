// One-stop 3D geometry for the scene.
//
// The 3D scene draws four things that must describe the *same* projection: the
// developed graticule on the auxiliary surface, the surface↔globe intersection
// rings, the central-meridian ray fan, and the camera framing. Building them
// from one `SurfaceMapping` makes that guarantee structural instead of a
// convention four `useMemo`s happen to honour: one projection, one surface, one
// fitted region, one pass.
//
// See also `docs/specification.md` §6 and the cross-module invariants pinned by
// `utils/invariants.test.ts`.

import { RADIUS, safeWorldRadius } from '../constants/geometry';
import type { ProjectionParams } from '../domain/projection';
import {
  createSurfaceMapping,
  type AuxSurfaceParams,
  type SurfaceMapping,
} from './auxProjection';
import {
  computeAuxGraticuleFromMapping,
  computeAuxSphereIntersectionsFromSurface,
  type AuxGraticule,
  type AuxGraticuleOptions,
} from './auxSurface';
import type { ProjectionModel } from './projection';
import { computeCentralMeridianRaysFromMapping } from './rays';
import type { Vec3 } from './sphereGeometry';

export interface SceneGeometry {
  /** Normalized projection model every layer below was derived from. */
  model: ProjectionModel;
  /** Normalized parameters (identical to `model.params`). */
  params: ProjectionParams;
  /** The mapping used for the graticule and for every ray endpoint. */
  mapping: SurfaceMapping;
  /** The auxiliary developable surface (cylinder / cone / plane). */
  surface: AuxSurfaceParams;
  /** Projected meridians and parallels on the surface. */
  graticule: AuxGraticule;
  /** Real surface↔globe intersection circles (possibly empty). */
  rings: Vec3[][];
  /** Globe-surface → auxiliary-surface segments along the central meridian. */
  rays: [Vec3, Vec3][];
}

/**
 * Build every 3D layer for one set of projection parameters.
 *
 * Memoize the result on the parameters: it is the single recomputation the
 * whole 3D scene needs, and it replaces four independent ones (each of which
 * used to rebuild the projection, the surface and the fitted region on its
 * own).
 */
export function createSceneGeometry(
  params: ProjectionParams,
  options: AuxGraticuleOptions = {},
  radius = RADIUS,
): SceneGeometry {
  const worldRadius = safeWorldRadius(radius);
  const mapping = createSurfaceMapping(params, worldRadius);

  return {
    model: mapping.model,
    params: mapping.params,
    mapping,
    surface: mapping.surface,
    graticule: computeAuxGraticuleFromMapping(mapping, options),
    rings: computeAuxSphereIntersectionsFromSurface(
      mapping.surface,
      worldRadius,
    ),
    rays: computeCentralMeridianRaysFromMapping(mapping),
  };
}
