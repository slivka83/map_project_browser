import { useState } from 'react';
import { useAppStore, type DistortionModel } from '../store/useAppStore';
import { useProjectionParams } from '../store/selectors';
import EpsgCatalog from './EpsgCatalog';
import Dropdown from './Dropdown';
import { FamilyIcon, EpsgIcon, ResetIcon } from './ui/icons';
import { labelClass, activeTab, inactiveTab, iconBtn } from './ui/styles';
import { FAMILY_OPTIONS, DISTORTION_OPTIONS } from './ui/labels';

const familyButton =
  'relative flex h-9 w-[54px] items-center justify-center transition';

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format = (v: number) => String(v),
  title,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  format?: (value: number) => string;
  title?: string;
}) {
  return (
    <div className="flex items-center gap-[12px]">
      <span title={title} className={`${labelClass} w-40 shrink-0`}>
        {label}
      </span>
      <div className="flex flex-1 items-center gap-[4px]">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-label={label}
          onChange={(event) => onChange(Number(event.target.value))}
          className="h-1 flex-1 accent-neon-blue"
        />
        <span className="w-10 shrink-0 text-right text-[12px] text-neon-blue">
          {format(value)}
        </span>
      </div>
    </div>
  );
}

function DistortionSelect({
  value,
  onChange,
}: {
  value: DistortionModel;
  onChange: (value: DistortionModel) => void;
}) {
  return (
    <Dropdown<DistortionModel>
      value={value}
      options={DISTORTION_OPTIONS}
      onChange={onChange}
    />
  );
}

export default function ControlPanel() {
  const [catalogOpen, setCatalogOpen] = useState(false);
  const { family, distortion, lambda0, phiOrigin, scaleFactor } =
    useProjectionParams();
  const setParam = useAppStore((s) => s.setParam);
  const setDistortion = useAppStore((s) => s.setDistortion);
  const setFamily = useAppStore((s) => s.setFamily);
  const resetParams = useAppStore((s) => s.resetParams);
  const applyPreset = useAppStore((s) => s.applyPreset);

  return (
    <div className="flex flex-col gap-3.5 px-3 py-3">
      <div className="flex items-center gap-1">
        <div className="flex overflow-hidden rounded-md border border-neon-blue/50 bg-panel-bg drop-shadow-[0_0_3px_var(--color-neon-blue-soft)]">
          {FAMILY_OPTIONS.map((option, index) => (
            <button
              key={option.value}
              type="button"
              title={option.label}
              aria-label={option.label}
              aria-pressed={family === option.value}
              onClick={() => setFamily(option.value)}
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
        <DistortionSelect value={distortion} onChange={setDistortion} />
      </div>

      <Slider
        label="Центральный меридиан"
        value={lambda0}
        min={-180}
        max={180}
        step={1}
        onChange={(value) => setParam('lambda0', value)}
        format={(value) => `${value}°`}
      />
      <Slider
        label="Широта начала отсчёта"
        value={phiOrigin}
        min={-90}
        max={90}
        step={1}
        onChange={(value) => setParam('phiOrigin', value)}
        format={(value) => `${value}°`}
        title="Цилиндрическая: стандартная параллель ±φ (знак не важен). Коническая: знаковый конус (отрицательное значение — южный; при |φ| < 10° — цилиндрический предел). Азимутальная: широта точки касания."
      />
      <Slider
        label="Масштаб фигуры"
        value={scaleFactor}
        min={0.9}
        max={1.1}
        step={0.01}
        onChange={(value) => setParam('scaleFactor', value)}
        format={(value) => value.toFixed(2)}
        title="Погружение вспомогательной фигуры. Влияет только на 3D-сцену, не на математику 2D-карты."
      />

      {catalogOpen && (
        <EpsgCatalog
          onClose={() => setCatalogOpen(false)}
          applyPreset={applyPreset}
        />
      )}
    </div>
  );
}
