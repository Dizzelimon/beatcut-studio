import type { ButtonHTMLAttributes, ReactNode } from 'react';

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title'> {
  tip: string;
  active?: boolean;
  children: ReactNode;
}

export function IconButton({ tip, active = false, className = '', children, ...rest }: Props) {
  return (
    <button
      type="button"
      title={tip}
      aria-label={tip}
      className={[
        'inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 h-9 text-sm font-medium transition-colors',
        'disabled:opacity-40 disabled:cursor-not-allowed',
        active ? 'bg-accent text-white' : 'bg-panel2 text-ink hover:bg-line',
        className,
      ].join(' ')}
      {...rest}
    >
      {children}
    </button>
  );
}
