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

type DocTab = 'onec' | 'orders' | 'reserves' | 'inventory' | 'ozon';
type ListGrouping = 'default' | 'month' | 'counterparty' | 'division' | 'status';
type ListState = { loading: boolean; total: number };
type DocumentPreviewRequest = {
  title: string;
  load: () => Promise<Blob>;
  download: () => Promise<any>;
  downloadLabel?: string;
};
type CommonTabProps = {
  search: string;
  grouping: ListGrouping;
  pageOffset: number;
  pageSize: number;
  reloadKey: number;
  prefix: string;
  onState: (state: ListState) => void;
  onPreview: (request: DocumentPreviewRequest) => void;
};

type ListGroup<T> = { key: string; label: string; items: T[]; total: number };

const RESERVE_DEFAULT_PREFIX = '00We-';
const SALE_DEFAULT_PREFIX = 'WE-';
const fmtReserveNo = (prefix: string, n: number) => `${(prefix || '').trim() || RESERVE_DEFAULT_PREFIX}${String(n).padStart(6, '0')}`;
const fmtSaleNo = (prefix: string, n: number) => `${(prefix || '').trim() || SALE_DEFAULT_PREFIX}${String(n).padStart(9, '0')}`;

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
.documents-preview-backdrop { position: fixed; inset: 0; z-index: 1000; padding: 24px; background: rgba(0,0,0,0.58); display: flex; align-items: center; justify-content: center; }
.documents-preview-modal { width: min(1100px, 100%); height: min(920px, 94vh); max-height: 94vh; border-radius: 16px; background: var(--bg-card); color: var(--text-primary); box-shadow: 0 24px 70px rgba(0,0,0,0.32); display: flex; flex-direction: column; overflow: hidden; }
.documents-preview-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 16px; border-bottom: 1px solid var(--border-color); }
.documents-preview-body { flex: 1; min-height: 0; background: #525659; display: flex; align-items: center; justify-content: center; }
.documents-preview-frame { width: 100%; height: 100%; border: 0; background: #fff; }
.documents-preview-footer { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--border-color); }
@media (max-width: 768px) {
  .documents-page { padding: 14px 12px !important; }
  .documents-header, .documents-toolbar { align-items: stretch !important; }
  .documents-tabs { width: 100%; overflow-x: auto; }
  .documents-tabs button { flex: 0 0 auto; }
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
  .documents-doc-action { grid-column: 1 / -1; }
  .documents-doc-action button { width: 100%; min-height: 40px; }
  .documents-preview-backdrop { padding: 0; }
  .documents-preview-modal { width: 100%; height: 100dvh; max-height: none; border-radius: 0; }
  .documents-preview-header, .documents-preview-footer { padding: 10px 12px; }
  .documents-preview-footer button { min-height: 44px; flex: 1; }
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

function crmPaymentMeta(status?: string, paidAt?: string | null) {
  if (status === 'cancelled' || status === 'canceled') return { label: 'Отменён', color: '#6b7280', bg: '#f3f4f6' };
  if (status === 'refund') return { label: 'Возврат', color: '#1d4ed8', bg: '#dbeafe' };
  if (status === 'partial') return { label: 'Частично оплачен', color: '#b45309', bg: '#fef3c7' };
  if (status === 'paid' || status === 'issued' || status === 'completed' || paidAt) return { label: 'Оплачен', color: '#16a34a', bg: '#dcfce7' };
  if (status === 'new' || status === 'held' || status === 'unpaid') return { label: 'Не оплачен', color: '#b91c1c', bg: '#fee2e2' };
  return { label: 'Оплата не определена', color: '#6b7280', bg: '#f3f4f6' };
}

function searchList<T>(items: T[], search: string, fields: (item: T) => any[]) {
  const query = search.trim().toLocaleLowerCase('ru');
  if (!query) return items;
  return items.filter((item) => fields(item).some((value) => String(value ?? '').toLocaleLowerCase('ru').includes(query)));
}

function buildListGroups<T>(
  source: T[],
  grouping: ListGrouping,
  groupOf: (item: T) => { key: string; label: string },
  dateOf: (item: T) => string | undefined,
  amountOf: (item: T) => number,
): ListGroup<T>[] {
  const byDate = (a: T, b: T) => new Date(dateOf(b) || 0).getTime() - new Date(dateOf(a) || 0).getTime();
  if (grouping === 'default') {
    const items = [...source];
    if (items.some((item) => !!dateOf(item))) items.sort(byDate);
    return [{ key: 'default', label: 'Все документы', items, total: items.reduce((sum, item) => sum + amountOf(item), 0) }];
  }
  const groups = new Map<string, ListGroup<T>>();
  for (const item of source) {
    const descriptor = groupOf(item);
    const current = groups.get(descriptor.key) || { ...descriptor, items: [], total: 0 };
    current.items.push(item);
    current.total += amountOf(item);
    groups.set(descriptor.key, current);
  }
  return [...groups.values()].map((group) => ({ ...group, items: group.items.sort(byDate) })).sort((a, b) =>
    grouping === 'month' ? b.key.localeCompare(a.key) : a.label.localeCompare(b.label, 'ru'));
}

function clientListMeta(loading: boolean, total: number, pageOffset: number, pageSize: number) {
  if (loading) return 'Загружаем…';
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages, Math.floor(pageOffset / pageSize) + 1);
  const shown = Math.max(0, Math.min(pageSize, total - pageOffset));
  return `Страница ${page} из ${pages} · показано ${shown} из ${total}`;
}

function ListGroupRow({ label, count, total, colSpan }: { label: string; count: number; total: number; colSpan: number }) {
  return (
    <tr className="documents-group-row">
      <td colSpan={colSpan} style={{ padding: '8px 10px', borderBottom: '1px solid var(--border-color)', background: 'var(--text-primary)', color: 'var(--bg-card)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 700, fontSize: 13 }}>{label}</span>
          <span style={{ fontSize: 12, opacity: 0.82 }}>{count} · {formatAmount(total)}</span>
        </div>
      </td>
    </tr>
  );
}

function LinkedDocRow({ doc, actionLabel, onPreview }: { doc: OneCLinkedDocument; actionLabel?: string; onPreview?: () => void }) {
  return (
    <div className="documents-doc-row" style={{ display: 'grid', gridTemplateColumns: onPreview ? 'minmax(0, 1.25fr) 105px 92px 105px 92px 64px' : 'minmax(0, 1.25fr) 105px 92px 105px 92px', gap: 8, padding: '7px 0', borderBottom: '1px solid var(--border-color)', fontSize: 12.5, alignItems: 'center', minWidth: onPreview ? 590 : 520 }}>
      <div style={{ ...docTextEllipsis, fontWeight: 600 }} title={doc.title}>{doc.title}</div>
      <div style={{ ...docTextEllipsis, fontWeight: 600 }} title={doc.number}>{doc.number || '—'}</div>
      <div style={docTextEllipsis}>{formatDateShort(doc.date)}</div>
      <div style={{ ...docTextEllipsis, textAlign: 'right' }} title={formatAmount(doc.amount)}>{formatAmount(doc.amount)}</div>
      <div>
        <span style={{ ...compactBadge, fontWeight: 600, background: doc.posted ? '#dcfce7' : '#fef3c7', color: doc.posted ? '#16a34a' : '#b45309' }}>
          {doc.posted ? 'Проведён' : 'Не проведён'}
        </span>
      </div>
      {onPreview && <div className="documents-doc-action" style={{ textAlign: 'right' }}>
        <button type="button" style={docBtn} onClick={(event) => { event.stopPropagation(); onPreview(); }}>{actionLabel}</button>
      </div>}
    </div>
  );
}

/** Раздел «Документы»: заказы клиента из 1С, раскрытие связанных документов и оплаты */
export default function Documents() {
  const [orders, setOrders] = useState<OneCDocumentOrder[]>([]);
  const PAGE_SIZE = 50;
  const [grouping, setGrouping] = useState<ListGrouping>('default');
  // Вкладки страницы: документы 1C и витрина CRM (заказы/резервы с документами)
  const [docTab, setDocTab] = useState<DocTab>('onec');
  const [pageOffset, setPageOffset] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [listState, setListState] = useState<ListState>({ loading: false, total: 0 });
  const [prefixes, setPrefixes] = useState({ reservePrefix: '', salePrefix: '' });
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
  const [preview, setPreview] = useState<DocumentPreviewRequest | null>(null);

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

  const changeGrouping = (value: ListGrouping) => {
    setGrouping(value);
    setPageOffset(0);
    setExpandedId(null);
    if (docTab === 'onec') load(appliedSearch, 0, value as 'default' | 'month' | 'counterparty');
  };

  const changeTab = (value: DocTab) => {
    setDocTab(value);
    setGrouping('default');
    setPageOffset(0);
    setSearch('');
    setAppliedSearch('');
    setExpandedId(null);
    setPreview(null);
    setListState({ loading: true, total: 0 });
    setError('');
    if (value === 'onec') load('', 0, 'default');
  };

  const applySearch = () => {
    const value = search.trim();
    setAppliedSearch(value);
    setPageOffset(0);
    setExpandedId(null);
    if (docTab === 'onec') load(value, 0, grouping as 'default' | 'month' | 'counterparty');
  };

  const refresh = () => {
    setExpandedId(null);
    if (docTab === 'onec') load(appliedSearch, pageOffset, grouping as 'default' | 'month' | 'counterparty');
    else setReloadKey((value) => value + 1);
  };

  const activeBusy = docTab === 'onec' ? busy : listState.loading;
  const activeTotal = docTab === 'onec' ? (meta?.total ?? orders.length) : listState.total;
  const changePage = (nextOffset: number) => {
    setExpandedId(null);
    if (docTab === 'onec') load(appliedSearch, nextOffset, grouping as 'default' | 'month' | 'counterparty');
    else setPageOffset(nextOffset);
  };

  useEffect(() => { load('', 0, 'default'); }, []);
  useEffect(() => {
    api.numberPrefixes.get().then(setPrefixes).catch(() => setPrefixes({ reservePrefix: '', salePrefix: '' }));
  }, []);
  useEffect(() => {
    if (docTab === 'onec' || pageOffset === 0) return;
    const lastOffset = Math.max(0, (Math.max(1, Math.ceil(listState.total / PAGE_SIZE)) - 1) * PAGE_SIZE);
    if (pageOffset > lastOffset) setPageOffset(lastOffset);
  }, [docTab, listState.total, pageOffset]);

  const onecGrouping = grouping === 'month' || grouping === 'counterparty' ? grouping : 'default';
  const groupedOrders = useMemo(() => buildOrderGroups(orders, onecGrouping), [orders, onecGrouping]);
  const commonProps = {
    search: appliedSearch,
    grouping,
    pageOffset,
    pageSize: PAGE_SIZE,
    reloadKey,
    onState: setListState,
    onPreview: setPreview,
  };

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

  const previewOneCDocument = (orderId: string, doc: OneCLinkedDocument) => {
    if (doc.kind !== 'invoice' && doc.kind !== 'act') return;
    const kind = doc.kind;
    const label = kind === 'invoice' ? 'Счёт' : 'АВР';
    const title = `${doc.title} № ${doc.number || '—'} · 1С`;
    setPreview({
      title,
      load: () => api.onecPlugin.orderDocumentPdf(orderId, kind, doc.id),
      download: () => api.onecPlugin.downloadOrderDocumentPdf(orderId, kind, doc.id, `${label}-${doc.number || doc.id}.pdf`),
    });
  };

  return (
    <div className="documents-page documents-responsive" style={{ padding: '20px 24px', maxWidth: 1400, margin: '0 auto' }}>
      <style>{responsiveCss}</style>

      <div className="documents-header" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 18 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Документы</h2>
          <div style={{ marginTop: 4, fontSize: 13, color: 'var(--text-muted)' }}>
            {{ onec: 'Заказы клиента из 1С · только просмотр', orders: 'Заказы CRM · состав и документы', reserves: 'Резервы склада · состав и документы', inventory: 'Движение товаров и остатки за период', ozon: 'Отправления OZON · состав и документы' }[docTab]}
          </div>
        </div>
        <div className="documents-tabs" style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--border-color)' }}>
          {([['onec', '1C'], ['orders', 'Заказы'], ['reserves', 'Резервы'], ['inventory', 'Инвентаризация'], ['ozon', 'Озон']] as const).map(([k, label]) => (
            <button key={k} onClick={() => changeTab(k)} aria-pressed={docTab === k} style={{
              padding: '8px 18px', fontSize: 14, fontWeight: docTab === k ? 600 : 500,
              color: docTab === k ? 'var(--text-primary)' : 'var(--text-muted)',
              background: 'none', border: 'none', cursor: 'pointer',
              borderBottom: docTab === k ? '2px solid var(--accent-color)' : '2px solid transparent',
            }}>{label}</button>
          ))}
        </div>
      </div>

      <div className="documents-toolbar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 18 }}>
        <div className="documents-controls" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <select value={grouping} onChange={(e) => changeGrouping(e.target.value as ListGrouping)} style={inputStyle} title="Группировка документов">
            <option value="default">По умолчанию</option>
            {(docTab === 'onec' || docTab === 'orders' || docTab === 'reserves' || docTab === 'ozon') && <option value="month">По месяцам</option>}
            {(docTab === 'onec' || docTab === 'orders' || docTab === 'reserves') && <option value="counterparty">По контрагентам</option>}
            {docTab === 'inventory' && <option value="division">По контуру</option>}
            {docTab === 'ozon' && <option value="status">По статусу</option>}
          </select>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') applySearch(); }}
            placeholder={docTab === 'inventory' ? 'Поиск по товару...' : docTab === 'ozon' ? 'Поиск по отправлению, заказу или товару...' : 'Поиск по номеру или контрагенту...'}
            style={{ ...inputStyle, width: 280, maxWidth: '60vw' }}
          />
          <button onClick={applySearch} disabled={activeBusy} style={buttonStyle}>
            {activeBusy ? 'Загрузка…' : 'Найти'}
          </button>
          <button onClick={refresh} disabled={activeBusy} style={buttonStyle}>Обновить</button>
          <button onClick={() => changePage(Math.max(0, pageOffset - PAGE_SIZE))} disabled={activeBusy || pageOffset === 0 || (docTab === 'onec' && grouping !== 'default')} style={buttonStyle}>Назад</button>
          <button onClick={() => changePage(pageOffset + PAGE_SIZE)} disabled={activeBusy || (docTab === 'onec' && grouping !== 'default') || pageOffset + PAGE_SIZE >= activeTotal} style={buttonStyle}>Вперёд</button>
        </div>
      </div>

      {docTab === 'onec' && error && (
        <div style={{ padding: '12px 14px', borderRadius: 12, fontSize: 13, background: 'rgba(239,68,68,0.12)', color: '#991b1b', border: '1px solid rgba(239,68,68,0.3)', marginBottom: 14 }}>
          {error}
        </div>
      )}

      {docTab === 'onec' && (<>
      <div style={{ border: '1px solid var(--border-color)', borderRadius: 16, overflow: 'hidden', background: 'var(--bg-card)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 14px', borderBottom: '1px solid var(--border-color)', background: 'rgba(127,127,127,0.10)' }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>Заказы 1С</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {busy
              ? 'Загружаем…'
              : onecGrouping === 'default'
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
                const isGroupCollapsed = onecGrouping === 'default' ? false : (collapsedGroups[group.key] ?? true);
                return (
                <Fragment key={group.key}>
                  {onecGrouping !== 'default' && (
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
                                    <div style={{ overflowX: 'auto' }}>{details.linkedDocuments.map((doc) => <LinkedDocRow
                                      key={`${doc.kind}-${doc.id}`}
                                      doc={doc}
                                      actionLabel={doc.kind === 'invoice' ? 'Счёт' : doc.kind === 'act' ? 'АВР' : undefined}
                                      onPreview={doc.kind === 'invoice' || doc.kind === 'act' ? () => previewOneCDocument(order.id, doc) : undefined}
                                    />)}</div>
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
      {docTab === 'orders' && <OrdersTab {...commonProps} prefix={prefixes.salePrefix} />}
      {docTab === 'reserves' && <ReservesTab {...commonProps} prefix={prefixes.reservePrefix} />}
      {docTab === 'inventory' && <InventoryTab {...commonProps} prefix="" />}
      {docTab === 'ozon' && <OzonTab {...commonProps} prefix="" />}
      <DocumentPreviewModal request={preview} onClose={() => setPreview(null)} />
    </div>
  );
}

function DocumentPreviewModal({ request, onClose }: { request: DocumentPreviewRequest | null; onClose: () => void }) {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!request) return;
    let active = true;
    let objectUrl = '';
    setLoading(true);
    setError('');
    setUrl('');
    request.load().then((blob) => {
      if (!active) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch((e: any) => {
      if (active) setError(e.message || 'Не удалось загрузить PDF');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [request]);

  useEffect(() => {
    if (!request) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [request, onClose]);

  if (!request) return null;
  const download = async () => {
    setDownloading(true);
    setError('');
    try { await request.download(); }
    catch (e: any) { setError(e.message || 'Не удалось скачать документ'); }
    finally { setDownloading(false); }
  };
  return (
    <div className="documents-preview-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="documents-preview-modal" role="dialog" aria-modal="true" aria-labelledby="document-preview-title">
        <div className="documents-preview-header">
          <div id="document-preview-title" style={{ fontWeight: 700, fontSize: 16, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{request.title}</div>
          <button autoFocus onClick={onClose} aria-label="Закрыть предпросмотр" style={{ ...buttonStyle, padding: '6px 11px', flex: '0 0 auto' }}>✕</button>
        </div>
        <div className="documents-preview-body">
          {loading && <div style={{ color: '#fff', fontSize: 14 }}>Загружаем предпросмотр…</div>}
          {!loading && error && <div role="alert" style={{ margin: 20, padding: '12px 14px', borderRadius: 10, background: '#fef2f2', color: '#991b1b', fontSize: 13 }}>{error}</div>}
          {!loading && !error && url && <iframe className="documents-preview-frame" src={url} title={request.title} />}
        </div>
        <div className="documents-preview-footer">
          <button onClick={onClose} style={buttonStyle}>Закрыть</button>
          <button onClick={download} disabled={loading || downloading || !url} style={{ ...buttonStyle, background: 'var(--accent-color)', color: '#fff', borderColor: 'var(--accent-color)' }}>
            {downloading ? 'Скачивание…' : request.downloadLabel || 'Скачать PDF'}
          </button>
        </div>
      </div>
    </div>
  );
}

// Единая карточка списка: постоянные вкладки находятся выше, меняются только действия и таблица.
function TabShell({ title, meta, actions, children }: { title: string; meta?: string; actions?: any; children?: any }) {
  return (
    <div style={{ border: '1px solid var(--border-color)', borderRadius: 16, overflow: 'hidden', background: 'var(--bg-card)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 14px', borderBottom: '1px solid var(--border-color)', background: 'rgba(127,127,127,0.10)' }}>
        <div style={{ fontWeight: 700, fontSize: 14 }}>{title}</div>
        {meta && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{meta}</div>}
      </div>
      {actions && <div className="documents-controls" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '12px 14px', borderBottom: '1px solid var(--border-color)' }}>{actions}</div>}
      {children}
    </div>
  );
}

const docBtn: any = { padding: '4px 8px', fontSize: 12, borderRadius: 6, border: '1px solid var(--border-color)', background: 'transparent', color: 'var(--text-primary)', cursor: 'pointer' };
const docTh: any = { padding: '8px 10px', textAlign: 'left', fontSize: 12, color: 'var(--text-muted)', borderBottom: '1px solid var(--border-color)' };
const docTd: any = { padding: '8px 10px', fontSize: 13, borderBottom: '1px solid var(--border-color)' };
const docSum = (items: any[]) => (items || []).reduce((a: number, it: any) => a + Number(it.sum ?? ((Number(it.qty) * Number(it.price)) || 0)), 0);
const docDate = (x: string) => (x ? new Date(x).toLocaleDateString('ru-RU') : '—');

function ProductItemsTable({ items }: { items: any[] }) {
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, minWidth: 480 }}>
        <thead><tr><th style={docTh}>Товар</th><th style={{ ...docTh, textAlign: 'right' }}>Кол-во</th><th style={{ ...docTh, textAlign: 'right' }}>Цена</th><th style={{ ...docTh, textAlign: 'right' }}>Сумма</th></tr></thead>
        <tbody>
          {(items || []).map((item: any, index: number) => (
            <tr key={item.id || `${item.productId || item.offer_id}-${index}`}>
              <td style={docTd}>{item.product?.name || item.name || '—'}{item.product?.sku ? ` (арт. ${item.product.sku})` : ''}</td>
              <td style={{ ...docTd, textAlign: 'right', whiteSpace: 'nowrap' }}>{Number(item.quantity) || 0} {item.product?.unit || 'шт'}</td>
              <td style={{ ...docTd, textAlign: 'right', whiteSpace: 'nowrap' }}>{formatAmount(Number(item.price) || 0)}</td>
              <td style={{ ...docTd, textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 600 }}>{formatAmount(Number(item.sum ?? (Number(item.price) * Number(item.quantity))) || 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {(!items || items.length === 0) && <div style={{ padding: '10px 0', fontSize: 12.5, color: 'var(--text-muted)' }}>Состав не указан</div>}
    </div>
  );
}

function ExpandedCell({ colSpan, children }: { colSpan: number; children: any }) {
  return <tr><td colSpan={colSpan} style={{ ...docTd, background: 'rgba(127,127,127,0.08)', padding: '12px 14px 14px' }}>{children}</td></tr>;
}

// Заказы витрины (продажи CRM) с раскрывающимся составом и документами.
function OrdersTab({ search, grouping, pageOffset, pageSize, reloadKey, prefix, onState, onPreview }: CommonTabProps) {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const load = async () => {
    setLoading(true); setErr('');
    try { const s: any = await api.sales.list(); setItems(Array.isArray(s) ? s : s?.items || []); }
    catch (e: any) { setErr(e.message || 'Ошибка загрузки'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [reloadKey]);
  useEffect(() => { setExpandedId(null); }, [search, grouping, pageOffset]);
  const filtered = searchList(items, search, (s) => [fmtSaleNo(prefix, Number(s.number)), s.number, s.contact?.name, s.contactName, s.warehouse?.name]);
  const ordered = [...filtered].sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  const pageItems = ordered.slice(pageOffset, pageOffset + pageSize);
  const groups = buildListGroups(pageItems, grouping, (s) => grouping === 'month'
    ? { key: s.createdAt?.slice(0, 7) || 'unknown', label: s.createdAt ? formatMonthLabel(s.createdAt) : 'Без даты' }
    : { key: s.contact?.name || s.contactName || 'Без контрагента', label: s.contact?.name || s.contactName || 'Без контрагента' },
  (s) => s.createdAt, (s) => Number(s.total ?? docSum(s.items)) || 0);
  useEffect(() => { onState({ loading, total: filtered.length }); }, [loading, filtered.length, onState]);
  return (
    <TabShell title="Заказы CRM" meta={clientListMeta(loading, filtered.length, pageOffset, pageSize)}>
      {err && <div style={{ padding: '12px 14px', color: '#b91c1c', fontSize: 13 }}>{err}</div>}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 860 }}>
          <thead><tr><th style={docTh}>№</th><th style={docTh}>Дата</th><th style={docTh}>Контрагент</th><th style={docTh}>Склад</th><th style={docTh}>Оплата</th><th style={{ ...docTh, textAlign: 'right' }}>Сумма</th></tr></thead>
          <tbody>
            {loading && <tr><td colSpan={6} style={{ ...docTd, textAlign: 'center', color: 'var(--text-muted)', padding: 28 }}>Загрузка...</td></tr>}
            {!loading && filtered.length === 0 && <tr><td colSpan={6} style={{ ...docTd, textAlign: 'center', color: 'var(--text-muted)', padding: 28 }}>Нет заказов</td></tr>}
            {!loading && groups.map((group) => <Fragment key={group.key}>
              {grouping !== 'default' && <ListGroupRow label={group.label} count={group.items.length} total={group.total} colSpan={6} />}
              {group.items.map((s: any) => {
                const expanded = expandedId === s.id;
                const displayNumber = fmtSaleNo(prefix, Number(s.number));
                const pay = crmPaymentMeta(s.status, s.paidAt);
                return (
                  <Fragment key={s.id}>
                    <tr onClick={() => setExpandedId(expanded ? null : s.id)} style={{ cursor: 'pointer' }}>
                      <td style={{ ...docTd, fontWeight: 600, whiteSpace: 'nowrap' }}><span style={{ color: 'var(--text-muted)', marginRight: 7 }}>{expanded ? '▾' : '▸'}</span>{displayNumber}</td>
                      <td style={docTd}>{docDate(s.createdAt)}</td>
                      <td style={docTd}>{s.contact?.name || s.contactName || '—'}</td>
                      <td style={docTd}>{s.warehouse?.name || '—'}</td>
                      <td style={docTd}><span style={{ ...compactBadge, fontWeight: 600, background: pay.bg, color: pay.color }}>{pay.label}</span></td>
                      <td style={{ ...docTd, textAlign: 'right', whiteSpace: 'nowrap' }}>{formatAmount(Number(s.total ?? docSum(s.items)) || 0)}</td>
                    </tr>
                    {expanded && <ExpandedCell colSpan={6}>
                      <div className="documents-detail-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(220px, 1fr)', gap: 10, alignItems: 'start' }}>
                        <div style={detailCardStyle}><div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>Состав заказа</div><ProductItemsTable items={s.items || []} /></div>
                        <div style={detailCardStyle}>
                          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>Документы</div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button style={docBtn} onClick={() => onPreview({
                              title: `Накладная № ${displayNumber}`,
                              load: () => api.sales.previewPdf(s.id, 'pdf'),
                              download: () => api.sales.downloadPdf(s.id, displayNumber),
                            })}>Накладная</button>
                            <button style={docBtn} onClick={() => onPreview({
                              title: `АВР № ${displayNumber}`,
                              load: () => api.sales.previewPdf(s.id, 'akt.pdf'),
                              download: () => api.sales.aktPdf(s.id, displayNumber),
                            })}>Акт выполненных работ</button>
                            <button style={docBtn} onClick={() => onPreview({
                              title: `ПКО № ${displayNumber}`,
                              load: () => api.sales.previewPdf(s.id, 'pko.pdf'),
                              download: () => api.sales.pkoPdf(s.id, displayNumber),
                            })}>ПКО</button>
                          </div>
                        </div>
                      </div>
                    </ExpandedCell>}
                  </Fragment>
                );
              })}
            </Fragment>)}
          </tbody>
        </table>
      </div>
    </TabShell>
  );
}

// Резервы склада с раскрывающимся составом и документами.
function ReservesTab({ search, grouping, pageOffset, pageSize, reloadKey, prefix, onState, onPreview }: CommonTabProps) {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const load = async () => {
    setLoading(true); setErr('');
    try { const r: any = await api.reservations.list(); setItems(Array.isArray(r) ? r : r?.items || []); }
    catch (e: any) { setErr(e.message || 'Ошибка загрузки'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [reloadKey]);
  useEffect(() => { setExpandedId(null); }, [search, grouping, pageOffset]);
  const filtered = searchList(items, search, (r) => [fmtReserveNo(prefix, Number(r.number)), r.number, r.contact?.name, r.contactName, r.warehouse?.name]);
  const ordered = [...filtered].sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  const pageItems = ordered.slice(pageOffset, pageOffset + pageSize);
  const groups = buildListGroups(pageItems, grouping, (r) => grouping === 'month'
    ? { key: r.createdAt?.slice(0, 7) || 'unknown', label: r.createdAt ? formatMonthLabel(r.createdAt) : 'Без даты' }
    : { key: r.contact?.name || r.contactName || 'Без контрагента', label: r.contact?.name || r.contactName || 'Без контрагента' },
  (r) => r.createdAt, (r) => Number(r.total ?? docSum(r.items)) || 0);
  useEffect(() => { onState({ loading, total: filtered.length }); }, [loading, filtered.length, onState]);
  return (
    <TabShell title="Резервы склада" meta={clientListMeta(loading, filtered.length, pageOffset, pageSize)}>
      {err && <div style={{ padding: '12px 14px', color: '#b91c1c', fontSize: 13 }}>{err}</div>}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 860 }}>
          <thead><tr><th style={docTh}>№</th><th style={docTh}>Дата</th><th style={docTh}>Контрагент</th><th style={docTh}>Склад</th><th style={docTh}>Оплата</th><th style={{ ...docTh, textAlign: 'right' }}>Сумма</th></tr></thead>
          <tbody>
            {loading && <tr><td colSpan={6} style={{ ...docTd, textAlign: 'center', color: 'var(--text-muted)', padding: 28 }}>Загрузка...</td></tr>}
            {!loading && filtered.length === 0 && <tr><td colSpan={6} style={{ ...docTd, textAlign: 'center', color: 'var(--text-muted)', padding: 28 }}>Нет резервов</td></tr>}
            {!loading && groups.map((group) => <Fragment key={group.key}>
              {grouping !== 'default' && <ListGroupRow label={group.label} count={group.items.length} total={group.total} colSpan={6} />}
              {group.items.map((r: any) => {
                const expanded = expandedId === r.id;
                const displayNumber = fmtReserveNo(prefix, Number(r.number));
                const pay = crmPaymentMeta(r.status);
                return (
                  <Fragment key={r.id}>
                    <tr onClick={() => setExpandedId(expanded ? null : r.id)} style={{ cursor: 'pointer' }}>
                      <td style={{ ...docTd, fontWeight: 600, whiteSpace: 'nowrap' }}><span style={{ color: 'var(--text-muted)', marginRight: 7 }}>{expanded ? '▾' : '▸'}</span>{displayNumber}</td>
                      <td style={docTd}>{docDate(r.createdAt)}</td>
                      <td style={docTd}>{r.contact?.name || r.contactName || '—'}</td>
                      <td style={docTd}>{r.warehouse?.name || '—'}</td>
                      <td style={docTd}><span style={{ ...compactBadge, fontWeight: 600, background: pay.bg, color: pay.color }}>{pay.label}</span></td>
                      <td style={{ ...docTd, textAlign: 'right', whiteSpace: 'nowrap' }}>{formatAmount(Number(r.total ?? docSum(r.items)) || 0)}</td>
                    </tr>
                    {expanded && <ExpandedCell colSpan={6}>
                      <div className="documents-detail-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(220px, 1fr)', gap: 10, alignItems: 'start' }}>
                        <div style={detailCardStyle}><div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>Состав резерва</div><ProductItemsTable items={r.items || []} /></div>
                        <div style={detailCardStyle}>
                          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>Документы</div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button style={docBtn} onClick={() => onPreview({
                              title: `Счёт № ${displayNumber}`,
                              load: () => api.reservations.previewPdf(r.id, 'pdf'),
                              download: () => api.reservations.downloadPdf(r.id, displayNumber),
                            })}>Счёт</button>
                            <button style={docBtn} onClick={() => onPreview({
                              title: `АВР № ${displayNumber}`,
                              load: () => api.reservations.previewPdf(r.id, 'akt.pdf'),
                              download: () => api.reservations.aktPdf(r.id, displayNumber),
                            })}>АВР</button>
                            <button style={docBtn} onClick={() => onPreview({
                              title: `УПД № ${displayNumber}`,
                              load: () => api.reservations.previewPdf(r.id, 'upd.pdf'),
                              download: () => api.reservations.updXml(r.id),
                              downloadLabel: 'Скачать XML',
                            })}>УПД</button>
                          </div>
                        </div>
                      </div>
                    </ExpandedCell>}
                  </Fragment>
                );
              })}
            </Fragment>)}
          </tbody>
        </table>
      </div>
    </TabShell>
  );
}

// Инвентаризация: движения товаров за период с раскрытием остатка и закупочной цены.
function InventoryTab({ search, grouping, pageOffset, pageSize, reloadKey, onState }: CommonTabProps) {
  const now = new Date();
  const [from, setFrom] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`);
  const [to, setTo] = useState(now.toISOString().slice(0, 10));
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const load = async () => {
    setLoading(true); setErr('');
    try { setData(await api.products.inventory(from, to)); }
    catch (e: any) { setErr(e.message || 'Ошибка загрузки'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [reloadKey]);
  useEffect(() => { setExpandedId(null); }, [search, grouping, pageOffset]);
  const items: any[] = searchList(data?.items || [], search, (it) => [it.name, it.productName, it.title, it.sku, it.division === 'production' ? 'Производство' : 'Реализация']);
  const pageItems = items.slice(pageOffset, pageOffset + pageSize);
  const groups = buildListGroups(pageItems, grouping, (it) => {
    const label = it.division === 'production' ? 'Производство' : 'Реализация';
    return { key: it.division || 'sale', label };
  }, () => undefined, (it) => Number(it.sum) || 0);
  useEffect(() => { onState({ loading, total: items.length }); }, [loading, items.length, onState]);
  const qty = (value: any, unit = 'шт') => `${Number(value || 0).toLocaleString('ru-RU', { maximumFractionDigits: 3 })} ${unit}`;
  return (
    <TabShell title="Инвентаризация" meta={clientListMeta(loading, items.length, pageOffset, pageSize)} actions={<>
      <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>Период:</span>
      <input type="date" value={from} onChange={e => setFrom(e.target.value)} style={inputStyle} />
      <span>—</span>
      <input type="date" value={to} onChange={e => setTo(e.target.value)} style={inputStyle} />
      <button onClick={load} disabled={loading} style={buttonStyle}>{loading ? 'Загрузка…' : 'Показать'}</button>
    </>}>
      {err && <div style={{ padding: '12px 14px', color: '#b91c1c', fontSize: 13 }}>{err}</div>}
      {data?.totals && <div style={{ padding: '10px 14px', fontSize: 13, color: 'var(--text-secondary)', borderBottom: '1px solid var(--border-color)' }}>
        Реализация: остаток <b>{qty(data.totals.sale?.qty)}</b> на <b>{formatAmount(data.totals.sale?.sum)}</b>
        {' · '}Производство: остаток <b>{qty(data.totals.production?.qty)}</b> на <b>{formatAmount(data.totals.production?.sum)}</b>
      </div>}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 880 }}>
          <thead><tr><th style={docTh}>Товар</th><th style={docTh}>Контур</th><th style={{ ...docTh, textAlign: 'right' }}>Приход</th><th style={{ ...docTh, textAlign: 'right' }}>Расход</th><th style={{ ...docTh, textAlign: 'right' }}>Остаток за период</th><th style={{ ...docTh, textAlign: 'right' }}>Сумма остатка</th></tr></thead>
          <tbody>
            {loading && <tr><td colSpan={6} style={{ ...docTd, textAlign: 'center', color: 'var(--text-muted)', padding: 28 }}>Загрузка...</td></tr>}
            {!loading && items.length === 0 && <tr><td colSpan={6} style={{ ...docTd, textAlign: 'center', color: 'var(--text-muted)', padding: 28 }}>Движений за выбранный период нет</td></tr>}
            {!loading && groups.map((group) => <Fragment key={group.key}>
              {grouping !== 'default' && <ListGroupRow label={group.label} count={group.items.length} total={group.total} colSpan={6} />}
              {group.items.map((it: any, i: number) => {
                const id = it.productId || `${it.division || 'sale'}-${i}`;
                const expanded = expandedId === id;
                return (
                  <Fragment key={id}>
                    <tr onClick={() => setExpandedId(expanded ? null : id)} style={{ cursor: 'pointer' }}>
                      <td style={{ ...docTd, fontWeight: 600 }}><span style={{ color: 'var(--text-muted)', marginRight: 7 }}>{expanded ? '▾' : '▸'}</span>{it.name || it.productName || it.title || '—'}</td>
                      <td style={docTd}>{it.division === 'production' ? 'Производство' : 'Реализация'}</td>
                      <td style={{ ...docTd, textAlign: 'right' }}>{qty(it.incomeQty, it.unit)}</td>
                      <td style={{ ...docTd, textAlign: 'right' }}>{qty(it.outcomeQty, it.unit)}</td>
                      <td style={{ ...docTd, textAlign: 'right', fontWeight: 600 }}>{qty(it.remainderQty, it.unit)}</td>
                      <td style={{ ...docTd, textAlign: 'right', whiteSpace: 'nowrap' }}>{formatAmount(it.sum)}</td>
                    </tr>
                    {expanded && <ExpandedCell colSpan={6}>
                      <div style={{ ...detailCardStyle, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
                        <div><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Закупочная цена</div><div style={{ fontWeight: 700, marginTop: 4 }}>{formatAmount(it.purchasePrice)}</div></div>
                        <div><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Текущий остаток</div><div style={{ fontWeight: 700, marginTop: 4 }}>{qty(it.currentQty, it.unit)}</div></div>
                        <div><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Приход за период</div><div style={{ fontWeight: 700, marginTop: 4 }}>{qty(it.incomeQty, it.unit)}</div></div>
                        <div><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Расход за период</div><div style={{ fontWeight: 700, marginTop: 4 }}>{qty(it.outcomeQty, it.unit)}</div></div>
                      </div>
                    </ExpandedCell>}
                  </Fragment>
                );
              })}
            </Fragment>)}
          </tbody>
        </table>
      </div>
    </TabShell>
  );
}

const OZON_STATUS: Record<string, string> = {
  awaiting_registration: 'Ожидает регистрации', awaiting_confirm: 'Ожидает подтверждения', assembling: 'Сборка',
  awaiting_packaging: 'Ожидает упаковки', awaiting_delivering: 'Ожидает отгрузки', delivering: 'Едет к клиенту',
  delivered: 'Доставлен', cancelled: 'Отменён',
};

// Заказы из кабинета OZON с раскрывающимся составом и PDF-этикеткой.
function OzonTab({ search, grouping, pageOffset, pageSize, reloadKey, onState }: CommonTabProps) {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [labelBusyId, setLabelBusyId] = useState('');
  const load = async () => {
    setLoading(true); setErr('');
    try {
      const d: any = await api.ozonPlugin.postings(90);
      setItems(d?.postings || d?.items || (Array.isArray(d) ? d : []));
    } catch (e: any) { setErr(e.message || 'Ошибка загрузки заказов OZON (проверьте ключи в настройках плагина)'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [reloadKey]);
  useEffect(() => { setExpandedId(null); }, [search, grouping, pageOffset]);
  const filtered = searchList(items, search, (p) => [p.posting_number, p.order_number, OZON_STATUS[p.status] || p.status, ...(p.products || []).map((x: any) => x.name || x.product?.name)]);
  const ordered = [...filtered].sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
  const pageItems = ordered.slice(pageOffset, pageOffset + pageSize);
  const groups = buildListGroups(pageItems, grouping, (p) => {
    if (grouping === 'month') return { key: p.created_at?.slice(0, 7) || 'unknown', label: p.created_at ? formatMonthLabel(p.created_at) : 'Без даты' };
    const label = OZON_STATUS[p.status] || p.status || 'Без статуса';
    return { key: p.status || 'unknown', label };
  }, (p) => p.created_at, (p) => (p.products || []).reduce((sum: number, x: any) => sum + Number(x.price || 0) * Number(x.quantity || 0), 0));
  useEffect(() => { onState({ loading, total: filtered.length }); }, [loading, filtered.length, onState]);
  const downloadLabel = async (postingNumber: string) => {
    setLabelBusyId(postingNumber); setErr('');
    try {
      const blob = await api.ozonPlugin.label(postingNumber);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `OZON-${postingNumber}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e: any) { setErr(e.message || 'Не удалось получить этикетку OZON'); }
    finally { setLabelBusyId(''); }
  };
  return (
    <TabShell title="Заказы OZON" meta={`${clientListMeta(loading, filtered.length, pageOffset, pageSize)} · за 90 дней`}>
      {err && <div style={{ padding: '12px 14px', color: '#b91c1c', fontSize: 13 }}>{err}</div>}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 900 }}>
          <thead><tr><th style={docTh}>Отправление</th><th style={docTh}>Заказ</th><th style={docTh}>Дата</th><th style={docTh}>Статус</th><th style={{ ...docTh, textAlign: 'right' }}>Товаров</th><th style={{ ...docTh, textAlign: 'right' }}>Сумма</th></tr></thead>
          <tbody>
            {loading && <tr><td colSpan={6} style={{ ...docTd, textAlign: 'center', color: 'var(--text-muted)', padding: 28 }}>Загрузка...</td></tr>}
            {!loading && filtered.length === 0 && <tr><td colSpan={6} style={{ ...docTd, textAlign: 'center', color: 'var(--text-muted)', padding: 28 }}>Заказов за период нет</td></tr>}
            {!loading && groups.map((group) => <Fragment key={group.key}>
              {grouping !== 'default' && <ListGroupRow label={group.label} count={group.items.length} total={group.total} colSpan={6} />}
              {group.items.map((p: any) => {
                const id = p.posting_number;
                const expanded = expandedId === id;
                const products = p.products || [];
                return (
                  <Fragment key={id}>
                    <tr onClick={() => setExpandedId(expanded ? null : id)} style={{ cursor: 'pointer' }}>
                      <td style={{ ...docTd, fontWeight: 600 }}><span style={{ color: 'var(--text-muted)', marginRight: 7 }}>{expanded ? '▾' : '▸'}</span>{id}</td>
                      <td style={docTd}>{p.order_number || '—'}</td>
                      <td style={docTd}>{docDate(p.created_at)}</td>
                      <td style={docTd}>{OZON_STATUS[p.status] || p.status}</td>
                      <td style={{ ...docTd, textAlign: 'right' }}>{products.reduce((sum: number, x: any) => sum + (Number(x.quantity) || 0), 0)}</td>
                      <td style={{ ...docTd, textAlign: 'right', whiteSpace: 'nowrap' }}>{formatAmount(products.reduce((sum: number, x: any) => sum + Number(x.price || 0) * Number(x.quantity || 0), 0))}</td>
                    </tr>
                    {expanded && <ExpandedCell colSpan={6}>
                      <div className="documents-detail-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(220px, 1fr)', gap: 10, alignItems: 'start' }}>
                        <div style={detailCardStyle}><div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>Состав отправления</div><ProductItemsTable items={products} /></div>
                        <div style={detailCardStyle}>
                          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>Документы</div>
                          <button disabled={labelBusyId === id} style={docBtn} onClick={() => downloadLabel(id)}>{labelBusyId === id ? 'Формируем…' : 'Этикетка PDF'}</button>
                          {p.shipment_date && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 10 }}>Дата отгрузки: {docDate(p.shipment_date)}</div>}
                        </div>
                      </div>
                    </ExpandedCell>}
                  </Fragment>
                );
              })}
            </Fragment>)}
          </tbody>
        </table>
      </div>
    </TabShell>
  );
}
