import { Download } from 'lucide-react';
import { useUIStore } from '@store/useUIStore';

interface Props {
  label: string;
  onSave: (format: 'wav' | 'mp3') => void;
}

export function AudioSaveButtons({ label, onSave }: Props) {
  const exporting = useUIStore((state) => state.exporting);
  return (
    <details className="relative shrink-0">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs font-semibold hover:bg-panel2">
        <Download size={13} />
        {label}
      </summary>
      <div className="absolute bottom-full right-0 z-40 mb-1 flex gap-1 rounded-lg border border-line bg-panel2 p-1 shadow-clip">
        {(['wav', 'mp3'] as const).map((format) => (
          <button
            type="button"
            key={format}
            disabled={exporting}
            className="rounded-md px-2 py-1 text-xs font-semibold hover:bg-line disabled:opacity-50"
            onClick={(event) => {
              const details = event.currentTarget.closest('details');
              if (details) details.open = false;
              onSave(format);
            }}
          >
            {format.toUpperCase()}
          </button>
        ))}
      </div>
    </details>
  );
}
