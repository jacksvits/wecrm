// Диалог печати этикеток/ценников: выбор шаблона, число копий, предпросмотр, печать.
import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { LabelTemplate, LabelPrintItem } from '../types';
import { getBranding } from '../lib/branding';
import { labelHtml, printDocumentHtml, LabelRenderCtx } from '../lib/labelRender';

const overlayStyle: React.CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 };
const btnGhost: React.CSSProperties = { padding: '6px 12px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', cursor: 'pointer', fontSize: 13 };
const btnPrimary: React.CSSProperties = { padding: '8px 16px', borderRadius: 12, border: 'none', background: '#1a1a1a', color: '#fff', fontSize: 14, fontWeight: 500, cursor: 'pointer' };
async function fetchBarcodeSvg(text: string, format?: string): Promise<string | null> {
  try {
    const res = await fetch(api.labels.barcodeUrl(text, format), { headers: { 'X-Auth-Token': localStorage.getItem('token') || '' } });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

export function LabelPrintDialog({ productIds, onClose }: { productIds: string[]; onClose: () => void }) {
  const [templates, setTemplates] = useState<LabelTemplate[]>([]);
  const [tplId, setTplId] = useState<string>('');
  const [items, setItems] = useState<LabelPrintItem[] | null>(null);
  const [copies, setCopies] = useState(1);
  const [barcodes, setBarcodes] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [tpls, data] = await Promise.all([
          api.labels.templates(),
          api.labels.printData(productIds),
        ]);
        setTemplates(tpls);
        const def = tpls.find(t => t.isDefault) || tpls[0];
        setTplId(def ? def.id : '');
        setItems(data.items);
        // SVG штрихкодов запрашиваем с токеном и встраиваем инлайн —
        // в окне печати авторизация по заголовкам недоступна
        const uniq = Array.from(new Set(data.items.map(i => (i.barcode || i.article || '').trim()).filter(Boolean)));
        const entries = await Promise.all(uniq.map(async code => [code, await fetchBarcodeSvg(code)] as const));
        const qrUniq = Array.from(new Set(data.items.map(i => (i.productUrl || '').trim()).filter(Boolean)));
        const qrEntries = await Promise.all(qrUniq.map(async url => [`qr:${url}`, await fetchBarcodeSvg(url, 'qrcode')] as const));
        setBarcodes(Object.fromEntries([...entries, ...qrEntries].filter((e): e is readonly [string, string] => !!e[1])));
      } catch (e: any) {
        setError(e.message || 'Ошибка загрузки');
      } finally {
        setLoading(false);
      }
    })();
  }, [productIds]);

  const tpl = useMemo(() => templates.find(t => t.id === tplId) || null, [templates, tplId]);
  const ctx: LabelRenderCtx = useMemo(() => ({ barcodes, logoUrl: getBranding().logoUrl }), [barcodes]);

  const doPrint = () => {
    if (!tpl || !items || items.length === 0) return;
    const html = printDocumentHtml(tpl, items, copies, ctx);
    const win = window.open('', '_blank', 'width=420,height=640');
    if (!win) { alert('Разрешите всплывающие окна для печати'); return; }
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => { try { win.print(); } catch { /* окно закрыто пользователем */ } }, 400);
  };

  return (
    <div style={overlayStyle} onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{
        width: '100%', maxWidth: 720, maxHeight: '90vh', overflowY: 'auto',
        background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 16, padding: 20,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
          <div style={{ fontSize: 16, fontWeight: 600, flex: 1 }}>
            Печать этикеток{items ? ` (${items.length})` : ''}
          </div>
          <button onClick={onClose} title="Закрыть" style={{ ...btnGhost, padding: '4px 10px' }}>×</button>
        </div>

        {loading && <div style={{ color: 'var(--text-muted)', fontSize: 14 }}>Загрузка…</div>}
        {error && <div style={{ color: '#dc2626', fontSize: 14 }}>{error}</div>}

        {!loading && !error && items && items.length === 0 && (
          <div style={{ color: 'var(--text-muted)', fontSize: 14 }}>Позиции не найдены</div>
        )}

        {!loading && !error && items && items.length > 0 && (
          <>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 16 }}>
              <label style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Шаблон:
                <select value={tplId} onChange={e => setTplId(e.target.value)} style={{ marginLeft: 8, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: 13 }}>
                  {templates.length === 0 && <option value="">Нет шаблонов — создайте в Настройки → Этикетки</option>}
                  {templates.map(t => <option key={t.id} value={t.id}>{t.name}{t.isDefault ? ' (по умолчанию)' : ''}</option>)}
                </select>
              </label>
              <label style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Копий:
                <input type="number" min={1} max={99} value={copies} onChange={e => setCopies(Math.max(1, Math.min(99, Number(e.target.value) || 1)))}
                  style={{ marginLeft: 8, width: 64, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: 13 }} />
              </label>
              <button style={{ ...btnPrimary, marginLeft: 'auto' }} disabled={!tpl} onClick={doPrint}>🖨️ Печать</button>
            </div>

            {tpl && (
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                <div style={{
                  transform: 'scale(1.5)', transformOrigin: 'top left',
                  width: `${tpl.widthMm}mm`, height: `${tpl.heightMm}mm`,
                  flexShrink: 0,
                }}>
                  <div dangerouslySetInnerHTML={{ __html: labelHtml(tpl, items[0], ctx) }} />
                </div>
                <div style={{ flex: 1, minWidth: 220 }}>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Позиции</div>
                  <div style={{ maxHeight: 260, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {items.slice(0, 50).map(i => (
                      <div key={i.id} style={{ fontSize: 13, padding: '6px 10px', borderRadius: 8, background: 'var(--bg-hover)' }}>
                        <div style={{ fontWeight: 500 }}>{i.name}</div>
                        <div style={{ color: 'var(--text-muted)' }}>
                          {i.article ? `Арт. ${i.article} · ` : ''}{i.price !== null ? `${i.price} ₽` : 'цена не задана'}
                        </div>
                      </div>
                    ))}
                    {items.length > 50 && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>… и ещё {items.length - 50}</div>}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
