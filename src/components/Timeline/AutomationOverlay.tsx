import {controlValue,curveValue} from '@shared/mixer';
import type { MouseEvent } from 'react';
import type { AutomationParam, AutomationPoint, Track } from '@shared/types/project';
import { clamp } from '@shared/defaults';
import { useProjectStore } from '@store/useProjectStore';

export const AUTOMATION_META: Record<AutomationParam, { label: string; color: string; min: number; max: number; def: number }> = {
  volume: { label: 'Громкость', color: '#3DDC97', min: 0, max: 1.5, def: 1 },
  pan: { label: 'Панорама', color: '#38BDF8', min: -1, max: 1, def: 0 },
  filterCutoff: { label: 'Фильтр (LPF)', color: '#F59E0B', min: 0, max: 1, def: 1 },
  delaySend:{label:'Delay Send',color:'#FBBF24',min:0,max:1,def:0},
  parallelMix:{label:'FX A / B',color:'#FF738D',min:0,max:1,def:0},
  reverbSend: { label: 'Реверб (Send)', color: '#A855F7', min: 0, max: 1, def: 0 },
};

interface Props {
  track: Track;
  param: AutomationParam;
  zoom: number;
  totalWidth: number;
  height: number;
}

export function AutomationOverlay({ track, param, zoom, totalWidth, height }: Props) {
  const setTrackAutomation = useProjectStore((s) => s.setTrackAutomation);
  const meta = AUTOMATION_META[param];
  const lane = track.automation?.find((l) => l.param === param);
  const points: AutomationPoint[] = lane?.points ?? [];

  const valToY = (v: number): number => {
    const norm = clamp((v - meta.min) / (meta.max - meta.min), 0, 1);
    return Math.round((1 - norm) * (height - 12) + 6);
  };

  const yToVal = (y: number): number => {
    const norm = clamp(1 - (y - 6) / Math.max(10, height - 12), 0, 1);
    return meta.min + norm * (meta.max - meta.min);
  };

  const handleCanvasClick = (e: MouseEvent<SVGSVGElement>): void => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const beat = Math.max(0, Math.round(((e.clientX - rect.left) / zoom) * 4) / 4);
    const val = yToVal(e.clientY - rect.top);
    const filtered = points.filter((p) => Math.abs(p.beat - beat) > 0.12);
    setTrackAutomation(track.id, param, [...filtered, { ...points.find(p=>Math.abs(p.beat-beat)<=.12),beat, value: val }], true);
  };

  const handleRemovePoint = (e: MouseEvent, idx: number): void => {
    e.preventDefault();
    e.stopPropagation();
    const next = points.filter((_, i) => i !== idx);
    setTrackAutomation(track.id, param, next, next.length > 0);
  };

  const y=(p:AutomationPoint)=>valToY(controlValue(param,p.value));
  const polyPoints = points.length
    ? [`0,${y(points[0])}`,...points.flatMap((p,i)=>{
        const q=points[i+1],n=q&&p.curve&&p.curve!=='linear'?24:1;
        const a=controlValue(param,p.value),b=q?controlValue(param,q.value):a;
        return Array.from({length:n},(_,k)=>{
          const beat=p.beat+((q?.beat??p.beat)-p.beat)*k/n;
          return `${(beat*zoom).toFixed(1)},${valToY(a+(b-a)*curveValue(p,k/n))}`;
        });
      }),`${totalWidth},${y(points.at(-1)!)}`].join(' ')
    : `0,${valToY(meta.def)} ${totalWidth},${valToY(meta.def)}`;

  return (
    <svg
      className="absolute inset-0 z-30 h-full w-full cursor-crosshair"
      width={totalWidth}
      height={height}
      onClick={handleCanvasClick}
    >
      <rect x={0} y={0} width={totalWidth} height={height} fill="rgba(10,12,20,0.32)" />
      <polyline
        points={polyPoints}
        fill="none"
        stroke={meta.color}
        strokeWidth={2.2}
        strokeLinejoin="round"
      />
      {points.map((p, idx) => (
        <circle
          key={`${p.beat}-${idx}`}
          cx={p.beat * zoom}
          cy={y(p)}
          r={5}
          fill="#0F111A"
          stroke={meta.color}
          strokeWidth={2.2}
          className="cursor-pointer"
          onContextMenu={(e) => handleRemovePoint(e, idx)}
          onClick={(e) => e.stopPropagation()}
        >
          <title>{`${meta.label}: ${p.value.toFixed(2)} (ПКМ — удалить точку)`}</title>
        </circle>
      ))}
    </svg>
  );
}
