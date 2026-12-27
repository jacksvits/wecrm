// Модальное окно «Инвентаризация» по Excel-файлу:
// загрузка документа → поиск по штрихкоду / артикулу / названию → сравнение остатков
// выбранного склада с количеством из документа → выравнивание остатков и создание новых позиций.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api/client';

interface ColumnMap { name: number; article: number; barcode: number; qty: number; price: number; unit: number }

interface FlatRow {
  rowNumber: number;
  name: string;
  article: string;
  barcode: string;
  quantity: number;
  unit: string;
  price: number | null;
}

interface BriefProduct { id: string; name: string; article: string | null; sku: string | null }

interface MatchItem {
  key: string;
  productId: string | null;
  productName: string | null;
  article: string | null;
  sku: string | null;
  barcode: string | null;
  unit: string;
  matchBy: 'manual' | 'barcode' | 'article' | 'name' | 'name_partial' | 'none';
  stockQty: number;
  docQty: number;
  diff: number;
  price: number | null;
  rowNumbers: number[];
  alternatives: BriefProduct[];
}

interface UnmatchedRow {
  key: string;
  name: string;
  article: string;
  barcode: string;
  unit: string;
  quantity: number | string;
  price: number | null;
  createNew: boolean;
  rowNumbers: number[];
  suggestions: BriefProduct[];
}

interface ApplyResult {
  createdProducts: number;
  createdNames: string[];
  adjustedPositions: number;
  unchangedPositions: number;
  documents: { id: string; number: number; type: string; status: string; linesCount: number }[];
}

interface Props {
  open: boolean;
  initialWarehouseId?: string;
  onClose: () => void;
  onApplied: (result: ApplyResult) => void;
  onPreviewDoc: (doc: { id: string; number: number; type: string }) => void;
}

const inputStyle: React.CSSProperties = { padding: '6px 8px', border: '1px solid var(--border-color)', borderRadius: 6, fontSize: 13, width: '100%', background: 'var(--bg-input)', color: 'var(--text-primary)', boxSizing: 'border-box' };
const thStyle: React.CSSProperties = { textAlign: 'left', padding: '6px 8px', fontSize: 12, color: 'var(--text-muted)', borderBottom: '1px solid var(--border-color)', whiteSpace: 'nowrap' };
const tdStyle: React.CSSProperties = { padding: '6px 8px', fontSize: 13, borderBottom: '1px solid var(--border-color)', verticalAlign: 'top' };
const btnStyle: React.CSSProperties = { padding: '6px 14px', borderRadius: 6, border: 'none', background: 'var(--accent-color)', color: '#fff', cursor: 'pointer', fontSize: 13 };
const btnGhost: React.CSSProperties = { padding: '6px 12px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', cursor: 'pointer', fontSize: 13 };

const modalOverlay: React.CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(0, 0, 0, 0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: 20 };
const modalCard: React.CSSProperties = { background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 16, boxShadow: 'var(--shadow)', color: 'var(--text-primary)', padding: 16, maxHeight: '92vh', overflow: 'auto' };

const MATCH_LABELS: Record<string, { label: string; color: string }> = {
  barcode: { label: 'штрихкод', color: '#2e7d32' },
  article: { label: 'артикул', color: '#1565c0' },
  name: { label: 'название', color: '#5e35b1' },
  name_partial: { label: 'по названию (частично)', color: '#b25e09' },
  manual: { label: 'выбрано вручную', color: '#455a64' },
};

const roundQty = (n: number) => Math.round((Number(n) || 0) * 10000) / 10000;
const fmtNum = (n: number) => Number(n || 0).toLocaleString('ru-RU', { maximumFractionDigits: 4 });

export default function InventoryCountModal({ open, initialWarehouseId, onClose, onApplied, onPreviewDoc }: Props) {
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [warehouseId, setWarehouseId] = useState('');
  const [docDate, setDocDate] = useState(() => new Date().toISOString().slice(0, 10));

  const [file, setFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState('');
  const [flatRows, setFlatRows] = useState<FlatRow[]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [colDraft, setColDraft] = useState<ColumnMap>({ name: -1, article: -1, barcode: -1, qty: -1, price: -1, unit: -1 });
  const [headerRow, setHeaderRow] = useState(0);
  const [headerDraft, setHeaderDraft] = useState(0);
  const [sheetName, setSheetName] = useState('');
  const [needsMapping, setNeedsMapping] = useState(false);
  const [showMapping, setShowMapping] = useState(false);

  const [items, setItems] = useState<MatchItem[]>([]);
  const [unmatched, setUnmatched] = useState<UnmatchedRow[]>([]);
  const [manualLinks, setManualLinks] = useState<Record<number, string | null>>({});
  const [qtyEdits, setQtyEdits] = useState<Record<string, string>>({});
  const [excludedIds, setExcludedIds] = useState<Record<string, boolean>>({});
  const [comment, setComment] = useState('');

  const [filter, setFilter] = useState<'all' | 'diff' | 'same' | 'unmatched'>('all');
  const [query, setQuery] = useState('');
  const [editRowKey, setEditRowKey] = useState<string | null>(null); // productId или 'u:' + key
  const [productSearch, setProductSearch] = useState('');
  const [productOptions, setProductOptions] = useState<BriefProduct[]>([]);

  const [busy, setBusy] = useState<'parse' | 'match' | 'apply' | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState<ApplyResult | null>(null);

  const seqRef = useRef(0);
  const activeWarehouses = useMemo(() => warehouses.filter((w) => w.isActive !== false), [warehouses]);
  const selectedWarehouse = useMemo(() => activeWarehouses.find((w) => w.id === warehouseId), [activeWarehouses, warehouseId]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setBusy(null);
    setError('');
    setDone(null);
    setFile(null);
    setFileName('');
    setFlatRows([]);
    setItems([]);
    setUnmatched([]);
    setHeaders([]);
    setNeedsMapping(false);
    setShowMapping(false);
    setManualLinks({});
    setQtyEdits({});
    setExcludedIds({});
    setComment('');
    setFilter('all');
    setQuery('');
    setEditRowKey(null);
    setDocDate(new Date().toISOString().slice(0, 10));
    setWarehouseId(initialWarehouseId || '');
    api.products.warehouses.list().then((list: any[]) => {
      if (!alive) return;
      setWarehouses(list || []);
      const active = (list || []).filter((w) => w.isActive !== false);
      setWarehouseId((prev) => {
        if (prev && active.some((w) => w.id === prev)) return prev;
        if (initialWarehouseId && active.some((w) => w.id === initialWarehouseId)) return initialWarehouseId;
        return active[0]?.id || '';
      });
    }).catch((e: any) => { if (alive) setError(e?.message || 'Не удалось загрузить склады'); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const runMatch = async (rows: FlatRow[], wid: string, links?: Record<number, string | null>) => {
    const seq = ++seqRef.current;
    setBusy('match');
    setError('');
    try {
      const useLinks = links ?? manualLinks;
      const payloadRows = rows.map((r) => ({
        ...r,
        productId: Object.prototype.hasOwnProperty.call(useLinks, r.rowNumber) ? useLinks[r.rowNumber] : undefined,
      }));
      const res = await api.stockDocs.matchInventory({ warehouseId: wid, rows: payloadRows });
      if (seq !== seqRef.current) return;
      setItems(res.items || []);
      const nextUnmatched: UnmatchedRow[] = (res.unmatched || []).map((u: any) => ({
        key: u.key,
        name: u.name,
        article: u.article || '',
        barcode: u.barcode || '',
        unit: u.unit || 'шт',
        quantity: u.quantity,
        price: u.price ?? null,
        createNew: true,
        rowNumbers: u.rowNumbers || [],
        suggestions: u.suggestions || [],
      }));
      setUnmatched((prev) => {
        const prevByKey = new Map(prev.map((u) => [u.key, u]));
        return nextUnmatched.map((u) => {
          const old = prevByKey.get(u.key);
          return old ? { ...u, name: old.name, quantity: old.quantity, unit: old.unit, price: old.price, createNew: old.createNew } : u;
        });
      });
    } catch (e: any) {
      if (seq === seqRef.current) setError(e?.message || 'Ошибка сопоставления позиций');
    } finally {
      if (seq === seqRef.current) setBusy(null);
    }
  };

  const applyParsed = (res: any, f: File, currentWarehouseId: string) => {
    setFileName(res.fileName || f.name);
    setHeaders(res.headers || []);
    setColDraft(res.columnMap);
    setHeaderRow(res.headerRow || 0);
    setHeaderDraft(res.headerRow || 0);
    setSheetName(res.sheetName || '');
    setNeedsMapping(!!res.needsMapping);
    setShowMapping(!!res.needsMapping);
    const rows: FlatRow[] = (res.rows || []).map((r: any, idx: number) => ({
      rowNumber: Number(r.rowNumber) || idx + 1,
      name: r.name || '',
      article: r.article || '',
      barcode: r.barcode || '',
      quantity: Number(r.quantity) || 0,
      unit: r.unit || '',
      price: r.price != null ? Number(r.price) : null,
    }));
    setFlatRows(rows);
    setManualLinks({});
    setQtyEdits({});
    setExcludedIds({});
    setDone(null);
    setEditRowKey(null);
    if (rows.length) runMatch(rows, currentWarehouseId, {});
    else {
      setItems([]);
      setUnmatched([]);
      if (!res.needsMapping) setError('В файле не найдены строки с товарами и количеством');
    }
  };

  const handleFile = async (f: File) => {
    if (!warehouseId) { setError('Подождите загрузки списка складов или выберите склад'); return; }
    setFile(f);
    setError('');
    setBusy('parse');
    try {
      const res = await api.stockDocs.parseInventory(f);
      if (res.needsMapping) {
        setFileName(res.fileName || f.name);
        setHeaders(res.headers || []);
        setColDraft(res.columnMap);
        setHeaderRow(res.headerRow || 0);
        setHeaderDraft(res.headerRow || 0);
        setSheetName(res.sheetName || '');
        setNeedsMapping(true);
        setShowMapping(true);
        setFlatRows([]);
        setItems([]);
        setUnmatched([]);
        setBusy(null);
        setError('Заголовки не распознаны автоматически. Выберите столбцы вручную и нажмите «Применить столбцы».');
        return;
      }
      applyParsed(res, f, warehouseId);
    } catch (e: any) {
      setError(e?.message || 'Не удалось разобрать файл Excel');
      setBusy(null);
    }
  };

  const applyManualMapping = async () => {
    if (!file) return;
    setError('');
    setBusy('parse');
    try {
      const res = await api.stockDocs.parseInventory(file, { map: colDraft as unknown as Record<string, number>, headerRow: headerDraft, sheetName });
      if (res.needsMapping) {
        setError('Укажите столбец «Количество» и хотя бы один из столбцов: «Название», «Артикул» или «Штрихкод»');
        setBusy(null);
        return;
      }
      applyParsed(res, file, warehouseId);
    } catch (e: any) {
      setError(e?.message || 'Ошибка разбора с выбранными столбцами');
      setBusy(null);
    }
  };

  const changeWarehouse = (wid: string) => {
    setWarehouseId(wid);
    if (flatRows.length && !needsMapping) runMatch(flatRows, wid);
  };

  const searchProducts = async (q: string) => {
    setProductSearch(q);
    if (q.trim().length < 2) { setProductOptions([]); return; }
    try {
      const div = selectedWarehouse?.division === 'production' ? 'production' : 'sale';
      const found: any[] = await api.products.list({ q, division: div });
      setProductOptions((found || []).slice(0, 10).map((p) => ({ id: p.id, name: p.name, article: p.article || null, sku: p.sku || null })));
    } catch {
      setProductOptions([]);
    }
  };

  // Привязка строк (по номерам строк Excel) к конкретному товару каталога или сброс связи
  const linkRows = (rowNumbers: number[], productId: string | null) => {
    const next = { ...manualLinks };
    for (const rn of rowNumbers) next[rn] = productId;
    setManualLinks(next);
    setEditRowKey(null);
    setProductSearch('');
    setProductOptions([]);
    if (flatRows.length) runMatch(flatRows, warehouseId, next);
  };

  const effectiveDocQty = (it: MatchItem) => {
    const raw = qtyEdits[it.key];
    if (raw === undefined) return it.docQty;
    const n = Number(String(raw).replace(',', '.'));
    return Number.isFinite(n) && n >= 0 ? roundQty(n) : 0;
  };
  const effectiveDiff = (it: MatchItem) => roundQty(effectiveDocQty(it) - it.stockQty);

  const stats = useMemo(() => {
    const activeItems = items.filter((it) => !excludedIds[it.key]);
    const createNewCount = unmatched.filter((u) => u.createNew).length;
    let incomeCount = 0;
    let outcomeCount = 0;
    for (const it of activeItems) {
      const d = effectiveDiff(it);
      if (d > 0) incomeCount++;
      else if (d < 0) outcomeCount++;
    }
    return {
      activeItems: activeItems.length,
      createNewCount,
      incomeCount,
      outcomeCount,
      skippedUnmatched: unmatched.length - createNewCount,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, excludedIds, unmatched, qtyEdits]);

  const visibleItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      const d = effectiveDiff(it);
      if (filter === 'diff' && Math.abs(d) <= 0.0001) return false;
      if (filter === 'same' && Math.abs(d) > 0.0001) return false;
      if (filter === 'unmatched') return false;
      if (q && ![it.productName, it.article, it.sku, it.barcode].some((v) => String(v || '').toLowerCase().includes(q))) return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, filter, query, qtyEdits]);

  const visibleUnmatched = useMemo(() => {
    if (filter === 'diff' || filter === 'same') return [];
    const q = query.trim().toLowerCase();
    return unmatched.filter((u) => !q || [u.name, u.article, u.barcode].some((v) => v.toLowerCase().includes(q)));
  }, [unmatched, filter, query]);

  const submit = async () => {
    setError('');
    if (!warehouseId) { setError('Выберите склад'); return; }
    const selectedItems = items.filter((it) => !excludedIds[it.key]);
    const newItems = unmatched.filter((u) => u.createNew);
    if (!selectedItems.length && !newItems.length) {
      setError('Нет позиций для проведения: выберите сопоставленные товары или отметьте новые для создания');
      return;
    }
    for (const u of newItems) {
      if (!u.name.trim()) { setError('У новой позиции не заполнено название'); return; }
      const qn = Number(String(u.quantity).replace(',', '.'));
      if (!Number.isFinite(qn) || qn < 0) { setError(`Некорректное количество у позиции «${u.name}»`); return; }
    }
    setBusy('apply');
    try {
      const payloadItems = [
        ...selectedItems.map((it) => ({
          productId: it.productId,
          name: it.productName || '',
          article: it.sku || it.article || '',
          barcode: it.barcode || '',
          unit: it.unit || 'шт',
          quantity: effectiveDocQty(it),
          price: it.price,
          createNew: false,
        })),
        ...newItems.map((u) => ({
          productId: null,
          name: u.name.trim(),
          article: u.article.trim(),
          barcode: u.barcode.trim(),
          unit: u.unit || 'шт',
          quantity: roundQty(Number(String(u.quantity).replace(',', '.'))),
          price: u.price != null && String(u.price) !== '' && Number.isFinite(Number(u.price)) ? Number(u.price) : null,
          createNew: true,
        })),
      ];
      const res: ApplyResult = await api.stockDocs.applyInventory({
        warehouseId,
        date: docDate,
        fileName,
        comment: comment.trim() || undefined,
        items: payloadItems,
      });
      setDone(res);
      onApplied(res);
    } catch (e: any) {
      setError(e?.message || 'Ошибка проведения инвентаризации');
    } finally {
      setBusy(null);
    }
  };

  if (!open) return null;

  const segBtn = (active: boolean): React.CSSProperties => ({
    padding: '5px 12px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 12,
    fontWeight: active ? 500 : 400, background: active ? 'var(--bg-card)' : 'transparent',
    color: active ? 'var(--text-primary)' : 'var(--text-muted)', boxShadow: active ? '0 1px 3px rgba(0,0,0,0.12)' : 'none',
  });
  const colSelect = (key: keyof ColumnMap) => (
    <select value={colDraft[key]} onChange={(e) => setColDraft((s) => ({ ...s, [key]: Number(e.target.value) }))} style={{ ...inputStyle, width: 'auto', minWidth: 130 }}>
      <option value={-1}>— нет —</option>
      {headers.map((h, idx) => <option key={idx} value={idx}>{h}</option>)}
    </select>
  );

  return createPortal(
    <div style={modalOverlay} onClick={busy === 'apply' ? undefined : onClose}>
      <div style={{ ...modalCard, width: 1240, maxWidth: '97vw' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8 }}>
          <b style={{ fontSize: 15 }}>Инвентаризация по Excel-документу{fileName && !done ? `: ${fileName}` : ''}</b>
          <button style={btnGhost} onClick={onClose} disabled={busy === 'apply'}>✕</button>
        </div>

        {done ? (
          <div>
            <div style={{ border: '1px solid #b7dfb9', background: '#e9f5ea', color: '#1b5e20', borderRadius: 10, padding: '12px 14px', fontSize: 14, marginBottom: 12 }}>
              <b>Инвентаризация проведена</b>
              <div style={{ marginTop: 4 }}>
                Выровнено остатков: <b>{done.adjustedPositions}</b>
                {done.unchangedPositions > 0 && <> · уже совпадали: <b>{done.unchangedPositions}</b></>}
                {' '}· создано новых позиций: <b>{done.createdProducts}</b>
              </div>
            </div>

            {done.documents.length > 0 ? (
              <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 6 }}>Созданные складские документы (проведены):</div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  {done.documents.map((d) => (
                    <div key={d.id} style={{ border: '1px solid var(--border-color)', borderRadius: 10, padding: '10px 12px', minWidth: 230, background: 'var(--bg-input)' }}>
                      <div style={{ fontWeight: 500 }}>{d.type === 'income' ? 'Оприходование' : 'Списание'} №{d.number}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', margin: '4px 0 8px' }}>Позиций: {d.linesCount} · остатки обновлены</div>
                      <button style={{ ...btnGhost, padding: '4px 10px', fontSize: 12 }} onClick={() => onPreviewDoc(d)}>
                        {d.type === 'income' ? 'Счёт-фактура / PDF' : 'Акт списания (PDF)'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 12 }}>
                Все остатки сопоставленных позиций уже совпадали с документом — корректировочные движения не потребовались.
              </div>
            )}

            {done.createdNames.length > 0 && (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 14 }}>
                Новые карточки в каталоге: {done.createdNames.join(', ')}{done.createdProducts > done.createdNames.length ? ` и ещё ${done.createdProducts - done.createdNames.length}` : ''}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button style={btnStyle} onClick={onClose}>Готово</button>
            </div>
          </div>
        ) : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10, marginBottom: 10 }}>
              <label style={{ fontSize: 12 }}>
                Склад для сравнения остатков<br />
                <select value={warehouseId} onChange={(e) => changeWarehouse(e.target.value)} disabled={busy === 'apply'} style={{ ...inputStyle, marginTop: 4 }}>
                  {activeWarehouses.length === 0 && <option value="">Нет складов</option>}
                  {activeWarehouses.map((w) => (
                    <option key={w.id} value={w.id}>{w.name}{w.division === 'production' ? ' (Производство)' : ''}</option>
                  ))}
                </select>
              </label>
              <label style={{ fontSize: 12 }}>
                Дата документа<br />
                <input type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} style={{ ...inputStyle, marginTop: 4 }} />
              </label>
              <label style={{ fontSize: 12 }}>
                Файл Excel (.xlsx, .xls, .csv)<br />
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  disabled={busy !== null || !warehouseId}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFile(f);
                    e.target.value = '';
                  }}
                  style={{ ...inputStyle, marginTop: 4, padding: 4 }}
                />
              </label>
            </div>

            {headers.length > 0 && file && (
              <div style={{ marginBottom: 10 }}>
                {!showMapping && !needsMapping && (
                  <button style={{ ...btnGhost, padding: '3px 10px', fontSize: 12, color: 'var(--text-muted)' }} onClick={() => setShowMapping(true)}>
                    Столбцы файла: распознаны автоматически (изменить)
                  </button>
                )}
                {showMapping && (
                  <div style={{ border: '1px solid var(--border-color)', borderRadius: 10, padding: 10, background: 'var(--bg-input)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <b style={{ fontSize: 12 }}>Соответствие столбцов листа «{sheetName}»</b>
                      {!needsMapping && <button style={{ ...btnGhost, padding: '2px 8px', fontSize: 11 }} onClick={() => setShowMapping(false)}>Скрыть</button>}
                    </div>
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', fontSize: 11 }}>
                      <label>Название<br />{colSelect('name')}</label>
                      <label>Артикул<br />{colSelect('article')}</label>
                      <label>Штрихкод<br />{colSelect('barcode')}</label>
                      <label><b>Количество *</b><br />{colSelect('qty')}</label>
                      <label>Цена (необязательно)<br />{colSelect('price')}</label>
                      <label>Ед. изм.<br />{colSelect('unit')}</label>
                      <label>Строка заголовков (№ в Excel)<br />
                        <input type="number" min={1} value={headerDraft + 1} onChange={(e) => setHeaderDraft(Math.max(0, (Number(e.target.value) || 1) - 1))} style={{ ...inputStyle, width: 90 }} />
                      </label>
                      <button style={{ ...btnStyle, padding: '6px 12px' }} disabled={busy !== null} onClick={applyManualMapping}>
                        Применить столбцы
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {busy === 'parse' && <div style={{ fontSize: 13, color: 'var(--text-muted)', margin: '8px 0' }}>Чтение и разбор файла Excel…</div>}
            {busy === 'match' && <div style={{ fontSize: 13, color: 'var(--text-muted)', margin: '8px 0' }}>Поиск товаров в каталоге и расчёт остатков склада…</div>}
            {error && <div style={{ color: '#c62828', fontSize: 12, margin: '6px 0', background: '#fdecea', border: '1px solid #f5c2c0', borderRadius: 8, padding: '8px 10px' }}>{error}</div>}

            {flatRows.length > 0 && !needsMapping && (
              <>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '10px 0' }}>
                  <div style={{ display: 'inline-flex', background: 'var(--bg-hover)', borderRadius: 10, padding: 3, gap: 2, flexWrap: 'wrap' }}>
                    <button style={segBtn(filter === 'all')} onClick={() => setFilter('all')}>Все ({items.length + unmatched.length})</button>
                    <button style={segBtn(filter === 'diff')} onClick={() => setFilter('diff')}>С расхождением ({items.filter((it) => Math.abs(effectiveDiff(it)) > 0.0001).length})</button>
                    <button style={segBtn(filter === 'same')} onClick={() => setFilter('same')}>Совпадают ({items.filter((it) => Math.abs(effectiveDiff(it)) <= 0.0001).length})</button>
                    <button style={segBtn(filter === 'unmatched')} onClick={() => setFilter('unmatched')}>Не найдено ({unmatched.length})</button>
                  </div>
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Фильтр: название, артикул, штрихкод…" style={{ ...inputStyle, width: 260 }} />
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Разница = количество из Excel − остаток на складе</span>
                </div>

                {filter !== 'unmatched' && (
                  <div style={{ border: '1px solid var(--border-color)', borderRadius: 10, overflow: 'hidden', marginBottom: 12 }}>
                    <div style={{ padding: '8px 10px', background: 'var(--bg-hover)', fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                      <b>Найденные товары ({visibleItems.length}{visibleItems.length !== items.length ? ` из ${items.length}` : ''})</b>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Остаток на выбранном складе будет приведён к количеству из документа</span>
                    </div>
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 900 }}>
                        <thead>
                          <tr>
                            <th style={{ ...thStyle, width: 30 }}>
                              <input
                                type="checkbox"
                                title="Выбрать/снять видимые"
                                checked={visibleItems.length > 0 && visibleItems.every((it) => !excludedIds[it.key])}
                                onChange={(e) => {
                                  const next = { ...excludedIds };
                                  for (const it of visibleItems) next[it.key] = !e.target.checked;
                                  setExcludedIds(next);
                                }}
                              />
                            </th>
                            <th style={thStyle}>Товар в каталоге</th>
                            <th style={{ ...thStyle, textAlign: 'right' }}>Остаток на складе</th>
                            <th style={{ ...thStyle, textAlign: 'right' }}>По документу</th>
                            <th style={{ ...thStyle, textAlign: 'right' }}>Разница</th>
                            <th style={thStyle}>Сопоставление</th>
                            <th style={thStyle}></th>
                          </tr>
                        </thead>
                        <tbody>
                          {visibleItems.map((it) => {
                            const diff = effectiveDiff(it);
                            const meta = MATCH_LABELS[it.matchBy] || MATCH_LABELS.name;
                            return (
                              <Fragment key={it.key}>
                                <tr style={{ opacity: excludedIds[it.key] ? 0.45 : 1 }}>
                                  <td style={tdStyle}>
                                    <input type="checkbox" checked={!excludedIds[it.key]} onChange={(e) => setExcludedIds((s) => ({ ...s, [it.key]: !e.target.checked }))} />
                                  </td>
                                  <td style={tdStyle}>
                                    <div style={{ fontWeight: 500 }}>{it.productName}</div>
                                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                      {it.article ? `Арт. ${it.article}` : ''}{it.sku && it.sku !== it.article ? ` · ${it.sku}` : ''}{it.barcode ? ` · ШК ${it.barcode}` : ''}
                                    </div>
                                  </td>
                                  <td style={{ ...tdStyle, textAlign: 'right', whiteSpace: 'nowrap' }}>{fmtNum(it.stockQty)} {it.unit}</td>
                                  <td style={{ ...tdStyle, textAlign: 'right' }}>
                                    <input
                                      value={qtyEdits[it.key] ?? String(it.docQty)}
                                      onChange={(e) => setQtyEdits((s) => ({ ...s, [it.key]: e.target.value }))}
                                      style={{ ...inputStyle, width: 90, textAlign: 'right', padding: '4px 6px' }}
                                      inputMode="decimal"
                                    />
                                  </td>
                                  <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap', color: Math.abs(diff) <= 0.0001 ? 'var(--text-muted)' : diff > 0 ? '#2e7d32' : '#c62828' }}>
                                    {Math.abs(diff) <= 0.0001 ? '0' : `${diff > 0 ? '+' : ''}${fmtNum(diff)}`}
                                  </td>
                                  <td style={tdStyle}>
                                    <span style={{ fontSize: 11, color: meta.color }}>{meta.label}</span>
                                    <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>стр. {it.rowNumbers.slice(0, 5).join(', ')}{it.rowNumbers.length > 5 ? '…' : ''}</div>
                                  </td>
                                  <td style={tdStyle}>
                                    <button style={{ ...btnGhost, padding: '2px 8px', fontSize: 11 }} onClick={() => { setEditRowKey(editRowKey === it.key ? null : it.key); setProductSearch(''); setProductOptions([]); }}>
                                      {editRowKey === it.key ? 'Скрыть' : 'Заменить'}
                                    </button>
                                  </td>
                                </tr>
                                {editRowKey === it.key && (
                                  <tr key={`${it.key}-edit`}>
                                    <td colSpan={7} style={{ ...tdStyle, background: 'var(--bg-input)' }}>
                                      {it.alternatives.length > 0 && (
                                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6, fontSize: 12, alignItems: 'center' }}>
                                          <span style={{ color: 'var(--text-muted)' }}>Варианты:</span>
                                          {it.alternatives.map((alt) => (
                                            <button key={alt.id} style={{ ...btnGhost, padding: '2px 8px', fontSize: 11 }} onClick={() => linkRows(it.rowNumbers, alt.id)}>{alt.name}{alt.sku ? ` (${alt.sku})` : ''}</button>
                                          ))}
                                        </div>
                                      )}
                                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                                        <input value={productSearch} onChange={(e) => searchProducts(e.target.value)} placeholder="Найти другой товар в каталоге (название, артикул)…" style={{ ...inputStyle, maxWidth: 340 }} />
                                        <button style={{ ...btnGhost, padding: '4px 10px', fontSize: 12 }} onClick={() => linkRows(it.rowNumbers, null)}>Сбросить в «не найденные»</button>
                                      </div>
                                      {productOptions.length > 0 && (
                                        <div style={{ marginTop: 6, border: '1px solid var(--border-color)', borderRadius: 8, background: 'var(--bg-card)', overflow: 'hidden' }}>
                                          {productOptions.map((p) => (
                                            <div key={p.id} onClick={() => linkRows(it.rowNumbers, p.id)} style={{ padding: '6px 10px', cursor: 'pointer', fontSize: 12, borderBottom: '1px solid var(--border-color)' }}>
                                              <b>{p.name}</b> {p.article ? <span style={{ color: 'var(--text-muted)' }}>· {p.article}</span> : null}{p.sku ? <span style={{ color: 'var(--text-muted)' }}> · {p.sku}</span> : null}
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                )}
                              </Fragment>
                            );
                          })}
                          {!visibleItems.length && (
                            <tr><td style={tdStyle} colSpan={7}>{items.length ? 'Нет позиций по текущему фильтру' : 'Сопоставленных позиций нет'}</td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {filter !== 'diff' && filter !== 'same' && unmatched.length > 0 && (
                  <div style={{ border: '1px solid #f0c36d', borderRadius: 10, overflow: 'hidden', marginBottom: 10 }}>
                    <div style={{ padding: '8px 10px', background: '#fff8e6', color: '#7a4b00', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
                      <b>Не найдены в каталоге ({visibleUnmatched.length}{visibleUnmatched.length !== unmatched.length ? ` из ${unmatched.length}` : ''})</b>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12 }}>
                        <button style={{ ...btnGhost, padding: '3px 10px', fontSize: 12 }} onClick={() => setUnmatched((s) => s.map((u) => ({ ...u, createNew: true })))}>Создать все</button>
                        <button style={{ ...btnGhost, padding: '3px 10px', fontSize: 12 }} onClick={() => setUnmatched((s) => s.map((u) => ({ ...u, createNew: false })))}>Снять все</button>
                      </div>
                    </div>
                    <div style={{ padding: '6px 10px', fontSize: 12, color: 'var(--text-muted)', background: 'var(--bg-card)' }}>
                      Отмеченные позиции с галочкой «Создать» будут добавлены в номенклатуру с указанным остатком на склад «{selectedWarehouse?.name || ''}». Либо привяжите строку к уже существующему товару — тогда он попадёт в сопоставленные.
                    </div>
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 900 }}>
                        <thead>
                          <tr>
                            <th style={{ ...thStyle, textAlign: 'center' }}>Создать</th>
                            <th style={thStyle}>Название для новой позиции</th>
                            <th style={thStyle}>Артикул / штрихкод из файла</th>
                            <th style={{ ...thStyle, textAlign: 'right' }}>Кол-во</th>
                            <th style={thStyle}>Ед.</th>
                            <th style={{ ...thStyle, textAlign: 'right' }}>Цена</th>
                            <th style={thStyle}>Привязать к существующему</th>
                          </tr>
                        </thead>
                        <tbody>
                          {visibleUnmatched.map((u) => (
                            <Fragment key={u.key}>
                              <tr>
                                <td style={{ ...tdStyle, textAlign: 'center' }}>
                                  <input type="checkbox" checked={u.createNew} onChange={(e) => setUnmatched((s) => s.map((x) => x.key === u.key ? { ...x, createNew: e.target.checked } : x))} />
                                </td>
                                <td style={tdStyle}>
                                  <input value={u.name} onChange={(e) => setUnmatched((s) => s.map((x) => x.key === u.key ? { ...x, name: e.target.value } : x))} style={{ ...inputStyle, minWidth: 200 }} />
                                  <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>Строки Excel: {u.rowNumbers.slice(0, 6).join(', ')}</div>
                                </td>
                                <td style={{ ...tdStyle, fontSize: 12, color: 'var(--text-muted)' }}>
                                  {u.article && <div>Арт: {u.article}</div>}
                                  {u.barcode && <div>ШК: {u.barcode}</div>}
                                </td>
                                <td style={tdStyle}>
                                  <input value={String(u.quantity)} onChange={(e) => setUnmatched((s) => s.map((x) => x.key === u.key ? { ...x, quantity: e.target.value } : x))} style={{ ...inputStyle, width: 80, textAlign: 'right' }} inputMode="decimal" />
                                </td>
                                <td style={tdStyle}>
                                  <input value={u.unit} onChange={(e) => setUnmatched((s) => s.map((x) => x.key === u.key ? { ...x, unit: e.target.value } : x))} style={{ ...inputStyle, width: 52, padding: '6px 4px' }} />
                                </td>
                                <td style={tdStyle}>
                                  <input value={u.price == null ? '' : String(u.price)} placeholder="—" onChange={(e) => { const v = e.target.value; setUnmatched((s) => s.map((x) => x.key === u.key ? { ...x, price: v === '' ? null : (Number(v.replace(',', '.')) || 0) } : x)); }} style={{ ...inputStyle, width: 84, textAlign: 'right' }} />
                                </td>
                                <td style={tdStyle}>
                                  <button style={{ ...btnGhost, padding: '4px 10px', fontSize: 12 }} onClick={() => { const k = `u:${u.key}`; setEditRowKey(editRowKey === k ? null : k); setProductSearch(u.name); setProductOptions([]); if (u.name.trim().length >= 2) searchProducts(u.name); }}>
                                    Найти в каталоге…
                                  </button>
                                </td>
                              </tr>
                              {editRowKey === `u:${u.key}` && (
                                <tr key={`${u.key}-link`}>
                                  <td colSpan={7} style={{ ...tdStyle, background: 'var(--bg-input)' }}>
                                    <input value={productSearch} onChange={(e) => searchProducts(e.target.value)} placeholder="Название, артикул…" style={{ ...inputStyle, maxWidth: 340 }} />
                                    {(productOptions.length > 0 || u.suggestions.length > 0) && (
                                      <div style={{ marginTop: 6, border: '1px solid var(--border-color)', borderRadius: 8, background: 'var(--bg-card)', overflow: 'hidden' }}>
                                        {(productOptions.length ? productOptions : u.suggestions).map((p) => (
                                          <div key={p.id} onClick={() => linkRows(u.rowNumbers, p.id)} style={{ padding: '6px 10px', cursor: 'pointer', fontSize: 12, borderBottom: '1px solid var(--border-color)' }}>
                                            <b>{p.name}</b> {p.article ? <span style={{ color: 'var(--text-muted)' }}>· {p.article}</span> : null}{p.sku ? <span style={{ color: 'var(--text-muted)' }}> · {p.sku}</span> : null}
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border-color)' }}>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', flex: 1, minWidth: 260 }}>
                    <div>
                      К проведению: сопоставлено <b>{stats.activeItems}</b> поз. (оприходование: <b style={{ color: '#2e7d32' }}>{stats.incomeCount}</b>, списание: <b style={{ color: '#c62828' }}>{stats.outcomeCount}</b>) · к созданию новых: <b>{stats.createNewCount}</b>
                    </div>
                    {stats.skippedUnmatched > 0 && (
                      <div style={{ color: '#b25e09', marginTop: 2 }}>Будут пропущены без изменений {stats.skippedUnmatched} ненайденных строк (снята галочка «Создать»).</div>
                    )}
                    <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Комментарий к документам (необязательно)" style={{ ...inputStyle, marginTop: 6, maxWidth: 360 }} />
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button style={btnGhost} onClick={onClose} disabled={busy === 'apply'}>Отмена</button>
                    <button style={{ ...btnStyle, opacity: busy !== null ? 0.65 : 1 }} disabled={busy !== null} onClick={submit}>
                      {busy === 'apply' ? 'Проведение…' : 'Провести инвентаризацию'}
                    </button>
                  </div>
                </div>
              </>
            )}

            {flatRows.length === 0 && !busy && !needsMapping && (
              <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: '18px 12px', textAlign: 'center', border: '1px dashed var(--border-color)', borderRadius: 10, marginTop: 10 }}>
                Загрузите Excel-документ с перечнем товаров. Система ищет позиции по <b>штрихкоду</b>, затем по <b>артикулу / SKU</b> и по <b>названию</b>,
                показывает остаток на выбранном складе, количество из документа и разницу. Сопоставленные позиции выравниваются до количества из файла,
                ненайденные можно создать новыми позициями сразу с их остатком.
              </div>
            )}
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
