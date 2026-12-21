// Складские документы (оприходование / списание) на странице инвентаризации.
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';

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

const inputStyle: React.CSSProperties = { padding: '6px 8px', border: '1px solid var(--border)', borderRadius: 4, fontSize: 13, width: '100%' };
const thStyle: React.CSSProperties = { textAlign: 'left', padding: '6px 8px', fontSize: 12, color: 'var(--text-muted)', borderBottom: '1px solid var(--border)' };
const tdStyle: React.CSSProperties = { padding: '6px 8px', fontSize: 13, borderBottom: '1px solid var(--border)' };
const btnStyle: React.CSSProperties = { padding: '6px 12px', borderRadius: 4, border: 'none', background: 'var(--accent)', color: '#fff', cursor: 'pointer', fontSize: 13 };
const btnGhost: React.CSSProperties = { padding: '6px 12px', borderRadius: 4, border: '1px solid var(--border)', background: 'transparent', cursor: 'pointer', fontSize: 13 };

export default function StockDocuments() {
  const [docs, setDocs] = useState<any[]>([]);
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [type, setType] = useState<'income' | 'outcome'>('income');
  const [warehouseId, setWarehouseId] = useState('');
  const [docDate, setDocDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [comment, setComment] = useState('');
  const [lines, setLines] = useState<StockDocLineDraft[]>([]);
  const [productQuery, setProductQuery] = useState<Record<number, string>>({});
  const [productOptions, setProductOptions] = useState<Record<number, ProductOption[]>>({});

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
      const found: any[] = await api.products.list(`q=${encodeURIComponent(q)}`);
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

  const fmtMoney = (n: number) => (Number(n) || 0).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtDate = (d: string) => { const dt = new Date(d); return Number.isNaN(dt.getTime()) ? d : dt.toLocaleDateString('ru-RU'); };

  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 6, padding: 12, marginBottom: 12, background: 'var(--card-bg, transparent)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <b style={{ fontSize: 13 }}>Складские документы</b>
        <span style={{ flex: 1 }} />
        <button style={btnStyle} onClick={() => openModal('income')}>+ Оприходование</button>
        <button style={{ ...btnGhost, color: '#c62828' }} onClick={() => openModal('outcome')}>+ Списание</button>
        <button style={btnGhost} onClick={load} disabled={loading}>{loading ? '…' : 'Обновить'}</button>
      </div>

      {error && !modalOpen && <div style={{ color: '#c62828', fontSize: 12, marginTop: 8 }}>{error}</div>}

      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 10 }}>
        <thead>
          <tr>
            <th style={thStyle}>№</th><th style={thStyle}>Тип</th><th style={thStyle}>Дата</th>
            <th style={thStyle}>Склад</th><th style={thStyle}>Позиций</th><th style={thStyle}>Сумма</th>
            <th style={thStyle}>Комментарий</th><th style={thStyle}>Печать</th>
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
                <td style={tdStyle}>
                  <a href={api.stockDocs.pdfUrl(d.id)} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>
                    {d.type === 'income' ? 'Счёт-фактура' : 'Акт списания'}
                  </a>
                </td>
              </tr>
            );
          })}
          {!docs.length && <tr><td style={tdStyle} colSpan={8}>{loading ? 'Загрузка…' : 'Документов пока нет'}</td></tr>}
        </tbody>
      </table>

      {modalOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}
             onClick={() => setModalOpen(false)}>
          <div style={{ background: 'var(--bg)', borderRadius: 8, padding: 16, width: 860, maxWidth: '96vw', maxHeight: '92vh', overflow: 'auto' }}
               onClick={(e) => e.stopPropagation()}>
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
                          <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 4, zIndex: 10, maxHeight: 180, overflow: 'auto' }}>
                            {productOptions[idx].map((p) => (
                              <div key={p.id} onClick={() => pickProduct(idx, p)}
                                   style={{ padding: '6px 8px', cursor: 'pointer', fontSize: 13 }}
                                   onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--hover)')}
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
          </div>
        </div>
      )}
    </div>
  );
}
