import { useEffect, useState } from 'react';
import { api } from '../api/client';

// Статусы отправлений OZON → русские подписи
// v4 API возвращает «awaiting_deliver» (старый код awaiting_delivering оставлен для совместимости)
const STATUS_LABELS: Record<string, string> = {
  awaiting_registration: 'Ожидает регистрации',
  awaiting_confirm: 'Ожидает подтверждения',
  assembling: 'В сборке',
  awaiting_packaging: 'Собирается',
  awaiting_deliver: 'Ожидает отгрузки',
  awaiting_delivering: 'Ожидает отгрузки',
  delivering: 'Доставляется',
  delivered: 'Доставлен',
  cancelled: 'Отменён',
  not_accepted: 'Не принят',
  delayed: 'Задерживается',
  shipped: 'Отгружен',
  pending: 'В обработке',
};

// Действия, доступные из каждого статуса — полная обработка заказа без Seller-кабинета
type OzonAction = 'confirm' | 'assemble' | 'ship' | 'label' | 'cancel';
const STATUS_ACTIONS: Record<string, OzonAction[]> = {
  awaiting_registration: ['confirm', 'cancel'],
  awaiting_confirm: ['assemble', 'cancel'],
  assembling: ['assemble', 'cancel'],
  awaiting_packaging: ['ship', 'label', 'cancel'],
  awaiting_deliver: ['label'],
  awaiting_delivering: ['label'],
  pending: ['cancel'],
  delivering: [],
  delivered: [],
  cancelled: [],
  not_accepted: [],
  delayed: [],
  shipped: [],
};
const ACTION_META: Record<OzonAction, { label: string; title: string; danger?: boolean }> = {
  confirm: { label: 'Подтвердить', title: 'Подтвердить заказ в OZON' },
  assemble: { label: 'Собрать', title: 'Перевести отправление в «Собирается»' },
  ship: { label: 'К отгрузке', title: 'Передать к отгрузке — после этого доступна печать наклейки' },
  label: { label: 'Наклейка', title: 'Распечатать наклейку OZON (PDF)' },
  cancel: { label: 'Отменить', title: 'Отменить отправление в OZON', danger: true },
};
const ACTION_CONFIRM: Partial<Record<OzonAction, (pn: string) => string>> = {
  ship: pn => `Перевести отправление ${pn} к отгрузке? После этого можно распечатать наклейку.`,
  cancel: pn => `Отменить отправление ${pn} в OZON?`,
};

function statusStyle(status: string): React.CSSProperties {
  if (status === 'delivered') return { background: '#dcfce7', color: '#16a34a' };
  if (status === 'cancelled') return { background: '#fee2e2', color: '#dc2626' };
  if (status === 'delivering' || status === 'shipped') return { background: '#dbeafe', color: '#2563eb' };
  return { background: '#fef3c7', color: '#b45309' }; // новые/в работе
}

const thStyle: React.CSSProperties = { textAlign: 'left', fontSize: 12, color: 'var(--text-muted)', fontWeight: 600, padding: '8px 10px', borderBottom: '1px solid var(--border-color)' };
const tdStyle: React.CSSProperties = { padding: '8px 10px', borderBottom: '1px solid var(--border-color)', fontSize: 13, verticalAlign: 'top' };

/** Вкладка «OZON Заказы»: заказы из кабинета + резервы по новым заказам (только просмотр) */
export default function OzonOrdersPanel() {
  const [days, setDays] = useState(1);
  const [data, setData] = useState<{ postings: any[]; reserves: any[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [actionBusy, setActionBusy] = useState('');

  // Действие со статусом отправления: печать наклейки или переход статуса через OZON API
  const runAction = async (postingNumber: string, action: OzonAction) => {
    setActionBusy(postingNumber + ':' + action);
    setError('');
    try {
      if (action === 'label') {
        const blob = await api.ozonPlugin.label(postingNumber);
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank');
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else {
        await api.ozonPlugin.action(postingNumber, action);
        load();
      }
    } catch (e: any) {
      setError(e.message || 'Действие не выполнено');
    } finally {
      setActionBusy('');
    }
  };

  const load = async (d = days) => {
    setBusy(true);
    setError('');
    try {
      setData(await api.ozonPlugin.postings(d));
    } catch (e: any) {
      setError(e.message || 'Ошибка загрузки заказов');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => { load(); }, []);

  const postings = data?.postings || [];

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Заказы OZON</h3>
        <select value={days} onChange={e => setDays(Number(e.target.value))} style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border-color)', fontSize: 13 }}>
          <option value={1}>1 день</option>
          <option value={3}>3 дня</option>
          <option value={7}>7 дней</option>
          <option value={14}>14 дней</option>
          <option value={30}>30 дней</option>
          <option value={60}>60 дней</option>
          <option value={90}>90 дней</option>
        </select>
        <button onClick={() => load()} disabled={busy} style={{ padding: '6px 14px', borderRadius: 8, border: '1px solid var(--border-color)', background: '#fff', fontSize: 13, cursor: 'pointer' }}>
          {busy ? 'Загрузка…' : 'Обновить'}
        </button>
        {postings.length > 0 && <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>заказов: {postings.length}</span>}
      </div>
      {error && <div style={{ padding: '10px 14px', borderRadius: 10, fontSize: 13, background: 'rgba(239,68,68,0.12)', color: '#991b1b', border: '1px solid rgba(239,68,68,0.3)' }}>{error}</div>}

      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        {/* Блок 1: заказы */}
        <div style={{ flex: '1 1 50%', minWidth: 0, border: '1px solid var(--border-color)', borderRadius: 12, overflow: 'hidden' }}>
          <div style={{ padding: '10px 12px', fontWeight: 700, fontSize: 14, borderBottom: '1px solid var(--border-color)', background: 'var(--surface, #f9fafb)' }}>
            Заказы ({postings.length})
          </div>
          <div style={{ overflowX: 'auto', maxHeight: 640, overflowY: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={thStyle}>Отправление</th>
                  <th style={thStyle}>Дата</th>
                  <th style={thStyle}>Статус</th>
                  <th style={thStyle}>Позиции</th>
                  <th style={thStyle}>Сумма</th>
                  <th style={thStyle}></th>
                </tr>
              </thead>
              <tbody>
                {postings.map((p: any) => {
                  const sum = (p.products || []).reduce((s: number, it: any) => s + (it.price || 0) * (it.quantity || 0), 0);
                  return (
                    <tr key={p.posting_number}>
                      <td style={tdStyle}>
                        <div style={{ fontWeight: 600 }}>{p.posting_number}</div>
                        {p.order_number && <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>заказ {p.order_number}</div>}
                      </td>
                      <td style={tdStyle}>{p.created_at ? new Date(p.created_at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                      <td style={tdStyle}>
                        <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 8, fontSize: 12, fontWeight: 600, ...statusStyle(p.status) }}>
                          {STATUS_LABELS[p.status] || p.status}
                        </span>
                      </td>
                      <td style={tdStyle}>
                        {(p.products || []).map((it: any, i: number) => (
                          <div key={i} style={{ marginBottom: 2 }}>
                            <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{it.offer_id}</span>
                            <span style={{ color: 'var(--text-muted)' }}> × {it.quantity}</span>
                          </div>
                        ))}
                      </td>
                      <td style={tdStyle}>{sum ? sum.toLocaleString('ru-RU') + ' ₽' : '—'}</td>
                      <td style={tdStyle}>
                        {(() => {
                          const actions = STATUS_ACTIONS[p.status] || [];
                          if (!actions.length) return null;
                          return (
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              {actions.map(a => {
                                const meta = ACTION_META[a];
                                const confirmText = ACTION_CONFIRM[a]?.(p.posting_number);
                                const busyKey = p.posting_number + ':' + a;
                                return (
                                  <button
                                    key={a}
                                    onClick={() => { if (!confirmText || confirm(confirmText)) runAction(p.posting_number, a); }}
                                    disabled={!!actionBusy}
                                    title={meta.title}
                                    style={{
                                      padding: '6px 12px', borderRadius: 8, border: '1px solid var(--border-color)',
                                      background: meta.danger ? '#fee2e2' : a === 'ship' ? '#eef4ff' : 'var(--bg-card)',
                                      color: meta.danger ? '#dc2626' : a === 'ship' ? '#007AFF' : undefined,
                                      fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap',
                                    }}>
                                    {actionBusy === busyKey ? '…' : meta.label}
                                  </button>
                                );
                              })}
                            </div>
                          );
                        })()}
                      </td>
                    </tr>
                  );
                })}
                {!postings.length && !busy && (
                  <tr><td colSpan={6} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-muted)' }}>Заказов за выбранный период нет</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

      </div>
    </div>
  );
}
