import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

// The browser's top layer avoids clipping by scrolled toolbars and floating docks.
export function Popup({
  title,
  trigger,
  children,
  className = '',
  end = false,
}: {
  title: string;
  trigger: ReactNode;
  children: ReactNode;
  className?: string;
  end?: boolean;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const pressedOpen = useRef(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const el = panel.current!;
    el.popover = 'auto';
    const sync = () => setOpen(el.matches(':popover-open'));
    el.addEventListener('toggle', sync);
    return () => el.removeEventListener('toggle', sync);
  }, []);
  return (
    <>
      <button
        type="button"
        className={'bc-popup-button ' + className}
        aria-label={title}
        title={title}
        aria-controls={id}
        aria-expanded={open}
        onPointerDown={() => {
          pressedOpen.current = open;
        }}
        onClick={(event) => {
          const menu = panel.current!;
          if ((event.detail && pressedOpen.current) || menu.matches(':popover-open')) {
            menu.hidePopover();
            return;
          }
          const r = event.currentTarget.getBoundingClientRect();
          menu.showPopover();
          const x = end ? r.right - menu.offsetWidth : r.left;
          menu.style.left = Math.max(6, Math.min(x, innerWidth - menu.offsetWidth - 6)) + 'px';
          const y = r.bottom + 6 + menu.offsetHeight <= innerHeight ? r.bottom + 6 : r.top - menu.offsetHeight - 6;
          menu.style.top = Math.max(6, y) + 'px';
          if (!event.detail) menu.querySelector<HTMLElement>('button:enabled,input,select')?.focus();
        }}
      >
        {trigger}
      </button>
      <div
        ref={panel}
        id={id}
        className="bc-popup"
        aria-label={title}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('button:not([data-keep-open])')) panel.current?.hidePopover();
        }}
        onBlur={(e) => {
          if (
            e.relatedTarget &&
            !e.currentTarget.contains(e.relatedTarget) &&
            e.relatedTarget !== e.currentTarget.previousElementSibling
          )
            panel.current?.hidePopover();
        }}
      >
        {children}
      </div>
    </>
  );
}
