import { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { useUIStore, type Toast } from '@store/useUIStore';

function ToastItem({ toast }: { toast: Toast }) {
  const dismiss = useUIStore((s) => s.dismissToast);

  useEffect(() => {
    const ms = toast.kind === 'error' ? 7000 : 3800;
    const t = setTimeout(() => dismiss(toast.id), ms);
    return () => clearTimeout(t);
  }, [toast.id, toast.kind, dismiss]);

  const palette =
    toast.kind === 'error'
      ? { bar: 'bg-red-500', icon: <AlertTriangle size={18} className="text-red-400" /> }
      : toast.kind === 'success'
        ? { bar: 'bg-track-jam', icon: <CheckCircle2 size={18} className="text-track-jam" /> }
        : { bar: 'bg-track-melody', icon: <Info size={18} className="text-track-melody" /> };

  return (
    <div
      role={toast.kind === 'error' ? 'alert' : 'status'}
      className="bc-toast pointer-events-auto flex w-[360px] items-start gap-3 overflow-hidden rounded-xl2 bg-panel2 py-3 pl-0 pr-3 shadow-clip"
    >
      <div className={`self-stretch w-1 ${palette.bar}`} />
      <div className="mt-0.5">{palette.icon}</div>
      <div className="flex-1 text-sm leading-snug">{toast.message}</div>
      <button
        type="button"
        title="Закрыть"
        aria-label="Закрыть"
        className="rounded p-1 text-mute hover:bg-line hover:text-ink"
        onClick={() => dismiss(toast.id)}
      >
        <X size={14} />
      </button>
    </div>
  );
}

export function Toasts() {
  const toasts = useUIStore((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex flex-col gap-2">
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} />
      ))}
    </div>
  );
}
