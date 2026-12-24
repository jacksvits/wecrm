import { Fragment, useEffect, useState } from 'react';
import { api } from '../api/client';

const STATUS_LABELS: Record<string, string> = {
  pending: 'Ожидает оплаты',
  processing: 'В обработке',
  'on-hold': 'На удержании',
  completed: 'Выполнен',
  cancelled: 'Отменён',
  refunded: 'Возврат',
  failed: 'Ошибка оплаты',
  'checkout-draft': 'Черновик оформления',
};

function statusBadgeStyle(status: string): React.CSSProperties {
  if (status === 'completed') return { background: '#dcfce7', color: '#16a34a' };
  if (status === 'cancelled' || status === 'failed') return { background: '#fee2e2', color: '#dc2626' };
  if (status === 'processing') return { background: '#dbeafe', color: '#2563eb' };
  return { background: '#fef3c7', color: '#b45309' };
}

const thStyle: React.CSSProperties = { textAlign: 'left', fontSize: 12, color: 'var(--text-muted)', fontWeight: 600, padding: '8px 10px', borderBottom: '1px solid var(--border-color)' };
const tdStyle: React.CSSProperties = { padding: '8px 10px', borderBottom: '1px solid var(--border-color)', fontSize: 13, verticalAlign: 'top' };
const btnStyle: React.CSSProperties = { padding: '8px 14px', borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--bg-card)', fontSize: 13, cursor: 'pointer' };

/** Вкладка «Заказы - домен»: все заказы магазина WooCommerce с сайта (живые данные API),
 * смена статуса на сайте и раскрытие покупателя/состава заказа по клику. */
export default function WordpressOrdersPanel({ domain }: { domain: string }) {
  const [orders, setOrders] = useState<any[]>([]);
  const [statuses, setStatuses] = useState<Record<string, string>>(STATUS_LABELS);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [statusBusy, setStatusBusy] = useState<number | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const perPage = 50;
  const totalPages = Math.max(1, Math.ceil(total / perPage));

  const load = async () => {
    setBusy(true); setError('');
    try {
      const r = await api.wordpress.ordersSite(statusFilter, page);
      setOrders(r.items || []);
      setTotal(r.total ?? (r.items?.length ?? 0));
      if (r.statuses) {
        const merged: Record<string, string> = { ...STATUS_LABELS };
        for (const k of Object.keys(r.statuses)) { const v: any = r.statuses[k]; merged[k] = STATUS_LABELS[k] || (typeof v === 'string' ? v : String(v?.name || k)); }
        setStatuses(merged);
      }
    } catch (e: any) {
      setError(e.data?.error || e.message || 'Не удалось загрузить заказы с сайта');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => { load(); }, [page, statusFilter]);

  const toggleRow = (id: number) => setExpanded(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const changeStatus = async (order: any, status: string) => {
    setStatusBusy(order.id); setError(''); setNotice('');
    try {
      await api.wordpress.setOrderStatus(order.id, status);
      setOrders(prev => prev.map(o => o.id === order.id ? { ...o, status } : o));
      setNotice(`Заказ #${order.number}: статус на сайте изменён на «${statuses[status] || status}»`);
    } catch (e: any) {
      setError(e.data?.error || e.message || 'Не удалось сменить статус на сайте');
    } finally {
      setStatusBusy(null);
    }
  };

  const importToDeals = async () => {
    setImportBusy(true); setError(''); setNotice('');
    try {
      const r = await api.wordpress.syncOrders();
      const s = r.stats || {};
      setNotice(`Импорт в CRM: новых ${s.imported ?? 0}, обновлено ${s.updated ?? 0}, ошибок ${s.errors ?? 0}. Сделки — в разделе «Сделки».`);
      await load();
    } catch (e: any) {
      setError(e.data?.error || e.message || 'Ошибка импорта в сделки');
    } finally {
      setImportBusy(false);
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <select value={statusFilter} onChange={e => { setStatusFilter(e.target.value); setPage(1); }} style={{ ...btnStyle, padding: '8px 10px' }}>
          <option value="">Все статусы ({total})</option>
          {Object.entries(statuses).filter(([k]) => k !== 'checkout-draft').map(([k, label]) => <option key={k} value={k}>{String(label)} ({k})</option>)}
        </select>
        <button onClick={() => load()} disabled={busy} style={{ ...btnStyle, opacity: busy ? 0.6 : 1 }}>{busy ? 'Загрузка…' : 'Обновить с сайта'}</button>
        <button onClick={importToDeals} disabled={importBusy} title="Создать сделки и контакты для новых заказов сайта" style={{ ...btnStyle, opacity: importBusy ? 0.6 : 1 }}>{importBusy ? 'Импорт…' : 'Импортировать новые в сделки'}</button>
        <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 'auto' }}>Источник: {domain} · нажмите на строку, чтобы увидеть покупателя и состав</span>
      </div>

      {error && <div style={{ marginBottom: 10, padding: '10px 12px', borderRadius: 10, background: '#fee2e2', color: '#dc2626', fontSize: 13 }}>{error}</div>}
      {notice && <div style={{ marginBottom: 10, padding: '10px 12px', borderRadius: 10, background: '#dcfce7', color: '#16a34a', fontSize: 13 }}>{notice}</div>}

      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={thStyle}>№</th>
              <th style={thStyle}>Дата</th>
              <th style={thStyle}>Покупатель</th>
              <th style={thStyle}>Сумма</th>
              <th style={thStyle}>Статус</th>
              <th style={thStyle}>В сделках CRM</th>
            </tr>
          </thead>
          <tbody>
            {orders.map(o => {
              const open = expanded.has(o.id);
              return (
                <Fragment key={o.id}>
                  <tr key={o.id} onClick={() => toggleRow(o.id)} style={{ cursor: 'pointer', background: open ? 'var(--bg-hover, rgba(0,0,0,0.03))' : undefined }}>
                    <td style={tdStyle}><span style={{ marginRight: 6, color: 'var(--text-muted)' }}>{open ? '▲' : '▼'}</span><b>#{o.number}</b></td>
                    <td style={tdStyle}>{o.dateCreated ? new Date(o.dateCreated).toLocaleString('ru-RU') : '—'}</td>
                    <td style={tdStyle}>{o.customer?.name || '—'}<div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{o.customer?.phone || ''}</div></td>
                    <td style={tdStyle}>{Number(o.total || 0).toLocaleString('ru-RU')} {o.currency}</td>
                    <td style={tdStyle} onClick={e => e.stopPropagation()}>
                      <select
                        value={o.status}
                        disabled={statusBusy === o.id}
                        onChange={e => changeStatus(o, e.target.value)}
                        style={{ ...btnStyle, padding: '4px 10px', border: 'none', borderRadius: 8, fontWeight: 600, fontSize: 12, ...statusBadgeStyle(o.status), opacity: statusBusy === o.id ? 0.5 : 1 }}
                      >
                        {!Object.prototype.hasOwnProperty.call(statuses, o.status) && <option value={o.status}>{o.status}</option>}
                        {Object.entries(statuses).filter(([k]) => k !== 'checkout-draft').map(([k, label]) => <option key={k} value={k}>{String(label)}</option>)}
                      </select>
                    </td>
                    <td style={tdStyle}>
                      {o.dealTitle ? <span title={o.dealTitle} style={{ fontSize: 12, color: 'var(--accent, #007AFF)' }}>✓ Сделка ({o.dealStage || ''})</span> : <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>—</span>}
                    </td>
                  </tr>
                  {open && (
                    <tr key={`${o.id}-details`}>
                      <td colSpan={6} style={{ padding: 14, borderBottom: '2px solid var(--border-color)', background: 'var(--bg-hover, rgba(0,0,0,0.02))' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 1fr) 2fr', gap: 20 }}>
                          <div>
                            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8 }}>Кто заказал</div>
                            <div style={{ fontSize: 14, fontWeight: 600 }}>{o.customer?.name}</div>
                            <div style={{ fontSize: 13, marginTop: 4 }}>Email: {o.customer?.email || '—'}</div>
                            <div style={{ fontSize: 13, marginTop: 2 }}>Телефон: {o.customer?.phone || '—'}</div>
                            <div style={{ fontSize: 13, marginTop: 2 }}>Адрес: {o.customer?.address || '—'}</div>
                            {o.shippingAddress && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>Доставка: {o.shippingAddress}</div>}
                            {o.paymentMethod && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>Оплата: {o.paymentMethod}</div>}
                            {o.note && <div style={{ fontSize: 12, marginTop: 6, padding: 8, borderRadius: 8, background: '#fef3c7' }}>Комментарий: {o.note}</div>}
                            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6 }}>ID на сайте: {o.id}{o.orderKey ? ` · ${o.orderKey}` : ''}</div>
                          </div>
                          <div>
                            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8 }}>Что заказали ({o.items?.length || 0})</div>
                            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                              <thead>
                                <tr style={{ textAlign: 'left', fontSize: 11, color: 'var(--text-muted)' }}>
                                  <th style={{ padding: '4px 6px' }}>Товар</th>
                                  <th style={{ padding: '4px 6px' }}>Артикул</th>
                                  <th style={{ padding: '4px 6px' }}>Кол-во</th>
                                  <th style={{ padding: '4px 6px' }}>Сумма</th>
                                </tr>
                              </thead>
                              <tbody>
                                {(o.items || []).map((li: any, i: number) => (
                                  <tr key={i}>
                                    <td style={{ padding: '5px 6px', fontSize: 13, borderBottom: '1px solid var(--border-color)' }}>{li.name}</td>
                                    <td style={{ padding: '5px 6px', fontSize: 12, color: 'var(--text-muted)', borderBottom: '1px solid var(--border-color)' }}>{li.sku || '—'}</td>
                                    <td style={{ padding: '5px 6px', fontSize: 13, borderBottom: '1px solid var(--border-color)' }}>{li.quantity}</td>
                                    <td style={{ padding: '5px 6px', fontSize: 13, borderBottom: '1px solid var(--border-color)' }}>{Number(li.total || 0).toLocaleString('ru-RU')} ₽</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                            {Number(o.shippingTotal) > 0 && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>Доставка: {Number(o.shippingTotal).toLocaleString('ru-RU')} {o.currency}</div>}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {!orders.length && !busy && (
              <tr><td colSpan={6} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-muted)', padding: 30 }}>Заказов с сайта не найдено</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {total > perPage && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12, justifyContent: 'flex-end' }}>
          <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page <= 1} style={btnStyle}>Назад</button>
          <span style={{ fontSize: 13 }}>Стр. {page} из {totalPages}</span>
          <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page >= totalPages} style={btnStyle}>Вперёд</button>
        </div>
      )}
    </div>
  );
}
