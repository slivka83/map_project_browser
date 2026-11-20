import { labelClass } from './styles';

export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  format?: (value: number) => string;
  title?: string;
}

export default function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format = (v: number) => String(v),
  title,
}: SliderProps) {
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
          aria-valuetext={format(value)}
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
