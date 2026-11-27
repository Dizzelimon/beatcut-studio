import { useProjectStore } from '@store/useProjectStore';

interface Props {
  label: string;
  tip: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}

export function LabeledSlider({ label, tip, value, min, max, step, format, onChange }: Props) {
  return (
    <label className="flex flex-col gap-1.5" title={tip}>
      <span className="flex items-center justify-between text-xs text-mute">
        <span>{label}</span>
        <span className="font-mono text-ink">{format ? format(value) : value}</span>
      </span>
      <input
        type="range"
        onPointerDown={(e) => useProjectStore.getState().beginEditGesture(e.pointerId)}
        className="bc-range w-full"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}
