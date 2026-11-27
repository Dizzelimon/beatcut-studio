import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}
interface State {
  failed: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('UI error:', error, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="h-full flex items-center justify-center bg-bg">
        <div className="max-w-md rounded-xl2 bg-panel p-8 text-center shadow-clip">
          <div className="text-xl font-semibold mb-2">Упс, что-то пошло не так</div>
          <p className="text-mute mb-6">
            Ничего страшного: твои файлы на месте. Перезапусти окно — и продолжим. Если ты не сохранял проект,
            последние изменения могут пропасть.
          </p>
          <button
            type="button"
            className="rounded-lg bg-accent px-5 py-2.5 font-medium text-white hover:opacity-90"
            onClick={() => window.location.reload()}
          >
            Перезапустить окно
          </button>
        </div>
      </div>
    );
  }
}
