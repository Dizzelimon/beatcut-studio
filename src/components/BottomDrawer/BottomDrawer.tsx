import { Popup } from '../common/Popup';
import { t, useLanguage } from '../../i18n';
import type { ReactNode } from 'react';
import {
  Ellipsis,
  ChevronDown,
  ChevronUp,
  Drum,
  Grid3x3,
  Mic,
  Piano,
  Sliders,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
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

const TABS: Array<{ id: DrawerTab; label: string; icon: ReactNode }> = [
  { id: 'clip', label: 'Свойства клипа', icon: <Sliders size={14} /> },
  { id: 'mixer', label: 'Микшер и EQ', icon: <SlidersHorizontal size={14} /> },
  { id: 'reference', label: 'Reference Studio', icon: <Sliders size={14} /> },
  { id: 'game', label: 'Game Audio Studio', icon: <Grid3x3 size={14} /> },
  { id: 'instrument', label: 'Синтезатор', icon: <Piano size={14} /> },
  { id: 'forge', label: 'Генератор звуков', icon: <Sparkles size={14} /> },
  { id: 'beat', label: 'Бит-машина', icon: <Drum size={14} /> },
  { id: 'pads', label: 'Jam Pads (Incredibox)', icon: <Grid3x3 size={14} /> },
  { id: 'enjoykin', label: 'Вокал Студия', icon: <Mic size={14} /> },
];

export function ToolTabs() {
  useLanguage();
  const open = useUIStore((s) => s.drawerOpen);
  const current = useUIStore((s) => s.drawerTab);
  const primary = ['clip', 'mixer', 'instrument', 'beat'];
  if (!primary.includes(current)) primary[3] = current;
  function tabButton(tab: (typeof TABS)[number]) {
    return (
      <button
        key={tab.id}
        type="button"
        title={t(tab.label)}
        aria-pressed={open && current === tab.id}
        aria-label={t(tab.label)}
        className="bc-tool-tab"
        onClick={() => {
          const ui = useUIStore.getState();
          ui.setDrawerTab(tab.id);
          ui.setDrawerOpen(true);
        }}
      >
        {tab.icon}
        <span>{t(tab.label)}</span>
      </button>
    );
  }
  return (
    <div className="bc-tab-strip">
      {primary.map((id) => tabButton(TABS.find((item) => item.id === id)!))}
      <Popup title={t('Другие инструменты')} trigger={<Ellipsis size={17} />}>
        {TABS.filter((tab) => !primary.includes(tab.id)).map(tabButton)}
      </Popup>
      <button
        type="button"
        className="workspace-close"
        onClick={() => useUIStore.getState().setDrawerOpen(!open)}
        title={t(open ? 'Свернуть панель' : 'Развернуть панель')}
      >
        {open ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
      </button>
    </div>
  );
}

export function BottomDrawer({ visible }: { visible: boolean }) {
  const drawerOpen = useUIStore((s) => s.drawerOpen);
  const drawerTab = useUIStore((s) => s.drawerTab);
  return (
    <section hidden={!visible} className="h-full min-h-0 bg-panel">
      <div hidden={!drawerOpen || drawerTab !== 'instrument'} className="h-full min-h-0 p-3">
        <InstrumentPanel active={visible && drawerOpen && drawerTab === 'instrument'} />
      </div>
      {visible && drawerOpen && drawerTab !== 'instrument' && (
        <div className="h-full min-h-0 p-3">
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
