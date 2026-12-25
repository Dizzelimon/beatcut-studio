import { create } from 'zustand';
import type { GenreId, MoodId } from '@audio/autocomposer/types';
import type { InstrumentNote, InstrumentSequence } from '@shared/types/instrument';
import type { BeatPattern } from '@shared/types/project';
export type ComposerRequest =
  | { kind: 'regular' | 'example' }
  | { kind: 'beat'; pattern: BeatPattern; starter?: { genre: GenreId; moods: MoodId[]; bpm: number } }
  | {
      kind: 'melody';
      sequence: InstrumentSequence;
      extend: boolean;
      accept: (notes: InstrumentNote[], bars: number) => void;
    };
export const useComposer = create<{ request: ComposerRequest | null }>(() => ({ request: null }));
export function openComposer(request: ComposerRequest = { kind: 'regular' }) {
  useComposer.setState({ request });
}
export function closeComposer() {
  useComposer.setState({ request: null });
}
