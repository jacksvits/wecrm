import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';

type OneCDocumentOrder = {
  id: string;
  number: string;
  date: string;
  posted: boolean;
  counterparty?: string;
  amount?: number;
  comment?: string;
};

const thStyle: React.CSSProperties = { textAlign: 'left', fontSize: 12, color: 'var(--text-muted)', fontWeight: 600, padding: '10px 12px', borderBottom: '1px solid var(--border-color)', whiteSpace: 'nowrap' };
const tdStyle: React.CSSProperties = { padding: '10px 12px', borderBottom: '1px solid var(--border-color)', fontSize: 13, verticalAlign: 'top' };
const inputStyle: React.CSSProperties = { padding: '8px 10px', borderRadius: 10, border: '1px solid var(--border-color)', fontSize: 13, background: 'var(--bg-card)', color: 'var(--text-primary)' };
const buttonStyle: React.CSSProperties = { padding: '8px 14px', borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: 13, cursor: 'pointer', whiteSpace: 'nowrap' };

function formatDate(value: string) {
  if (!value) return '—';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatAmount(value?: number) {
  if (value === undefined || value === null || !Number.isFinite(value)) return '—';
  return value.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₽';
}

/** Раздел «Документы»: первый этап — read-only список заказов клиента из 1С */
export default function Documents() {
  const [orders, setOrders] = useState<OneCDocumentOrder[]>([]);
  const [days, setDays] = useState(90);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [meta, setMeta] = useState<{ days: number; limit: number; search: string } | null>(null);

  const load = async (nextDays = days, nextSearch = appliedSearch) => {
    setBusy(true);
    setError('');
    try {
      const data = await api.onecPlugin.orders({ days: nextDays, search: nextSearch, limit: 500 });
      setOrders(data.orders || []);
      setMeta({ days: data.days ?? nextDays, limit: data.limit ?? 500, search: data.search ?? nextSearch });
    } catch (e: any) {
      setError(e.message || 'Не удалось загрузить заказы из 1С');
      setOrders([]);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => { load(90, ''); }, []);

  const visibleOrders = useMemo(() => orders, [orders]);

  return (
    <div style={{ padding: '20px 24px', maxWidth: 1400, margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 18 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Документы</h2>
          <div style={{ marginTop: 4, fontSize: 13, color: 'var(--text-muted)' }}>
            Заказы клиента из 1С · только просмотр
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} style={inputStyle} title="Период загрузки заказов">
            <option value={7}>7 дней</option>
            <option value={30}>30 дней</option>
            <option value={90}>90 дней</option>
            <option value={180}>180 дней</option>
            <option value={365}>365 дней</option>
          </select>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { setAppliedSearch(search.trim()); load(days, search.trim()); } }}
            placeholder="Поиск по номеру или контрагенту..."
            style={{ ...inputStyle, width: 280, maxWidth: '60vw' }}
          />
          <button onClick={() => { setAppliedSearch(search.trim()); load(days, search.trim()); }} disabled={busy} style={buttonStyle}>
            {busy ? 'Загрузка…' : 'Найти'}
          </button>
          <button onClick={() => load()} disabled={busy} style={buttonStyle}>Обновить</button>
        </div>
      </div>

      {error && (
        <div style={{ padding: '12px 14px', borderRadius: 12, fontSize: 13, background: 'rgba(239,68,68,0.12)', color: '#991b1b', border: '1px solid rgba(239,68,68,0.3)', marginBottom: 14 }}>
          {error}
        </div>
      )}

      <div style={{ border: '1px solid var(--border-color)', borderRadius: 16, overflow: 'hidden', background: 'var(--bg-card)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 14px', borderBottom: '1px solid var(--border-color)', background: 'var(--surface, #f9fafb)' }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>Заказы 1С</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {busy ? 'Загружаем…' : `Показано: ${visibleOrders.length}`}
            {meta ? ` · период: ${meta.days} дн. · лимит: ${meta.limit}` : ''}
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 860 }}>
            <thead>
              <tr>
                <th style={thStyle}>Номер</th>
                <th style={thStyle}>Дата</th>
                <th style={thStyle}>Контрагент</th>
                <th style={thStyle}>Сумма</th>
                <th style={thStyle}>Статус</th>
                <th style={thStyle}>Комментарий</th>
              </tr>
            </thead>
            <tbody>
              {!busy && visibleOrders.length === 0 && !error && (
                <tr>
                  <td colSpan={6} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-muted)', padding: '28px 12px' }}>
                    Заказы за выбранный период не найдены
                  </td>
                </tr>
              )}
              {visibleOrders.map((order) => (
                <tr key={order.id || order.number} style={{ background: 'transparent' }}>
                  <td style={{ ...tdStyle, fontWeight: 600, whiteSpace: 'nowrap' }}>{order.number || '—'}</td>
                  <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{formatDate(order.date)}</td>
                  <td style={tdStyle}>{order.counterparty || '—'}</td>
                  <td style={{ ...tdStyle, textAlign: 'right', whiteSpace: 'nowrap' }}>{formatAmount(order.amount)}</td>
                  <td style={tdStyle}>
                    <span style={{
                      display: 'inline-block', padding: '3px 8px', borderRadius: 999, fontSize: 12, fontWeight: 600,
                      background: order.posted ? '#dcfce7' : '#fef3c7',
                      color: order.posted ? '#16a34a' : '#b45309',
                    }}>
                      {order.posted ? 'Проведён' : 'Не проведён'}
                    </span>
                  </td>
                  <td style={{ ...tdStyle, color: 'var(--text-muted)', maxWidth: 360 }}>{order.comment || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
