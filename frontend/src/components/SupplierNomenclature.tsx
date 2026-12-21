// Номенклатура поставщика: запомненные сопоставления «артикул поставщика → товар каталога».
// Пополняется автоматически при фиксации поступлений по счёту.
import { useEffect, useState } from 'react';
import { api } from '../api/client';

interface MappingRow {
  id: string;
  organization: string;
  article: string;
  name: string;
  product: { id: string; name: string; article: string | null } | null;
}

const inputStyle: React.CSSProperties = { padding: '6px 8px', border: '1px solid var(--border-color)', borderRadius: 6, fontSize: 13, width: '100%', background: 'var(--bg-input)', color: 'var(--text-primary)' };
const thStyle: React.CSSProperties = { textAlign: 'left', padding: '6px 8px', fontSize: 12, color: 'var(--text-muted)', borderBottom: '1px solid var(--border-color)' };
const tdStyle: React.CSSProperties = { padding: '6px 8px', fontSize: 13, borderBottom: '1px solid var(--border-color)' };
const btnGhost: React.CSSProperties = { padding: '4px 10px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', cursor: 'pointer', fontSize: 12 };

export default function SupplierNomenclature() {
  const [items, setItems] = useState<MappingRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState<Record<string, string>>({});
  const [options, setOptions] = useState<Record<string, any[]>>({});

  const load = async () => {
    try {
      setLoading(true);
      setItems(await api.stockDocs.supplierNomenclature.list());
    } catch (e: any) {
      setError(e?.message || 'Ошибка загрузки');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const search = async (id: string, q: string) => {
    setQuery((s) => ({ ...s, [id]: q }));
    if (q.trim().length < 2) { setOptions((s) => ({ ...s, [id]: [] })); return; }
    try {
      const found: any[] = await api.products.list({ q });
      setOptions((s) => ({ ...s, [id]: found.slice(0, 8) }));
    } catch {
      setOptions((s) => ({ ...s, [id]: [] }));
    }
  };

  const relink = async (id: string, productId: string) => {
    try {
      await api.stockDocs.supplierNomenclature.update(id, productId);
      setOptions((s) => ({ ...s, [id]: [] }));
      setQuery((s) => ({ ...s, [id]: '' }));
      await load();
    } catch (e: any) {
      setError(e?.message || 'Ошибка сохранения');
    }
  };

  const remove = async (id: string) => {
    try {
      await api.stockDocs.supplierNomenclature.remove(id);
      await load();
    } catch (e: any) {
      setError(e?.message || 'Ошибка удаления');
    }
  };

  return (
    <div style={{ border: '1px solid var(--border-color)', borderRadius: 8, padding: 12, marginBottom: 12, background: 'var(--bg-card)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <b style={{ fontSize: 13 }}>Номенклатура поставщика</b>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>запоминается при поступлении по счёту; подставляется автоматически при следующих загрузках</span>
        <span style={{ flex: 1 }} />
        <button style={btnGhost} onClick={load} disabled={loading}>{loading ? '…' : 'Обновить'}</button>
      </div>
      {error && <div style={{ color: '#c62828', fontSize: 12, marginTop: 8 }}>{error}</div>}
      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 10 }}>
        <thead>
          <tr>
            <th style={thStyle}>Поставщик</th>
            <th style={thStyle}>Артикул поставщика</th>
            <th style={thStyle}>Наименование поставщика</th>
            <th style={{ ...thStyle, width: '32%' }}>Товар каталога</th>
            <th style={thStyle}></th>
          </tr>
        </thead>
        <tbody>
          {items.map((m) => (
            <tr key={m.id}>
              <td style={tdStyle}>{m.organization || '—'}</td>
              <td style={tdStyle}>{m.article || '—'}</td>
              <td style={{ ...tdStyle, maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.name || '—'}</td>
              <td style={tdStyle}>
                <div style={{ position: 'relative' }}>
                  <span style={{ fontSize: 12, color: '#2e7d32' }}>✓ {m.product?.name || 'товар удалён'}</span>
                  <input
                    value={query[m.id] ?? ''}
                    onChange={(e) => search(m.id, e.target.value)}
                    placeholder="Перепривязать: найти товар…"
                    style={{ ...inputStyle, marginTop: 4 }}
                  />
                  {(options[m.id] || []).length > 0 && (
                    <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 6, zIndex: 10, maxHeight: 180, overflow: 'auto', boxShadow: 'var(--shadow)' }}>
                      {options[m.id].map((p) => (
                        <div key={p.id} onClick={() => relink(m.id, p.id)}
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
                <button style={{ ...btnGhost, color: '#c62828' }} onClick={() => remove(m.id)}>✕</button>
              </td>
            </tr>
          ))}
          {!items.length && <tr><td style={tdStyle} colSpan={5}>{loading ? 'Загрузка…' : 'Сопоставлений пока нет — появятся после первого поступления по счёту'}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
