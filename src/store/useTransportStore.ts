import { create } from 'zustand';
import type { LoopRegion, TransportStatus } from '@shared/types/audio';

interface TransportState {
  status: TransportStatus;
  positionBeat: number;
  loop: LoopRegion;
  metronomeEnabled: boolean;

  setStatus: (status: TransportStatus) => void;
  setPosition: (beat: number) => void;
  setLoop: (loop: LoopRegion) => void;
  toggleLoop: () => void;
  toggleMetronome: () => void;
}

export const useTransportStore = create<TransportState>((set) => ({
  status: 'stopped',
  positionBeat: 0,
  loop: { enabled: false, startBeat: 0, endBeat: 8 },
  metronomeEnabled: false,

  setStatus: (status) => set({ status }),
  setPosition: (positionBeat) => set({ positionBeat }),
  setLoop: (loop) => set({ loop }),
  toggleLoop: () => set((s) => ({ loop: { ...s.loop, enabled: !s.loop.enabled } })),
  toggleMetronome: () => set((s) => ({ metronomeEnabled: !s.metronomeEnabled })),
}));
