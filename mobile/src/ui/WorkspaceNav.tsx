import { useEffect, useRef, useState } from 'react';
import { Drum, Ellipsis, FolderOpen, Grid3X3, HelpCircle, Library, Piano, SlidersHorizontal, Sparkles, Wand2, AudioLines } from 'lucide-react';
import type { WorkspaceTool } from '../core/editorPreferences';
import { t } from './language';

type Page = WorkspaceTool | 'project';

export const PAGES = [
  { id: 'composer', label: 'AI Трек', icon: Wand2 },
  { id: 'beat', label: 'Биты', icon: Drum },
  { id: 'instrument', label: 'Синт', icon: Piano },
  { id: 'forge', label: 'Звуки+', icon: Sparkles },
  { id: 'pads', label: 'Пэды', icon: Grid3X3 },
  { id: 'project', label: 'Проект', icon: FolderOpen },
  { id: 'sounds', label: 'Звуки', icon: Library },
  { id: 'visualizer', label: 'Визуализация', icon: AudioLines },
] as const;

const groups = {
  tools: ['beat', 'instrument', 'pads'],
  more: ['forge', 'visualizer'],
};

export function WorkspaceNav({ page, navigate, help }: {
  page: Page; navigate: (next: Page) => void; help: () => void;
}) {
  const [menu, setMenu] = useState<keyof typeof groups | null>(null);
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!menu) return;
    const dismiss = (event: Event) => {
      if (!nav.current?.contains(event.target as Node)) setMenu(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      nav.current?.querySelector<HTMLButtonElement>('[aria-expanded=true]')?.focus();
      setMenu(null);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [menu]);

  const link = (id: Page, title?: string) => {
    const { icon: Icon, label } = PAGES.find(item => item.id === id)!;
    return <button key={id} type="button" aria-current={page === id ? 'page' : undefined}
      onClick={() => { setMenu(null); navigate(id); }}>
      <Icon aria-hidden size={20} />{t(title ?? label)}
    </button>;
  };
  return <nav className="bottom-nav" aria-label={t('Разделы')} ref={nav}>
    {link('project')}
    {link('sounds')}
    <button type="button" aria-expanded={menu === 'tools'} aria-current={groups.tools.includes(page) || undefined}
      onClick={() => setMenu(menu === 'tools' ? null : 'tools')}>
      <SlidersHorizontal aria-hidden size={20} />{t('Инструменты')}
    </button>
    {link('composer', 'Продюсер')}
    <button type="button" aria-expanded={menu === 'more'} aria-current={groups.more.includes(page) || undefined}
      onClick={() => setMenu(menu === 'more' ? null : 'more')}>
      <Ellipsis aria-hidden size={20} />{t('Ещё')}
    </button>
    {menu && <div className="nav-options">
      {PAGES.filter(item => groups[menu].includes(item.id)).map(item => link(item.id))}
      {menu === 'more' && <button type="button" onClick={() => { setMenu(null); help(); }}>
        <HelpCircle aria-hidden size={20} />{t('Как пользоваться')}
      </button>}
    </div>}
  </nav>;
}
