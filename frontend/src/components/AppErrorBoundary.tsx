import React from 'react';

type Props = { children: React.ReactNode };
type State = { hasError: boolean; message: string };

export function reportClientError(message: string, stack?: string, extra?: string) {
  try {
    const payload = JSON.stringify({
      message: String(message || 'Unknown error').slice(0, 500),
      stack: String(stack || '').slice(0, 3000),
      extra: String(extra || '').slice(0, 2000),
      url: window.location.href,
      userAgent: navigator.userAgent,
    });
    if (navigator.sendBeacon) {
      const sent = navigator.sendBeacon('/api/client-error', new Blob([payload], { type: 'application/json' }));
      if (sent) return;
    }
    fetch('/api/client-error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  } catch { /* ignore */ }
}

export class AppErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(err: any) {
    return { hasError: true, message: String(err?.message || err) };
  }

  componentDidCatch(err: any, info: any) {
    console.error('[AppErrorBoundary]', err, info);
    reportClientError(err?.message || String(err), err?.stack, info?.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 24, margin: 16, borderRadius: 14, background: 'var(--bg-card, #fff)', color: 'var(--text-primary, #1a1a1a)', border: '1px solid var(--border-color, #e5e7eb)', boxShadow: 'var(--shadow, 0 4px 20px rgba(0,0,0,0.08))' }}>
          <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>Не удалось открыть раздел</div>
          <div style={{ fontSize: 14, color: 'var(--text-secondary, #555)', marginBottom: 12 }}>
            Произошла ошибка интерфейса. Текст ошибки уже отправлен разработчикам.
          </div>
          <div style={{ fontSize: 12, fontFamily: 'monospace', wordBreak: 'break-word', background: 'var(--bg-hover, #f3f4f6)', padding: 10, borderRadius: 8, marginBottom: 16 }}>
            {this.state.message}
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              onClick={() => this.setState({ hasError: false, message: '' })}
              style={{ padding: '10px 16px', borderRadius: 10, border: '1px solid var(--border-color, #ccc)', background: 'transparent', color: 'inherit', cursor: 'pointer' }}
            >
              Попробовать снова
            </button>
            <button
              onClick={() => window.location.reload()}
              style={{ padding: '10px 16px', borderRadius: 10, border: 'none', background: '#00b300', color: '#fff', fontWeight: 600, cursor: 'pointer' }}
            >
              Обновить страницу
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
