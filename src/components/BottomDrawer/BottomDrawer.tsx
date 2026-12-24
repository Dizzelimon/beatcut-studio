import type { ReactNode } from 'react';
import { ChevronDown, ChevronUp, Drum, Grid3x3, Mic, Piano, Sliders, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useUIStore, type DrawerTab } from '@store/useUIStore';
import { BeatMakerPanel } from './BeatMakerPanel';
import { ClipInspector } from './ClipInspector';
import { EnjoykinPanel } from './EnjoykinPanel';
import { InstrumentPanel } from './InstrumentPanel';
import { JamPadsPanel } from './JamPadsPanel';
import { GameAudioStudio } from './GameAudioStudio';
import { ReferenceStudio } from './ReferenceStudio';
import { MixerPanel } from './MixerPanel';
import { SoundForgePanel } from './SoundForgePanel';

const TABS: Array<{ id: DrawerTab; label: string; icon: ReactNode; color: string }> = [
  { id: 'clip', label: 'Свойства клипа', icon: <Sliders size={14} />, color: 'text-ink' },
  { id: 'mixer', label: 'Микшер и EQ', icon: <SlidersHorizontal size={14} />, color: 'text-accent' },
  { id: 'reference', label:'Reference Studio', icon:<Sliders size={14}/>, color:'text-track-jam' },
  { id: 'game', label:'Game Audio Studio', icon:<Grid3x3 size={14}/>, color:'text-amber-300' },
  { id: 'instrument', label: 'Синтезатор', icon: <Piano size={14} />, color: 'text-track-melody' },
  { id: 'forge', label: 'Генератор звуков', icon: <Sparkles size={14} />, color: 'text-sky-400' },
  { id: 'beat', label: 'Бит-машина', icon: <Drum size={14} />, color: 'text-track-beat' },
  { id: 'pads', label: 'Jam Pads (Incredibox)', icon: <Grid3x3 size={14} />, color: 'text-track-jam' },
  { id: 'enjoykin', label: 'Вокал Студия', icon: <Mic size={14} />, color: 'text-track-vocal' },
];

export function BottomDrawer({ visible }: { visible: boolean }) {
  const drawerOpen = useUIStore((s) => s.drawerOpen);
  const drawerTab = useUIStore((s) => s.drawerTab);
  const setDrawerOpen = useUIStore((s) => s.setDrawerOpen);
  const setDrawerTab = useUIStore((s) => s.setDrawerTab);

  return (
    <section className="flex h-full min-h-0 flex-col bg-panel">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-line/70 px-3">
        <div className="flex items-center gap-1 overflow-x-auto">
          {TABS.map((tab) => {
            const active = drawerOpen && drawerTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setDrawerTab(tab.id);
                  setDrawerOpen(true);
                }}
                className={[
                  'flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors',
                  active ? 'bg-panel2 text-ink ring-1 ring-line' : 'text-mute hover:text-ink',
                ].join(' ')}
              >
                <span className={tab.color}>{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setDrawerOpen(!drawerOpen)}
          title={drawerOpen ? 'Свернуть панель' : 'Развернуть панель'}
          className="ml-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-panel2 text-mute hover:text-ink"
        >
          {drawerOpen ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </button>
      </div>

      <div hidden={!drawerOpen || drawerTab !== 'instrument'} className="min-h-0 flex-1 p-3">
        <InstrumentPanel active={visible && drawerOpen && drawerTab === 'instrument'} />
      </div>
      {visible && drawerOpen && drawerTab !== 'instrument' && (
        <div className="min-h-0 flex-1 p-3">
          {drawerTab === 'clip' && <ClipInspector />}
          {drawerTab === 'mixer' && <MixerPanel />}
          {drawerTab === 'reference' && <ReferenceStudio />}
          {drawerTab === 'game' && <GameAudioStudio />}
          {drawerTab === 'forge' && <SoundForgePanel />}
          {drawerTab === 'beat' && <BeatMakerPanel />}
          {drawerTab === 'pads' && <JamPadsPanel />}
          {drawerTab === 'enjoykin' && <EnjoykinPanel />}
        </div>
      )}
    </section>
  );
}
