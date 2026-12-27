// Складские документы (оприходование / списание / поступление по счёту)
// на странице инвентаризации.
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api/client';
import InventoryCountModal from './InventoryCountModal';

interface StockDocLineDraft {
  productId: string;
  name: string;
  article: string;
  unit: string;
  quantity: string;
  price: string;
}

interface ProductOption {
  id: string;
  name: string;
  article: string | null;
  sku: string | null;
  unit: string | null;
  purchasePrice: number | null;
}

interface SupplyRow {
  article: string;
  name: string;
  quantity: number;
  /** цена без НДС из документа */
  price: number | null;
  /** закупочная цена с НДС (null — НДС не извлечён) */
  priceWithVat: number | null;
  vatRate: number | null;
  productId: string | null;
  productName: string | null;
  /** последняя закупочная цена товара в CRM (для сравнения с ценой из документа) */
  currentPurchasePrice: number | null;
  match: 'auto' | 'none';
  isNew: boolean;
}

// Палитра — только существующие CSS-переменные проекта (см. index.css :root)
const inputStyle: React.CSSProperties = { padding: '6px 8px', border: '1px solid var(--border-color)', borderRadius: 6, fontSize: 13, width: '100%', background: 'var(--bg-input)', color: 'var(--text-primary)' };
const thStyle: React.CSSProperties = { textAlign: 'left', padding: '6px 8px', fontSize: 12, color: 'var(--text-muted)', borderBottom: '1px solid var(--border-color)' };
const tdStyle: React.CSSProperties = { padding: '6px 8px', fontSize: 13, borderBottom: '1px solid var(--border-color)' };
const btnStyle: React.CSSProperties = { padding: '6px 12px', borderRadius: 6, border: 'none', background: 'var(--accent-color)', color: '#fff', cursor: 'pointer', fontSize: 13 };
const btnGhost: React.CSSProperties = { padding: '6px 12px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', cursor: 'pointer', fontSize: 13 };

// Модалка по образцу FinanceDocumentModal: портал в body (иначе fixed ломается
// внутри виджетов с CSS-transform), тёмная подложка, карточка var(--bg-card)
const modalOverlay: React.CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(0, 0, 0, 0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: 20 };
const modalCard: React.CSSProperties = { background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 16, boxShadow: 'var(--shadow)', color: 'var(--text-primary)', padding: 16, maxHeight: '92vh', overflow: 'auto' };

function Modal({ width, onClose, children }: { width: number; onClose: () => void; children: React.ReactNode }) {
  return createPortal(
    <div style={modalOverlay} onClick={onClose}>
      <div style={{ ...modalCard, width, maxWidth: '96vw' }} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>,
    document.body
  );
}

const STATUS_META: Record<string, { label: string; color: string; bg: string }> = {
  waiting: { label: 'Ожидание', color: '#b25e09', bg: '#fdf3e3' },
  accepted: { label: 'Принято', color: '#2e7d32', bg: '#e9f5ea' },
  cancelled: { label: 'Отменено', color: '#777', bg: '#f0f0f0' },
};

function StatusChip({ status }: { status?: string }) {
  const meta = STATUS_META[status || 'accepted'] || STATUS_META.accepted;
  return (
    <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, color: meta.color, background: meta.bg, whiteSpace: 'nowrap' }}>
      {meta.label}
    </span>
  );
}

export default function StockDocuments() {
  const [docs, setDocs] = useState<any[]>([]);
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [notice, setNotice] = useState('');

  const [type, setType] = useState<'income' | 'outcome'>('income');
  const [warehouseId, setWarehouseId] = useState('');
  const [docDate, setDocDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [comment, setComment] = useState('');
  const [lines, setLines] = useState<StockDocLineDraft[]>([]);
  const [productQuery, setProductQuery] = useState<Record<number, string>>({});
  const [productOptions, setProductOptions] = useState<Record<number, ProductOption[]>>({});

  // «Поступление по счёту»
  const [supplyOpen, setSupplyOpen] = useState(false);
  const [supplyRows, setSupplyRows] = useState<SupplyRow[]>([]);
  const [supplyFileName, setSupplyFileName] = useState('');
  const [supplyParsing, setSupplyParsing] = useState(false);
  const [supplySearch, setSupplySearch] = useState<Record<number, string>>({});
  const [supplyOptions, setSupplyOptions] = useState<Record<number, ProductOption[]>>({});
  const [supplierOrg, setSupplierOrg] = useState('');
  const [supplyRequisites, setSupplyRequisites] = useState<any | null>(null);
  const [docPreview, setDocPreview] = useState<{ url: string; title: string } | null>(null);
  const openDocPdf = async (d: any) => {
    try {
      const blob = await api.stockDocs.pdfBlob(d.id);
      setDocPreview({ url: URL.createObjectURL(blob), title: `${d.type === 'income' ? 'Счёт-фактура' : 'Акт списания'} №${d.number}` });
    } catch (e: any) {
      setError(e.message || 'Не удалось открыть документ');
    }
  };
  const closeDocPdf = () => { if (docPreview) URL.revokeObjectURL(docPreview.url); setDocPreview(null); };
  const [supplyContact, setSupplyContact] = useState<any | null>(null);
  const [editingDoc, setEditingDoc] = useState<any | null>(null);
  const [editComment, setEditComment] = useState('');
  const [statusBusy, setStatusBusy] = useState(false);

  const load = async () => {
    try {
      setLoading(true);
      setDocs(await api.stockDocs.list());
    } catch (e: any) {
      setError(e?.message || 'Ошибка загрузки документов');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    api.products.warehouses.list().then((list: any[]) => {
      setWarehouses(list);
      if (list.length && !warehouseId) setWarehouseId(list[0].id);
    }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const searchProducts = async (idx: number, q: string) => {
    setProductQuery((s) => ({ ...s, [idx]: q }));
    if (q.trim().length < 2) { setProductOptions((s) => ({ ...s, [idx]: [] })); return; }
    try {
      const found: any[] = await api.products.list({ q });
      setProductOptions((s) => ({ ...s, [idx]: found.slice(0, 8) }));
    } catch {
      setProductOptions((s) => ({ ...s, [idx]: [] }));
    }
  };

  const pickProduct = (idx: number, p: ProductOption) => {
    setLines((ls) => ls.map((l, i) => i === idx ? {
      ...l,
      productId: p.id,
      name: p.name,
      article: p.article || p.sku || '',
      unit: p.unit || 'шт',
      price: l.price || (p.purchasePrice != null ? String(p.purchasePrice) : ''),
    } : l));
    setProductOptions((s) => ({ ...s, [idx]: [] }));
    setProductQuery((s) => ({ ...s, [idx]: p.name }));
  };

  const updateLine = (idx: number, patch: Partial<StockDocLineDraft>) =>
    setLines((ls) => ls.map((l, i) => (i === idx ? { ...l, ...patch } : l)));

  const total = useMemo(
    () => lines.reduce((acc, l) => acc + (parseFloat(l.quantity) || 0) * (parseFloat(l.price) || 0), 0),
    [lines]
  );

  const openModal = (t: 'income' | 'outcome') => {
    setType(t);
    setComment('');
    setLines([{ productId: '', name: '', article: '', unit: 'шт', quantity: '1', price: '' }]);
    setProductQuery({});
    setProductOptions({});
    setError('');
    setModalOpen(true);
  };

  const submit = async () => {
    setError('');
    const payload = {
      type,
      warehouseId,
      date: docDate,
      comment: comment || undefined,
      lines: lines.map((l) => ({ productId: l.productId, quantity: parseFloat(l.quantity), price: l.price === '' ? null : parseFloat(l.price) })),
    };
    if (payload.lines.some((l) => !l.productId || !Number.isFinite(l.quantity) || l.quantity <= 0)) {
      setError('Заполните товар и количество во всех строках');
      return;
    }
    try {
      setSaving(true);
      await api.stockDocs.create(payload);
      setModalOpen(false);
      await load();
    } catch (e: any) {
      setError(e?.message || 'Ошибка создания документа');
    } finally {
      setSaving(false);
    }
  };

  /* ============ Поступление по счёту ============ */

  const openSupply = () => {
    setSupplyRows([]);
    setSupplyFileName('');
    setSupplySearch({});
    setSupplyOptions({});
    setError('');
    setSupplyOpen(true);
  };

  const uploadSupply = async (file: File) => {
    setError('');
    setSupplyParsing(true);
    try {
      const res = await api.stockDocs.parseSupply(file);
      setSupplyFileName(res.fileName || file.name);
      setSupplierOrg(res.supplierOrg || '');
      setSupplyRequisites(res.supplierRequisites || null);
      setSupplyContact(res.supplierContact || null);
      // Закупочная цена = цена с НДС (как в 1С); без НДС остаётся справочно в price
      setSupplyRows((res.rows || []).map((r: any) => ({ ...r, price: r.priceWithVat != null ? r.priceWithVat : r.price, isNew: false })));
      if (!(res.rows || []).length) setError('В файле не найдены строки с товарами');
    } catch (e: any) {
      setError(e?.message || 'Ошибка разбора файла');
    } finally {
      setSupplyParsing(false);
    }
  };

  const searchSupplyProduct = async (idx: number, q: string) => {
    setSupplySearch((s) => ({ ...s, [idx]: q }));
    if (q.trim().length < 2) { setSupplyOptions((s) => ({ ...s, [idx]: [] })); return; }
    try {
      const found: any[] = await api.products.list({ q });
      setSupplyOptions((s) => ({ ...s, [idx]: found.slice(0, 8) }));
    } catch {
      setSupplyOptions((s) => ({ ...s, [idx]: [] }));
    }
  };

  const pickSupplyProduct = (idx: number, p: ProductOption) => {
    setSupplyRows((rs) => rs.map((r, i) => i === idx ? { ...r, productId: p.id, productName: p.name, match: 'auto', isNew: false } : r));
    setSupplyOptions((s) => ({ ...s, [idx]: [] }));
    setSupplySearch((s) => ({ ...s, [idx]: '' }));
  };

  const clearSupplyProduct = (idx: number) => {
    setSupplyRows((rs) => rs.map((r, i) => i === idx ? { ...r, productId: null, productName: null, match: 'none', isNew: false } : r));
    setSupplyOptions((s) => ({ ...s, [idx]: [] }));
    setSupplySearch((s) => ({ ...s, [idx]: '' }));
  };

  const updateSupplyRow = (idx: number, patch: Partial<SupplyRow>) =>
    setSupplyRows((rs) => rs.map((r, i) => (i === idx ? { ...r, ...patch } : r)));

  const supplyTotal = useMemo(
    () => supplyRows.reduce((acc, r) => acc + (Number(r.quantity) || 0) * (Number(r.price) || 0), 0),
    [supplyRows]
  );

  const unmatchedCount = useMemo(() => supplyRows.filter((r) => !r.productId && !r.isNew).length, [supplyRows]);
  const newCount = useMemo(() => supplyRows.filter((r) => r.isNew).length, [supplyRows]);

  const submitSupply = async () => {
    setError('');
    if (!supplyRows.length) { setError('Нет строк для проведения'); return; }
    if (!warehouseId) { setError('Выберите склад'); return; }
    if (unmatchedCount > 0) { setError(`Сопоставьте товары или отметьте «новый» в ${unmatchedCount} строках`); return; }
    try {
      setSaving(true);
      // Новые товары — создаём в каталоге (артикул поставщика сохраняем в sku)
      const rows = [...supplyRows];
      for (let i = 0; i < rows.length; i++) {
        if (rows[i].isNew && !rows[i].productId) {
          const created: any = await api.products.create({
            name: rows[i].name || rows[i].article,
            sku: rows[i].article || undefined,
            unit: 'шт',
          });
          rows[i] = { ...rows[i], productId: created.id, productName: created.name };
        }
      }
      await api.stockDocs.create({
        type: 'income',
        warehouseId,
        date: docDate,
        comment: `Поступление по счёту: ${supplyFileName}`,
        status: 'waiting', // документ зафиксирован, остатки НЕ меняются до статуса «Принято»
        supplierOrg,
        supplierRequisites: supplyRequisites,
        lines: rows.map((r) => ({
          productId: r.productId,
          quantity: Number(r.quantity),
          price: r.price == null ? null : Number(r.price),
          supplierArticle: r.article,
          supplierName: r.name,
        })),
      });
      setSupplyOpen(false);
      await load();
    } catch (e: any) {
      setError(e?.message || 'Ошибка проведения поступления');
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (docId: string, status: string) => {
    setError('');
    setStatusBusy(true);
    try {
      await api.stockDocs.status(docId, status);
      setEditingDoc(null);
      await load();
    } catch (e: any) {
      setError(e?.message || 'Ошибка смены статуса');
    } finally {
      setStatusBusy(false);
    }
  };

  const saveComment = async () => {
    if (!editingDoc) return;
    setStatusBusy(true);
    try {
      await api.stockDocs.update(editingDoc.id, { comment: editComment });
      setEditingDoc(null);
      await load();
    } catch (e: any) {
      setError(e?.message || 'Ошибка сохранения');
    } finally {
      setStatusBusy(false);
    }
  };

  const fmtMoney = (n: number) => (Number(n) || 0).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtDate = (d: string) => { const dt = new Date(d); return Number.isNaN(dt.getTime()) ? d : dt.toLocaleDateString('ru-RU'); };

  return (
    <div style={{ border: '1px solid var(--border-color)', borderRadius: 8, padding: 12, marginBottom: 12, background: 'var(--bg-card)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <b style={{ fontSize: 13 }}>Складские документы</b>
        <span style={{ flex: 1 }} />
        <button style={btnStyle} onClick={() => openModal('income')}>+ Оприходование</button>
        <button style={{ ...btnGhost, color: '#c62828' }} onClick={() => openModal('outcome')}>+ Списание</button>
        <button style={{ ...btnGhost, color: 'var(--accent-color)' }} onClick={() => { setNotice(''); setInventoryOpen(true); }}>Инвентаризация</button>
        <button style={{ ...btnGhost, color: 'var(--accent-color)' }} onClick={openSupply}>Поступление по счёту</button>
        <button style={btnGhost} onClick={load} disabled={loading}>{loading ? '…' : 'Обновить'}</button>
      </div>

      {error && !modalOpen && !supplyOpen && !inventoryOpen && <div style={{ color: '#c62828', fontSize: 12, marginTop: 8 }}>{error}</div>}
      {notice && (
        <div style={{ fontSize: 12, color: '#1b5e20', background: '#e9f5ea', border: '1px solid #b7dfb9', borderRadius: 8, padding: '6px 10px', marginTop: 8, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span>{notice}</span>
          <span onClick={() => setNotice('')} style={{ cursor: 'pointer', color: '#2e7d32' }}>✕</span>
        </div>
      )}

      <InventoryCountModal
        open={inventoryOpen}
        initialWarehouseId={warehouseId}
        onClose={() => setInventoryOpen(false)}
        onApplied={(res) => {
          load();
          const docNums = res.documents.map((d: any) => `№${d.number}`).join(', ');
          setNotice(
            `Инвентаризация проведена: выровнено остатков ${res.adjustedPositions}, создано новых позиций ${res.createdProducts}` +
            (docNums ? `. Документы: ${docNums}` : '')
          );
        }}
        onPreviewDoc={(d) => {
          setInventoryOpen(false);
          openDocPdf(d);
        }}
      />

      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 10 }}>
        <thead>
          <tr>
            <th style={thStyle}>№</th><th style={thStyle}>Тип</th><th style={thStyle}>Дата</th>
            <th style={thStyle}>Склад</th><th style={thStyle}>Позиций</th><th style={thStyle}>Сумма</th>
            <th style={thStyle}>Комментарий</th><th style={thStyle}>Статус</th><th style={thStyle}></th>
          </tr>
        </thead>
        <tbody>
          {docs.map((d) => {
            const sum = (d.lines || []).reduce((acc: number, l: any) => acc + (Number(l.quantity) || 0) * (Number(l.price) || 0), 0);
            return (
              <tr key={d.id}>
                <td style={tdStyle}>{d.number}</td>
                <td style={tdStyle}>{d.type === 'income' ? 'Оприходование' : 'Списание'}</td>
                <td style={tdStyle}>{fmtDate(d.date)}</td>
                <td style={tdStyle}>{d.warehouse?.name || '—'}</td>
                <td style={tdStyle}>{(d.lines || []).length}</td>
                <td style={tdStyle}>{fmtMoney(sum)} ₽</td>
                <td style={{ ...tdStyle, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.comment || ''}</td>
                <td style={tdStyle}><StatusChip status={d.status} /></td>
                <td style={tdStyle}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span
                      onClick={() => openDocPdf(d)}
                      style={{ fontSize: 12, color: 'var(--accent, #1a73e8)', textDecoration: 'underline', cursor: 'pointer' }}
                    >
                      {d.type === 'income' ? 'Счёт-фактура' : 'Акт списания'}
                    </span>
                    <button
                      title="Редактировать / статус"
                      style={{ ...btnGhost, padding: '2px 8px', fontSize: 12 }}
                      onClick={() => { setEditingDoc(d); setEditComment(d.comment || ''); setError(''); }}
                    >✎</button>
                  </div>
                </td>
              </tr>
            );
          })}
          {!docs.length && <tr><td style={tdStyle} colSpan={9}>{loading ? 'Загрузка…' : 'Документов пока нет'}</td></tr>}
        </tbody>
      </table>

      {modalOpen && (
        <Modal width={860} onClose={() => setModalOpen(false)}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <b>{type === 'income' ? 'Оприходование товара' : 'Списание товара'}</b>
            <button style={btnGhost} onClick={() => setModalOpen(false)}>✕</button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginBottom: 10 }}>
            <label style={{ fontSize: 12 }}>
              Дата<br />
              <input type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} style={{ ...inputStyle, marginTop: 4 }} />
            </label>
            <label style={{ fontSize: 12 }}>
              Склад<br />
              <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} style={{ ...inputStyle, marginTop: 4 }}>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </label>
            <label style={{ fontSize: 12 }}>
              Комментарий (основание)<br />
              <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="например: инвентаризация, брак, поступление от…" style={{ ...inputStyle, marginTop: 4 }} />
            </label>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ ...thStyle, width: '38%' }}>Товар</th>
                <th style={{ ...thStyle, width: '12%' }}>Кол-во</th>
                <th style={{ ...thStyle, width: '16%' }}>Цена</th>
                <th style={{ ...thStyle, width: '14%' }}>Сумма</th>
                <th style={thStyle}></th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, idx) => (
                <tr key={idx}>
                  <td style={tdStyle}>
                    <div style={{ position: 'relative' }}>
                      <input
                        value={productQuery[idx] ?? l.name}
                        onChange={(e) => {
                          updateLine(idx, { productId: '', name: e.target.value });
                          searchProducts(idx, e.target.value);
                        }}
                        placeholder="Найти товар (название, артикул)…"
                        style={inputStyle}
                      />
                      {(productOptions[idx] || []).length > 0 && (
                        <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 6, zIndex: 10, maxHeight: 180, overflow: 'auto', boxShadow: 'var(--shadow)' }}>
                          {productOptions[idx].map((p) => (
                            <div key={p.id} onClick={() => pickProduct(idx, p)}
                                 style={{ padding: '6px 8px', cursor: 'pointer', fontSize: 13 }}
                                 onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-hover)')}
                                 onMouseLeave={(e) => (e.currentTarget.style.background = '')}>
                              {p.name}{p.article ? ` · ${p.article}` : ''}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </td>
                  <td style={tdStyle}>
                    <input value={l.quantity} onChange={(e) => updateLine(idx, { quantity: e.target.value })} style={inputStyle} />
                  </td>
                  <td style={tdStyle}>
                    <input value={l.price} onChange={(e) => updateLine(idx, { price: e.target.value })} style={inputStyle} placeholder="0.00" />
                  </td>
                  <td style={tdStyle}>{fmtMoney((parseFloat(l.quantity) || 0) * (parseFloat(l.price) || 0))}</td>
                  <td style={tdStyle}>
                    <button style={{ ...btnGhost, color: '#c62828' }} onClick={() => setLines((ls) => ls.filter((_, i) => i !== idx))}>✕</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ marginTop: 8 }}>
            <button style={btnGhost} onClick={() => setLines((ls) => [...ls, { productId: '', name: '', article: '', unit: 'шт', quantity: '1', price: '' }])}>+ Добавить строку</button>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 }}>
            <div style={{ fontSize: 14 }}>Итого: <b>{fmtMoney(total)} ₽</b></div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button style={btnGhost} onClick={() => setModalOpen(false)}>Отмена</button>
              <button style={btnStyle} disabled={saving} onClick={submit}>{saving ? 'Проведение…' : 'Провести документ'}</button>
            </div>
          </div>
          {error && <div style={{ color: '#c62828', fontSize: 12, marginTop: 8 }}>{error}</div>}
        </Modal>
      )}

      {docPreview && (
        <Modal width={920} onClose={closeDocPdf}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <b>{docPreview.title}</b>
            <button style={btnGhost} onClick={closeDocPdf}>✕</button>
          </div>
          <iframe
            src={docPreview.url}
            title={docPreview.title}
            style={{ width: '100%', height: '72vh', border: '1px solid var(--border-color)', borderRadius: 8, background: '#fff' }}
          />
        </Modal>
      )}

      {editingDoc && (
        <Modal width={640} onClose={() => setEditingDoc(null)}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <b>Документ №{editingDoc.number} · {editingDoc.type === 'income' ? 'Оприходование' : 'Списание'}</b>
            <button style={btnGhost} onClick={() => setEditingDoc(null)}>✕</button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <StatusChip status={editingDoc.status} />
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {editingDoc.status === 'waiting' ? 'документ зафиксирован, остатки не изменены' :
               editingDoc.status === 'accepted' ? 'проведён: товар на остатках' : 'отменён'}
            </span>
          </div>
          {editingDoc.status !== 'accepted' && (
            <button style={{ ...btnStyle, marginBottom: 10 }} disabled={statusBusy} onClick={() => changeStatus(editingDoc.id, 'accepted')}>
              ✓ Принять на склад
            </button>
          )}
          {editingDoc.status === 'accepted' && (
            <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
              <button style={btnGhost} disabled={statusBusy} onClick={() => changeStatus(editingDoc.id, 'waiting')}>Вернуть в «Ожидание»</button>
              <button style={{ ...btnGhost, color: '#c62828' }} disabled={statusBusy} onClick={() => changeStatus(editingDoc.id, 'cancelled')}>Отменить (сторно)</button>
            </div>
          )}
          {editingDoc.status === 'cancelled' && (
            <button style={btnGhost} disabled={statusBusy} onClick={() => changeStatus(editingDoc.id, 'waiting')}>Вернуть в «Ожидание»</button>
          )}
          <label style={{ fontSize: 12, display: 'block', marginBottom: 10 }}>
            Комментарий<br />
            <input value={editComment} onChange={(e) => setEditComment(e.target.value)} style={{ ...inputStyle, marginTop: 4 }} />
          </label>
          <button style={btnGhost} disabled={statusBusy || editComment === (editingDoc.comment || '')} onClick={saveComment}>Сохранить комментарий</button>
          <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 12 }}>
            <thead>
              <tr><th style={thStyle}>Товар</th><th style={thStyle}>Кол-во</th><th style={thStyle}>Цена</th></tr>
            </thead>
            <tbody>
              {(editingDoc.lines || []).map((l: any) => (
                <tr key={l.id}>
                  <td style={tdStyle}>{l.product?.name || '—'}</td>
                  <td style={tdStyle}>{l.quantity}</td>
                  <td style={tdStyle}>{l.price != null ? fmtMoney(l.price) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {error && <div style={{ color: '#c62828', fontSize: 12, marginTop: 8 }}>{error}</div>}
        </Modal>
      )}

      {supplyOpen && (
        <Modal width={980} onClose={() => setSupplyOpen(false)}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <b>Поступление по счёту{supplyFileName ? `: ${supplyFileName}` : ''}</b>
            <button style={btnGhost} onClick={() => setSupplyOpen(false)}>✕</button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginBottom: 10 }}>
            <label style={{ fontSize: 12 }}>
              Дата<br />
              <input type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} style={{ ...inputStyle, marginTop: 4 }} />
            </label>
            <label style={{ fontSize: 12 }}>
              Склад поступления<br />
              <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} style={{ ...inputStyle, marginTop: 4 }}>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </label>
            <label style={{ fontSize: 12 }}>
              Файл счёта / счёт-фактуры / накладной (XLSX, PDF)<br />
              <input
                type="file"
                accept=".xlsx,.xls,.pdf"
                disabled={supplyParsing}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) uploadSupply(f);
                  e.target.value = '';
                }}
                style={{ ...inputStyle, marginTop: 4, padding: 4 }}
              />
            </label>
          </div>

          {supplyParsing && <div style={{ fontSize: 13, color: 'var(--text-muted)', margin: '8px 0' }}>Разбор файла…</div>}

          {supplyRequisites && (
            <div style={{ border: '1px solid var(--border-color)', borderRadius: 10, padding: '10px 12px', margin: '8px 0', background: 'var(--bg-input)', fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <b>{supplyRequisites.name || supplierOrg || 'Поставщик из документа'}</b>
                {supplyContact
                  ? (supplyContact.requisitesStatus === 'updated'
                      ? <span style={{ padding: '2px 10px', borderRadius: 20, fontSize: 12, background: '#fdf3e3', color: '#b25e09' }}>Есть обновления в реквизитах организации</span>
                      : supplyContact.requisitesStatus === 'actual'
                        ? <span style={{ padding: '2px 10px', borderRadius: 20, fontSize: 12, background: '#e9f5ea', color: '#2e7d32' }}>Реквизиты организации актуальны</span>
                        : <span style={{ padding: '2px 10px', borderRadius: 20, fontSize: 12, background: '#eceff1', color: '#546e7a' }}>Организация уже в контактах</span>)
                  : <span style={{ padding: '2px 10px', borderRadius: 20, fontSize: 12, background: '#e3f2fd', color: '#1565c0' }}>Новая организация — будет создана автоматически</span>}
              </div>
              <div style={{ color: 'var(--text-secondary)', marginTop: 4, display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                {supplyRequisites.inn && <span>ИНН {supplyRequisites.inn}</span>}
                {supplyRequisites.kpp && <span>КПП {supplyRequisites.kpp}</span>}
                {supplyRequisites.ogrn && <span>ОГРН {supplyRequisites.ogrn}</span>}
                {supplyRequisites.bik && <span>БИК {supplyRequisites.bik}</span>}
                {supplyRequisites.account && <span>р/с {supplyRequisites.account}</span>}
                {supplyRequisites.corrAccount && <span>к/с {supplyRequisites.corrAccount}</span>}
                {supplyRequisites.bankName && <span>{supplyRequisites.bankName}</span>}
              </div>
            </div>
          )}

          {supplyRows.length > 0 && (
            <>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ ...thStyle, width: '26%' }}>Наименование из документа</th>
                    <th style={{ ...thStyle, width: '14%' }}>Артикул</th>
                    <th style={{ ...thStyle, width: '8%' }}>Кол-во</th>
                    <th style={{ ...thStyle, width: '10%' }}>Цена</th>
                    <th style={{ ...thStyle, width: '12%' }}>Сумма</th>
                    <th style={{ ...thStyle, width: '11%' }} title="Текущая закупочная цена товара в CRM (последний приход); красным — расхождение с ценой в документе">Закупка в CRM</th>
                    <th style={thStyle}>Товар каталога</th>
                  </tr>
                </thead>
                <tbody>
                  {supplyRows.map((r, idx) => (
                    <tr key={idx}>
                      <td style={tdStyle}>{r.name}</td>
                      <td style={tdStyle}>{r.article || ''}</td>
                      <td style={tdStyle}>
                        <input value={String(r.quantity)} onChange={(e) => updateSupplyRow(idx, { quantity: Number(e.target.value) || 0 })} style={inputStyle} />
                      </td>
                      <td style={tdStyle}>
                        <input
                          value={r.price == null ? '' : String(r.price)}
                          onChange={(e) => updateSupplyRow(idx, { price: e.target.value === '' ? null : Number(e.target.value) })}
                          style={inputStyle}
                          placeholder="0.00"
                        />
                      </td>
                      <td style={tdStyle}>
                        {fmtMoney((Number(r.quantity) || 0) * (Number(r.price) || 0))}
                        {r.vatRate != null && <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>в т.ч. НДС {r.vatRate}%</div>}
                      </td>
                      <td style={{ ...tdStyle, fontWeight: 500, color: (r.currentPurchasePrice != null && r.price != null && Math.abs(Number(r.currentPurchasePrice) - Number(r.price)) > 0.011) ? '#c62828' : undefined }} title={r.currentPurchasePrice != null && r.price != null && Math.abs(Number(r.currentPurchasePrice) - Number(r.price)) > 0.011 ? `Цена в документе ${fmtMoney(Number(r.price))} ₽ ≠ закупка в CRM ${fmtMoney(Number(r.currentPurchasePrice))} ₽` : undefined}>
                        {r.currentPurchasePrice != null ? fmtMoney(Number(r.currentPurchasePrice)) : '—'}
                      </td>
                      <td style={tdStyle}>
                        {r.productId ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span style={{ fontSize: 12, color: '#2e7d32' }}>✓ {r.productName}</span>
                            <button style={{ ...btnGhost, padding: '2px 8px', fontSize: 11 }} onClick={() => clearSupplyProduct(idx)}>сброс</button>
                          </div>
                        ) : (
                          <div style={{ position: 'relative' }}>
                            <input
                              value={supplySearch[idx] ?? ''}
                              onChange={(e) => searchSupplyProduct(idx, e.target.value)}
                              placeholder="Найти товар в каталоге…"
                              style={inputStyle}
                            />
                            {(supplyOptions[idx] || []).length > 0 && (
                              <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 6, zIndex: 10, maxHeight: 180, overflow: 'auto', boxShadow: 'var(--shadow)' }}>
                                {supplyOptions[idx].map((p) => (
                                  <div key={p.id} onClick={() => pickSupplyProduct(idx, p)}
                                       style={{ padding: '6px 8px', cursor: 'pointer', fontSize: 13 }}
                                       onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-hover)')}
                                       onMouseLeave={(e) => (e.currentTarget.style.background = '')}>
                                    {p.name}{p.article ? ` · ${p.article}` : ''}
                                  </div>
                                ))}
                              </div>
                            )}
                            <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, marginTop: 4, cursor: 'pointer', color: 'var(--text-muted)' }}>
                              <input
                                type="checkbox"
                                checked={r.isNew}
                                onChange={(e) => updateSupplyRow(idx, { isNew: e.target.checked })}
                              />
                              новый товар (создать в каталоге)
                            </label>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, flexWrap: 'wrap', gap: 8 }}>
                <div style={{ fontSize: 13 }}>
                  Итого: <b>{fmtMoney(supplyTotal)} ₽</b>
                  <span style={{ color: 'var(--text-muted)', marginLeft: 12 }}>
                    сопоставлено: {supplyRows.length - unmatchedCount - newCount}, новых: {newCount}, без совпадения: {unmatchedCount}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button style={btnGhost} onClick={() => setSupplyOpen(false)}>Отмена</button>
                  <button style={btnStyle} disabled={saving || supplyParsing || unmatchedCount > 0} onClick={submitSupply}>
                    {saving ? 'Сохранение…' : 'Зафиксировать документ'}
                  </button>
                </div>
              </div>
            </>
          )}

          {!supplyParsing && !supplyRows.length && (
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
              Загрузите файл поставщика: строки (артикул, наименование, количество, цена) будут извлечены автоматически
              и сопоставлены с каталогом. Несопоставленные позиции можно выбрать вручную или создать новым товаром.
            </div>
          )}
          {error && <div style={{ color: '#c62828', fontSize: 12, marginTop: 8 }}>{error}</div>}
        </Modal>
      )}
    </div>
  );
}
