import type { DistortionModel, ProjectionFamily } from '../../domain/projection';
import { DISTORTION_MODELS, PROJECTION_FAMILIES } from '../../domain/projection';

// Single source for the Russian family / distortion labels, shared by the
// ControlPanel option lists and the EpsgCatalog table/filters.
const FAMILY_LABEL: Record<ProjectionFamily, string> = {
  cylindrical: 'Цилиндрическая',
  conic: 'Коническая',
  azimuthal: 'Азимутальная',
};

export const DISTORTION_LABEL: Record<DistortionModel, string> = {
  conformal: 'Равноугольная',
  equalArea: 'Равновеликая',
  equidistant: 'Равнопромежуточная',
};

export interface LabeledOption<T extends string> {
  value: T;
  label: string;
}

export const FAMILY_OPTIONS: LabeledOption<ProjectionFamily>[] =
  PROJECTION_FAMILIES.map((value) => ({ value, label: FAMILY_LABEL[value] }));

export const DISTORTION_OPTIONS: LabeledOption<DistortionModel>[] =
  DISTORTION_MODELS.map((value) => ({ value, label: DISTORTION_LABEL[value] }));
