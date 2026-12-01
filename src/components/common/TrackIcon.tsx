import { Drum, Film, Grid3x3, Laugh, Mic, Piano } from 'lucide-react';
import { TRACK_TYPE_META } from '@shared/defaults';
import type { TrackType } from '@shared/types/project';

interface Props {
  type: TrackType;
  size?: number;
  color?: string;
}

export function TrackIcon({ type, size = 16, color }: Props) {
  const meta = TRACK_TYPE_META[type] ?? TRACK_TYPE_META.meme_sfx;
  const props = { size, color: color ?? meta.color, strokeWidth: 2.2 };
  switch (meta.icon) {
    case 'Film':
      return <Film {...props} />;
    case 'Drum':
      return <Drum {...props} />;
    case 'Piano':
      return <Piano {...props} />;
    case 'Mic':
      return <Mic {...props} />;
    case 'Laugh':
      return <Laugh {...props} />;
    default:
      return <Grid3x3 {...props} />;
  }
}
