import type { CSSProperties } from 'react';
import { cx } from '../utils';

interface RangeSliderProps {
  value: number;
  max: number;
  min?: number;
  step?: number;
  onChange: (value: number) => void;
  label: string;
  valueText?: string;
  className?: string;
  disabled?: boolean;
}

export function RangeSlider({
  value,
  max,
  min = 0,
  step = 1,
  onChange,
  label,
  valueText,
  className,
  disabled = false
}: RangeSliderProps) {
  const safeMax = Math.max(max, min + 1);
  const clamped = Math.max(min, Math.min(safeMax, Number.isFinite(value) ? value : min));
  const percent = ((clamped - min) / (safeMax - min)) * 100;
  return (
    <input
      type="range"
      className={cx('range', className)}
      min={min}
      max={safeMax}
      step={step}
      value={clamped}
      onChange={(event) => onChange(Number(event.target.value))}
      aria-label={label}
      aria-valuetext={valueText}
      disabled={disabled}
      style={{ '--fill': `${percent}%` } as CSSProperties}
      draggable={false}
    />
  );
}
