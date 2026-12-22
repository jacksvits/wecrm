// Публичная страница статуса заявки по номеру: /status/:ticketNumber
// Без авторизации — для клиентов. Минимум данных (бэкенд отдаёт только безопасные поля).
import { useEffect, useState } from 'react';

const STATUS_LABELS: Record<string, string> = {
  open: 'Принята в работу',
  'in-progress': 'Выполняется',
  'on-hold': 'Приостановлена',
  waiting: 'Ожидает',
  done: 'Выполнена',
  completed: 'Выполнена',
  canceled: 'Отменена',
  cancelled: 'Отменена',
};

const PRIORITY_LABELS: Record<string, string> = {
  low: 'Низкий', medium: 'Средний', high: 'Высокий', urgent: 'Срочный',
};

export function PublicTaskStatus({ ticketNumber }: { ticketNumber: string }) {
  const [state, setState] = useState<'loading' | 'error' | 'ok'>('loading');
  const [error, setError] = useState('');
  const [task, setTask] = useState<any>(null);

  useEffect(() => {
    fetch(`/api/public/task-status/${ticketNumber}`)
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || 'Ошибка загрузки');
        setTask(data);
        setState('ok');
      })
      .catch((e) => { setError(e.message || 'Ошибка загрузки'); setState('error'); });
  }, [ticketNumber]);

  const fmt = (d?: string) => (d ? new Date(d).toLocaleString('ru-RU') : '—');

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f5f6fa', padding: 16 }}>
      <div style={{ maxWidth: 480, width: '100%', background: '#fff', borderRadius: 12, padding: 28, boxShadow: '0 4px 24px rgba(0,0,0,.08)', fontFamily: 'system-ui, sans-serif' }}>
        <h1 style={{ margin: '0 0 4px', fontSize: 20 }}>Статус заявки №{ticketNumber}</h1>
        <div style={{ color: '#8a93a6', fontSize: 13, marginBottom: 20 }}>{window.location.hostname}</div>
        {state === 'loading' && <div style={{ color: '#555' }}>Загрузка…</div>}
        {state === 'error' && <div style={{ color: '#c0392b' }}>{error}</div>}
        {state === 'ok' && (
          <>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 16 }}>{task.title}</div>
            <Row label="Статус" value={task.statusLabel || STATUS_LABELS[task.status] || task.status} />
            <Row label="Приоритет" value={PRIORITY_LABELS[task.priority] || task.priority} />
            <Row label="Принята" value={fmt(task.createdAt)} />
            <Row label="Плановая дата" value={fmt(task.dueDate)} />
          </>
        )}
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '8px 0', borderBottom: '1px solid #eef0f4', fontSize: 14 }}>
      <span style={{ color: '#8a93a6' }}>{label}</span>
      <span style={{ fontWeight: 500, textAlign: 'right' }}>{value}</span>
    </div>
  );
}
