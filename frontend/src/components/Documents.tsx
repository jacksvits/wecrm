import { Fragment, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';

type OneCOrderPaymentStatus = {
  status: 'paid' | 'partial' | 'unpaid' | 'unknown';
  paidAmount: number;
  debt?: number;
};

type OneCDocumentOrder = {
  id: string;
  number: string;
  date: string;
  posted: boolean;
  counterparty?: string;
  amount?: number;
  comment?: string;
  paymentStatus?: OneCOrderPaymentStatus;
};

type OneCLinkedDocument = {
  id: string;
  kind: string;
  title: string;
  number: string;
  date: string;
  amount?: number;
  posted?: boolean;
};

type OneCOrderDetails = {
  order: OneCDocumentOrder;
  linkedDocuments: OneCLinkedDocument[];
  payments: OneCLinkedDocument[];
  paymentStatus: OneCOrderPaymentStatus;
};

type OrderGroup = {
  key: string;
  label: string;
  orders: OneCDocumentOrder[];
  total: number;
};

const thStyle: React.CSSProperties = { textAlign: 'left', fontSize: 12, color: 'var(--text-muted)', fontWeight: 600, padding: '8px 10px', borderBottom: '1px solid var(--border-color)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
const tdStyle: React.CSSProperties = { padding: '8px 10px', borderBottom: '1px solid var(--border-color)', fontSize: 13, verticalAlign: 'middle', overflow: 'hidden', textOverflow: 'ellipsis' };
const inputStyle: React.CSSProperties = { padding: '8px 10px', borderRadius: 10, border: '1px solid var(--border-color)', fontSize: 13, background: 'var(--bg-card)', color: 'var(--text-primary)' };
const buttonStyle: React.CSSProperties = { padding: '8px 14px', borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: 13, cursor: 'pointer', whiteSpace: 'nowrap' };
const compactBadge: React.CSSProperties = { display: 'inline-block', padding: '2px 7px', borderRadius: 999, fontSize: 11, lineHeight: '16px', whiteSpace: 'nowrap', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' };
const detailCardStyle: React.CSSProperties = { border: '1px solid var(--border-color)', borderRadius: 12, padding: 10, background: 'var(--bg-card)', minWidth: 0, overflow: 'hidden' };
const docTextEllipsis: React.CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

const responsiveCss = `
.documents-responsive .documents-table-wrap { overflow-x: auto; }
.documents-responsive .documents-detail-grid { min-width: 0; }
.documents-responsive .documents-doc-row { min-width: 520px; }
.documents-responsive .documents-group-row td { background: var(--text-primary); color: var(--bg-card); }
.documents-responsive .documents-group-row:hover td { background: var(--text-muted); color: var(--bg-card); }
@media (max-width: 768px) {
  .documents-page { padding: 14px 12px !important; }
  .documents-toolbar { align-items: stretch !important; }
  .documents-controls { width: 100%; display: grid !important; grid-template-columns: 1fr; gap: 8px; }
  .documents-controls input,
  .documents-controls select,
  .documents-controls button { width: 100% !important; max-width: none !important; }
  .documents-table-wrap { overflow-x: visible !important; }
  .documents-orders-table { min-width: 0 !important; table-layout: auto !important; display: block; }
  .documents-orders-table colgroup,
  .documents-orders-table thead { display: none; }
  .documents-orders-table tbody { display: block; }
  .documents-orders-table tr { display: block; border-bottom: 1px solid var(--border-color); padding: 10px 2px; }
  .documents-orders-table td { display: block; border-bottom: 0; padding: 3px 0; overflow: visible; text-overflow: clip; white-space: normal; }
  .documents-orders-table td:first-child { padding-top: 0; }
  .documents-orders-table td:nth-child(2)::before { content: 'Дата: '; color: var(--text-muted); font-size: 12px; }
  .documents-orders-table td:nth-child(3)::before { content: 'Контрагент: '; color: var(--text-muted); font-size: 12px; }
  .documents-orders-table td:nth-child(4) { text-align: left !important; }
  .documents-orders-table td:nth-child(4)::before { content: 'Сумма: '; color: var(--text-muted); font-size: 12px; }
  .documents-orders-table td:nth-child(5)::before { content: 'Статус: '; display: block; color: var(--text-muted); font-size: 12px; margin-bottom: 4px; }
  .documents-orders-table td:nth-child(6)::before { content: 'Комментарий: '; color: var(--text-muted); font-size: 12px; }
  .documents-orders-table td[colspan='6'] { background: rgba(0,0,0,0.02); padding: 12px 0 !important; }
  .documents-orders-table tr.documents-group-row { padding: 0 !important; background: transparent; }
  .documents-orders-table tr.documents-group-row td { padding: 8px 10px !important; }
  .documents-detail-grid { grid-template-columns: 1fr !important; }
  .documents-doc-row { min-width: 0 !important; grid-template-columns: 1fr 1fr !important; gap: 6px 10px; }
  .documents-doc-row > div:first-child { grid-column: 1 / -1; }
  .documents-doc-row > div:nth-child(4) { text-align: left !important; }
}
`;

function formatDate(value: string) {
  if (!value) return '—';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatDateShort(value: string) {
  if (!value) return '—';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatAmount(value?: number) {
  if (value === undefined || value === null || !Number.isFinite(value)) return '—';
  return value.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₽';
}

function formatMonthLabel(dateIso: string) {
  const d = new Date(dateIso || Date.now());
  const label = d.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function paymentMeta(status?: OneCOrderPaymentStatus) {
  if (!status) return { label: 'Оплата: —', color: '#6b7280', bg: '#f3f4f6' };
  if (status.status === 'paid') return { label: 'Оплачен', color: '#16a34a', bg: '#dcfce7' };
  if (status.status === 'partial') return { label: 'Частично оплачен', color: '#b45309', bg: '#fef3c7' };
  if (status.status === 'unpaid') return { label: 'Не оплачен', color: '#b91c1c', bg: '#fee2e2' };
  return { label: 'Оплата не определена', color: '#6b7280', bg: '#f3f4f6' };
}

function paymentSummaryText(status: OneCOrderPaymentStatus) {
  if (status.status === 'unknown') return `Оплачено: ${formatAmount(status.paidAmount)}`;
  const debt = status.debt ?? 0;
  return `Оплачено: ${formatAmount(status.paidAmount)} · Остаток: ${formatAmount(debt)}`;
}

function buildOrderGroups(orders: OneCDocumentOrder[], grouping: 'default' | 'month' | 'counterparty'): OrderGroup[] {
  if (grouping === 'default') {
    return [{ key: 'default', label: 'Все заказы', orders: [...orders].sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime()), total: orders.reduce((sum, order) => sum + (Number(order.amount) || 0), 0) }];
  }
  const groups = new Map<string, OrderGroup>();
  for (const order of orders) {
    const key = grouping === 'month'
      ? (order.date ? order.date.slice(0, 7) : 'unknown')
      : (order.counterparty || 'Без контрагента');
    const label = grouping === 'month'
      ? (order.date ? formatMonthLabel(order.date) : 'Без даты')
      : key;
    const current = groups.get(key) || { key, label, orders: [], total: 0 };
    current.orders.push(order);
    current.total += Number(order.amount) || 0;
    groups.set(key, current);
  }

  return [...groups.values()]
    .map((group) => ({
      ...group,
      orders: [...group.orders].sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime()),
    }))
    .sort((a, b) => grouping === 'month'
      ? b.key.localeCompare(a.key)
      : a.label.localeCompare(b.label, 'ru'));
}

function LinkedDocRow({ doc }: { doc: OneCLinkedDocument }) {
  return (
    <div className="documents-doc-row" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.25fr) 105px 92px 105px 92px', gap: 8, padding: '7px 0', borderBottom: '1px solid var(--border-color)', fontSize: 12.5, alignItems: 'center', minWidth: 520 }}>
      <div style={{ ...docTextEllipsis, fontWeight: 600 }} title={doc.title}>{doc.title}</div>
      <div style={{ ...docTextEllipsis, fontWeight: 600 }} title={doc.number}>{doc.number || '—'}</div>
      <div style={docTextEllipsis}>{formatDateShort(doc.date)}</div>
      <div style={{ ...docTextEllipsis, textAlign: 'right' }} title={formatAmount(doc.amount)}>{formatAmount(doc.amount)}</div>
      <div>
        <span style={{ ...compactBadge, fontWeight: 600, background: doc.posted ? '#dcfce7' : '#fef3c7', color: doc.posted ? '#16a34a' : '#b45309' }}>
          {doc.posted ? 'Проведён' : 'Не проведён'}
        </span>
      </div>
    </div>
  );
}

/** Раздел «Документы»: заказы клиента из 1С, раскрытие связанных документов и оплаты */
export default function Documents() {
  const [orders, setOrders] = useState<OneCDocumentOrder[]>([]);
  const PAGE_SIZE = 50;
  const [grouping, setGrouping] = useState<'default' | 'month' | 'counterparty'>('default');
  // Вкладки страницы: документы 1C и витрина CRM (заказы/резервы с документами)
  const [docTab, setDocTab] = useState<'onec' | 'vitrina'>('onec');
  const [pageOffset, setPageOffset] = useState(0);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [meta, setMeta] = useState<{ limit: number; search: string; total?: number; offset?: number } | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detailsById, setDetailsById] = useState<Record<string, OneCOrderDetails>>({});
  const [detailsBusyId, setDetailsBusyId] = useState<string | null>(null);
  const [detailsErrorById, setDetailsErrorById] = useState<Record<string, string>>({});

  const load = async (nextSearch = appliedSearch, nextOffset = pageOffset, mode = grouping) => {
    setBusy(true);
    setError('');
    try {
      const params = mode === 'default'
        ? { search: nextSearch, limit: PAGE_SIZE, offset: nextOffset, includeDetails: true }
        : { days: 0, search: nextSearch, limit: 500 };
      const data = await api.onecPlugin.orders(params);
      const loadedOrders = data.orders || [];
      setOrders(loadedOrders);
      setPageOffset(nextOffset);
      setMeta({ limit: data.limit ?? (mode === 'default' ? PAGE_SIZE : 500), search: data.search ?? nextSearch, total: data.total ?? loadedOrders.length, offset: data.offset ?? nextOffset });
      if (data.detailsById) {
        setDetailsById((prev) => ({ ...prev, ...data.detailsById }));
        setOrders(loadedOrders.map((order: OneCDocumentOrder) => {
          const details = data.detailsById?.[order.id];
          return details ? { ...order, paymentStatus: details.paymentStatus || order.paymentStatus } : order;
        }));
      }
    } catch (e: any) {
      setError(e.message || 'Не удалось загрузить заказы из 1С');
      setOrders([]);
    } finally {
      setBusy(false);
    }
  };

  const changeGrouping = (value: 'default' | 'month' | 'counterparty') => {
    setGrouping(value);
    setPageOffset(0);
    setExpandedId(null);
    load(appliedSearch, 0, value);
  };

  useEffect(() => { load('', 0, 'default'); }, []);

  const groupedOrders = useMemo(() => buildOrderGroups(orders, grouping), [orders, grouping]);

  const loadDetails = async (order: OneCDocumentOrder) => {
    if (detailsById[order.id]) return;
    setDetailsBusyId(order.id);
    setDetailsErrorById((prev) => ({ ...prev, [order.id]: '' }));
    try {
      const details = await api.onecPlugin.orderDetails(order.id);
      setDetailsById((prev) => ({ ...prev, [order.id]: details }));
      setOrders((prev) => prev.map((item) => item.id === order.id ? { ...item, paymentStatus: details.paymentStatus || item.paymentStatus } : item));
    } catch (e: any) {
      setDetailsErrorById((prev) => ({ ...prev, [order.id]: e.message || 'Не удалось загрузить документы заказа' }));
    } finally {
      setDetailsBusyId(null);
    }
  };

  const toggleOrder = (order: OneCDocumentOrder) => {
    if (expandedId === order.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(order.id);
    loadDetails(order);
  };

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="documents-page documents-responsive" style={{ padding: '20px 24px', maxWidth: 1400, margin: '0 auto' }}>
      <style>{responsiveCss}</style>

      {docTab === 'onec' && (<>
      <div className="documents-toolbar" style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 18 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Документы</h2>
          <div style={{ marginTop: 4, fontSize: 13, color: 'var(--text-muted)' }}>
            Заказы клиента из 1С · только просмотр
          </div>
        </div>
        <div style={{ display: 'flex', gap: 4, marginBottom: 16, borderBottom: '1px solid var(--border-color)' }}>
          {([['onec', '1C'], ['vitrina', 'Витрина']] as const).map(([k, label]) => (
            <button key={k} onClick={() => setDocTab(k)} style={{
              padding: '8px 18px', fontSize: 14, fontWeight: docTab === k ? 600 : 500,
              color: docTab === k ? 'var(--text-primary)' : 'var(--text-muted)',
              background: 'none', border: 'none', cursor: 'pointer',
              borderBottom: docTab === k ? '2px solid var(--accent-color)' : '2px solid transparent',
            }}>{label}</button>
          ))}
        </div>
        <div className="documents-controls" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <select value={grouping} onChange={(e) => changeGrouping(e.target.value as 'default' | 'month' | 'counterparty')} style={inputStyle} title="Группировка документов">
            <option value="default">По умолчанию</option>
            <option value="month">По месяцам</option>
            <option value="counterparty">По контрагентам</option>
          </select>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { setAppliedSearch(search.trim()); load(search.trim(), 0, grouping); } }}
            placeholder="Поиск по номеру или контрагенту..."
            style={{ ...inputStyle, width: 280, maxWidth: '60vw' }}
          />
          <button onClick={() => { setAppliedSearch(search.trim()); load(search.trim(), 0, grouping); }} disabled={busy} style={buttonStyle}>
            {busy ? 'Загрузка…' : 'Найти'}
          </button>
          <button onClick={() => load(appliedSearch, pageOffset, grouping)} disabled={busy} style={buttonStyle}>Обновить</button>
          {grouping === 'default' && (
            <>
              <button onClick={() => load(appliedSearch, Math.max(0, pageOffset - PAGE_SIZE), grouping)} disabled={busy || pageOffset === 0} style={buttonStyle}>Назад</button>
              <button onClick={() => load(appliedSearch, pageOffset + PAGE_SIZE, grouping)} disabled={busy || (meta?.total !== undefined && pageOffset + orders.length >= meta.total)} style={buttonStyle}>Вперёд</button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div style={{ padding: '12px 14px', borderRadius: 12, fontSize: 13, background: 'rgba(239,68,68,0.12)', color: '#991b1b', border: '1px solid rgba(239,68,68,0.3)', marginBottom: 14 }}>
          {error}
        </div>
      )}

      <div style={{ border: '1px solid var(--border-color)', borderRadius: 16, overflow: 'hidden', background: 'var(--bg-card)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 14px', borderBottom: '1px solid var(--border-color)', background: 'rgba(127,127,127,0.10)' }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>Заказы 1С</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {busy
              ? 'Загружаем…'
              : grouping === 'default'
                ? `Страница ${Math.floor((meta?.offset ?? pageOffset) / PAGE_SIZE) + 1} · показано ${orders.length} из ${meta?.total ?? orders.length}`
                : `Показано: ${orders.length} · лимит: ${meta?.limit ?? 500}`}
          </div>
        </div>

        <div className="documents-table-wrap" style={{ overflowX: 'auto' }}>
          <table className="documents-orders-table" style={{ width: '100%', borderCollapse: 'collapse', minWidth: 980, tableLayout: 'fixed' }}>
            <colgroup>
              <col style={{ width: 118 }} />
              <col style={{ width: 150 }} />
              <col />
              <col style={{ width: 105 }} />
              <col style={{ width: 190 }} />
              <col />
            </colgroup>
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
              {!busy && orders.length === 0 && !error && (
                <tr>
                  <td colSpan={6} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-muted)', padding: '28px 12px' }}>
                    Заказы не найдены
                  </td>
                </tr>
              )}
              {groupedOrders.map((group) => {
                const isGroupCollapsed = grouping === 'default' ? false : (collapsedGroups[group.key] ?? true);
                return (
                <Fragment key={group.key}>
                  {grouping !== 'default' && (
                  <tr className="documents-group-row" onClick={() => toggleGroup(group.key)} style={{ cursor: 'pointer' }}>
                    <td colSpan={6} style={{ padding: '8px 10px', borderBottom: '1px solid var(--border-color)', background: 'var(--text-primary)', color: 'var(--bg-card)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, fontWeight: 700, fontSize: 13, color: 'var(--bg-card)' }}>
                          <span style={{ color: 'var(--bg-card)', fontSize: 12 }}>{isGroupCollapsed ? '▸' : '▾'}</span>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{group.label}</span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--bg-card)', opacity: 0.82 }}>{group.orders.length} · {formatAmount(group.total)}</div>
                      </div>
                    </td>
                  </tr>
                  )}
                  {!isGroupCollapsed && group.orders.map((order) => {
                    const pay = paymentMeta(order.paymentStatus);
                    const details = detailsById[order.id];
                    const detailsBusy = detailsBusyId === order.id;
                    const detailsError = detailsErrorById[order.id];
                    return (
                      <Fragment key={order.id || order.number}>
                        <tr onClick={() => toggleOrder(order)} style={{ cursor: 'pointer' }}>
                          <td style={{ ...tdStyle, fontWeight: 600, whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                              <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>{expandedId === order.id ? '▾' : '▸'}</span>
                              <span>{order.number || '—'}</span>

                            </div>
                          </td>
                          <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{formatDate(order.date)}</td>
                          <td style={{ ...tdStyle, ...docTextEllipsis }} title={order.counterparty || ''}>{order.counterparty || '—'}</td>
                          <td style={{ ...tdStyle, textAlign: 'right', whiteSpace: 'nowrap' }}>{formatAmount(order.amount)}</td>
                          <td style={{ ...tdStyle, minWidth: 0 }}>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
                              <span style={{ ...compactBadge, fontWeight: 600, background: order.posted ? '#dcfce7' : '#fef3c7', color: order.posted ? '#16a34a' : '#b45309' }}>
                                {order.posted ? 'Проведён' : 'Не проведён'}
                              </span>
                              {order.paymentStatus && (
                                <span style={{ ...compactBadge, fontWeight: 600, background: pay.bg, color: pay.color }} title={pay.label}>
                                  {pay.label}
                                </span>
                              )}
                            </div>
                          </td>
                          <td style={{ ...tdStyle, color: 'var(--text-muted)' }} title={order.comment || ''}>{order.comment || '—'}</td>
                        </tr>
                        {expandedId === order.id && (
                          <tr>
                            <td colSpan={6} style={{ ...tdStyle, background: 'rgba(127,127,127,0.08)', padding: '12px 14px 14px' }}>
                              {detailsBusy && <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Загружаем связанные документы и оплату…</div>}
                              {detailsError && <div style={{ fontSize: 13, color: '#b91c1c', marginBottom: 10 }}>{detailsError}</div>}
                              {details && !detailsBusy && (
                                <div className="documents-detail-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 10, alignItems: 'start' }}>
                                  <div style={detailCardStyle}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', marginBottom: 6 }}>
                                      <div style={{ fontWeight: 700, fontSize: 13 }}>Связанные документы</div>
                                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{details.linkedDocuments.length}</div>
                                    </div>
                                    {details.linkedDocuments.length === 0 && <div style={{ fontSize: 12.5, color: 'var(--text-muted)', padding: '8px 0' }}>Связанные документы не найдены</div>}
                                    <div style={{ overflowX: 'auto' }}>{details.linkedDocuments.map((doc) => <LinkedDocRow key={`${doc.kind}-${doc.id}`} doc={doc} />)}</div>
                                  </div>

                                  <div style={detailCardStyle}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', marginBottom: 6 }}>
                                      <div style={{ fontWeight: 700, fontSize: 13 }}>Оплата</div>
                                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{details.payments.length}</div>
                                    </div>
                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 6, flexWrap: 'wrap', minWidth: 0 }}>
                                      <span style={{ ...compactBadge, fontWeight: 700, background: paymentMeta(details.paymentStatus).bg, color: paymentMeta(details.paymentStatus).color }}>
                                        {paymentMeta(details.paymentStatus).label}
                                      </span>
                                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{paymentSummaryText(details.paymentStatus)}</span>
                                    </div>
                                    {details.payments.length === 0 && <div style={{ fontSize: 12.5, color: 'var(--text-muted)', padding: '8px 0' }}>Платежи по заказу не найдены</div>}
                                    <div style={{ overflowX: 'auto' }}>{details.payments.map((doc) => <LinkedDocRow key={`${doc.kind}-${doc.id}`} doc={doc} />)}</div>
                                  </div>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      </>)}
      {docTab === 'vitrina' && <VitrinaTab />}
    </div>
  );
}


// Вкладка «Витрина»: заказы и резервы CRM с формированием документов (накладная/счёт/АВР/УПД/ПКО).
function VitrinaTab() {
  const [sales, setSales] = useState<any[]>([]);
  const [reservations, setReservations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const [s, r] = await Promise.all([api.sales.list(), api.reservations.list()]);
        setSales(Array.isArray(s) ? s : s?.items || []);
        setReservations(Array.isArray(r) ? r : r?.items || []);
      } catch (e: any) {
        setErr(e.message || 'Ошибка загрузки');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const sum = (items: any[]) => (items || []).reduce((a: number, it: any) => a + Number(it.sum ?? ((Number(it.qty) * Number(it.price)) || 0)), 0);
  const btn: any = { padding: '4px 8px', fontSize: 12, borderRadius: 6, border: '1px solid var(--border-color)', background: 'transparent', color: 'var(--text-primary)', cursor: 'pointer' };
  const th: any = { padding: '8px 10px', textAlign: 'left', fontSize: 12, color: 'var(--text-muted)', borderBottom: '1px solid var(--border-color)' };
  const td: any = { padding: '8px 10px', fontSize: 13, borderBottom: '1px solid var(--border-color)' };
  const fmtDate = (d: string) => (d ? new Date(d).toLocaleDateString('ru-RU') : '—');

  if (loading) return <div style={{ padding: 30, color: 'var(--text-muted)' }}>Загрузка...</div>;
  if (err) return <div style={{ padding: 30, color: '#c0392b' }}>{err}</div>;

  return (
    <div>
      <h2 style={{ fontSize: 16, margin: '0 0 12px' }}>Заказы</h2>
      {sales.length === 0 ? (
        <div style={{ padding: '20px 0', color: 'var(--text-muted)' }}>Нет заказов</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 28 }}>
          <thead><tr>
            <th style={th}>№</th><th style={th}>Дата</th><th style={th}>Контрагент</th><th style={th}>Сумма</th><th style={th}>Документы</th>
          </tr></thead>
          <tbody>
            {sales.map((s: any) => (
              <tr key={s.id}>
                <td style={td}>#{s.number}</td>
                <td style={td}>{fmtDate(s.createdAt)}</td>
                <td style={td}>{s.contact?.name || s.contactName || '—'}</td>
                <td style={td}>{sum(s.items).toFixed(2)} ₽</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>
                  <button style={btn} onClick={() => api.sales.downloadPdf(s.id, Number(s.number))}>Накладная</button>{' '}
                  <button style={btn} onClick={() => api.sales.aktPdf(s.id, String(s.number))}>АВР</button>{' '}
                  <button style={btn} onClick={() => api.sales.updPdf(s.id, String(s.number))}>УПД</button>{' '}
                  <button style={btn} onClick={() => api.sales.pkoPdf(s.id, String(s.number))}>ПКО</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}

      <h2 style={{ fontSize: 16, margin: '0 0 12px' }}>Резервы</h2>
      {reservations.length === 0 ? (
        <div style={{ padding: '20px 0', color: 'var(--text-muted)' }}>Нет резервов</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>
            <th style={th}>№</th><th style={th}>Дата</th><th style={th}>Контрагент</th><th style={th}>Сумма</th><th style={th}>Документы</th>
          </tr></thead>
          <tbody>
            {reservations.map((r: any) => (
              <tr key={r.id}>
                <td style={td}>#{r.number}</td>
                <td style={td}>{fmtDate(r.createdAt)}</td>
                <td style={td}>{r.contact?.name || r.contactName || '—'}</td>
                <td style={td}>{sum(r.items).toFixed(2)} ₽</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>
                  <button style={btn} onClick={() => api.reservations.downloadPdf(r.id, Number(r.number))}>Счёт</button>{' '}
                  <button style={btn} onClick={() => api.reservations.aktPdf(r.id, String(r.number))}>АВР</button>{' '}
                  <button style={btn} onClick={() => api.reservations.updPdf(r.id, String(r.number))}>УПД</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </div>
  );
}

