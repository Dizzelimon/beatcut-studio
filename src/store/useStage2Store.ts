import { create } from 'zustand';
import type { PadRuntimeState } from '@audio/JamPadsEngine';

interface Stage2State {
  beatMakerLive: boolean;
  activeBeatStep: number;
  padStates: Record<string, PadRuntimeState>;
  soloPadId: string | null;
  jamRecording: boolean;
  jamOnly: boolean;
  jamRecordedCount: number;
  jamClipIds: string[];
  enjoykinBusy: boolean;

  setBeatMakerLive: (v: boolean) => void;
  setActiveBeatStep: (step: number) => void;
  setPadSnapshot: (states: Record<string, PadRuntimeState>, recordedCount: number) => void;
  setSoloPadId: (id: string | null) => void;
  setJamClipIds: (ids: string[]) => void;
  setJamOnly: (v: boolean) => void;
  setJamRecording: (v: boolean) => void;
  setEnjoykinBusy: (enjoykinBusy: boolean) => void;
}

export const useStage2Store = create<Stage2State>((set) => ({
  beatMakerLive: false,
  activeBeatStep: -1,
  padStates: {},
  soloPadId: null,
  jamRecording: false,
  jamOnly: false,
  jamRecordedCount: 0,
  jamClipIds: [],
  enjoykinBusy: false,

  setBeatMakerLive: (beatMakerLive) => set({ beatMakerLive }),
  setActiveBeatStep: (activeBeatStep) => set({ activeBeatStep }),
  setPadSnapshot: (padStates, jamRecordedCount) => set({ padStates, jamRecordedCount }),
  setSoloPadId: (soloPadId) => set({ soloPadId }),
  setJamClipIds: (jamClipIds) => set({ jamClipIds }),
  setJamOnly: (jamOnly) => set({ jamOnly }),
  setJamRecording: (jamRecording) => set({ jamRecording }),
  setEnjoykinBusy: (enjoykinBusy) => set({ enjoykinBusy }),
}));
