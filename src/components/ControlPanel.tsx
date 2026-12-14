import { useCallback, useRef, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import { useProjectionParams } from '../store/selectors';
import {
  NUMERIC_PARAM_RANGES,
  PHI_ORIGIN_RANGES,
  type DistortionModel,
  type ProjectionFamily,
} from '../domain/projection';
import EpsgCatalog from './EpsgCatalog';
import Dropdown from './Dropdown';
import Slider from './ui/Slider';
import { FamilyIcon, EpsgIcon, ResetIcon } from './ui/icons';
import { labelClass, activeTab, inactiveTab, iconBtn } from './ui/styles';
import { FAMILY_OPTIONS, DISTORTION_OPTIONS } from './ui/labels';

const familyButton =
  'relative flex h-9 w-[54px] items-center justify-center transition';

export default function ControlPanel() {
  const [catalogOpen, setCatalogOpen] = useState(false);
  const { family, distortion, lambda0, phiOrigin, scaleFactor } =
    useProjectionParams();
  const setParam = useAppStore((s) => s.setParam);
  const setDistortion = useAppStore((s) => s.setDistortion);
  const setFamily = useAppStore((s) => s.setFamily);
  const resetParams = useAppStore((s) => s.resetParams);
  const applyPreset = useAppStore((s) => s.applyPreset);
  const closeCatalog = useCallback(() => setCatalogOpen(false), []);
  const familyButtons = useRef<Array<HTMLButtonElement | null>>([]);

  const selectFamily = (next: ProjectionFamily) => {
    if (next !== family) setFamily(next);
  };

  return (
    <div className="flex flex-col gap-3.5 px-3 py-3">
      <div className="flex items-center gap-1">
        <div
          role="radiogroup"
          aria-label="Семейство проекций"
          className="flex overflow-hidden rounded-md border border-neon-blue/50 bg-panel-bg drop-shadow-[0_0_3px_var(--color-neon-blue-soft)]"
          onKeyDown={(event) => {
            const forward =
              event.key === 'ArrowRight' || event.key === 'ArrowDown';
            const backward =
              event.key === 'ArrowLeft' || event.key === 'ArrowUp';
            if (!forward && !backward) return;
            event.preventDefault();
            const current = FAMILY_OPTIONS.findIndex(
              (option) => option.value === family,
            );
            const delta = forward ? 1 : -1;
            const next =
              (current + delta + FAMILY_OPTIONS.length) % FAMILY_OPTIONS.length;
            setFamily(FAMILY_OPTIONS[next].value);
            // Roving tabindex: move focus with selection so the next arrow key
            // starts from the newly active radio button.
            familyButtons.current[next]?.focus();
          }}
        >
          {FAMILY_OPTIONS.map((option, index) => (
            <button
              key={option.value}
              ref={(element) => {
                familyButtons.current[index] = element;
              }}
              type="button"
              role="radio"
              title={option.label}
              aria-label={option.label}
              aria-checked={family === option.value}
              tabIndex={family === option.value ? 0 : -1}
              onClick={() => selectFamily(option.value)}
              className={`${familyButton} rounded-none border-r border-neon-blue/30 last:border-r-0 ${
                index > 0 ? '-ml-px' : ''
              } ${family === option.value ? activeTab : inactiveTab}`}
            >
              <FamilyIcon family={option.value} />
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            title="Библиотека EPSG"
            aria-label="Библиотека EPSG"
            onClick={() => setCatalogOpen(true)}
            className={`${iconBtn} hover:bg-neon-blue/10 hover:shadow-[0_0_8px_var(--color-neon-blue-soft)]`}
          >
            <EpsgIcon />
          </button>
          <button
            type="button"
            title="Сбросить параметры"
            aria-label="Сбросить параметры"
            onClick={() => resetParams()}
            className={`${iconBtn} hover:bg-neon-blue/10 hover:shadow-[0_0_8px_var(--color-neon-blue-soft)]`}
          >
            <ResetIcon />
          </button>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-[12px]">
        <span className={`${labelClass} w-40 shrink-0`}>Матмодель</span>
        <Dropdown<DistortionModel>
          value={distortion}
          options={DISTORTION_OPTIONS}
          onChange={setDistortion}
        />
      </div>

      <Slider
        label="Центральный меридиан"
        value={lambda0}
        {...NUMERIC_PARAM_RANGES.lambda0}
        onChange={(value) => setParam('lambda0', value)}
        format={(value) => `${value}°`}
      />
      <Slider
        label="Широта начала отсчёта"
        value={phiOrigin}
        {...PHI_ORIGIN_RANGES[family]}
        onChange={(value) => setParam('phiOrigin', value)}
        format={(value) => `${value}°`}
        title={
          family === 'azimuthal'
            ? 'Широта точки касания: полюса допустимы (±90°).'
            : 'Цилиндрическая: стандартная параллель ±φ (знак не важен). Коническая: знаковый конус (отрицательное значение — южный; при |φ| < 10° — цилиндрический предел). Для цилиндра и конуса |φ| ограничивается 85°.'
        }
      />
      <Slider
        label="Погружение фигуры"
        value={scaleFactor}
        {...NUMERIC_PARAM_RANGES.scaleFactor}
        onChange={(value) => setParam('scaleFactor', value)}
        format={(value) => value.toFixed(2)}
        title={
          family === 'cylindrical'
            ? 'Погружение вспомогательной фигуры: меняет радиус цилиндра (s < 1 — секущий, s > 1 — отрывается). Влияет только на 3D-сцену, не на математику 2D-карты.'
            : family === 'conic'
              ? 'Погружение вспомогательной фигуры: сдвигает конус вдоль оси (s < 1 — входит в сферу, s > 1 — отрывается). Влияет только на 3D-сцену, не на математику 2D-карты.'
              : 'Погружение вспомогательной фигуры: сдвигает плоскость по нормали (s < 1 — рассекает сферу, s > 1 — отрывается). Влияет только на 3D-сцену, не на математику 2D-карты.'
        }
      />

      {catalogOpen && (
        <EpsgCatalog onClose={closeCatalog} applyPreset={applyPreset} />
      )}
    </div>
  );
}
