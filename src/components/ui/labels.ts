import type { DistortionModel, ProjectionFamily } from '../../store/useAppStore';

// Single source for the Russian family / distortion labels, shared by the
// ControlPanel option lists and the EpsgCatalog table/filters.
export const FAMILY_LABEL: Record<ProjectionFamily, string> = {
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

export const FAMILY_OPTIONS: LabeledOption<ProjectionFamily>[] = (
  Object.keys(FAMILY_LABEL) as ProjectionFamily[]
).map((value) => ({ value, label: FAMILY_LABEL[value] }));

export const DISTORTION_OPTIONS: LabeledOption<DistortionModel>[] = (
  Object.keys(DISTORTION_LABEL) as DistortionModel[]
).map((value) => ({ value, label: DISTORTION_LABEL[value] }));
