// Конструктор этикеток/ценников (Настройки → Этикетки).
// Шаблон — размер этикетки в мм + набор блоков с координатами в мм.
// Предпросмотр рендерится тем же HTML, что и печать (lib/labelRender).
import React, { useEffect, useMemo, useState } from 'react';
import ReactQuill from './LazyQuill';
import { api } from '../api/client';
import { LabelTemplate, LabelBlock, LabelBlockType, LabelPrintItem } from '../types';
import { getBranding } from '../lib/branding';
import { labelHtml, printDocumentHtml, LabelRenderCtx } from '../lib/labelRender';

const btnGhost: React.CSSProperties = { padding: '6px 12px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', cursor: 'pointer', fontSize: 13 };
const btnPrimary: React.CSSProperties = { padding: '8px 16px', borderRadius: 12, border: 'none', background: '#1a1a1a', color: '#fff', fontSize: 14, fontWeight: 500, cursor: 'pointer' };
const inputStyle: React.CSSProperties = { padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: 13, width: '100%' };
const labelStyle: React.CSSProperties = { fontSize: 12, color: 'var(--text-muted)', display: 'block', marginBottom: 4 };

const BLOCK_LABELS: Record<LabelBlockType, string> = {
  name: 'Название', article: 'Артикул', barcode: 'Штрихкод', price: 'Цена',
  text: 'Текст (WYSIWYG)', logo: 'Логотип', image: 'Фото товара', qrcode: 'QR-код (ссылка на товар)',
};
const ADDABLE: LabelBlockType[] = ['name', 'article', 'barcode', 'price', 'text', 'logo', 'image', 'qrcode'];

let blockSeq = 0;
const newBlockId = () => `b${Date.now().toString(36)}${(blockSeq++).toString(36)}`;

function defaultLayout(): LabelBlock[] {
  return [
    { id: newBlockId(), type: 'name', x: 2, y: 2, w: 54, h: 10, fontSize: 10, bold: true },
    { id: newBlockId(), type: 'barcode', x: 2, y: 13, w: 54, h: 18 },
    { id: newBlockId(), type: 'price', x: 2, y: 32, w: 54, h: 8, fontSize: 14, bold: true, align: 'center' },
  ];
}

// Образец для предпросмотра
const SAMPLE: LabelPrintItem = {
  id: 'sample', name: 'Накопитель SSD Apacer AS350 Panther 128 ГБ', article: '12345678',
  barcode: '4601234567890', unit: 'шт', price: 2780, priceTypeName: 'Розница', imageUrl: null,
  productUrl: 'https://welans.cc/shop?p=12345678',
};

export function LabelTemplates() {
  const [templates, setTemplates] = useState<LabelTemplate[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [draft, setDraft] = useState<LabelTemplate | null>(null);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [barcodeSvg, setBarcodeSvg] = useState('');
  const [qrSvg, setQrSvg] = useState('');

  const load = async () => {
    try {
      const list = await api.labels.templates();
      setTemplates(list);
      if (!draft && list.length > 0) {
        setSelectedId(list[0].id);
        setDraft({ ...list[0] });
      }
    } catch (e: any) {
      setError(e.message || 'Ошибка загрузки шаблонов');
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);

  // SVG образца штрихкода и QR для предпросмотра
  useEffect(() => {
    (async () => {
      try {
        const headers = { 'X-Auth-Token': localStorage.getItem('token') || '' };
        const [bc, qr] = await Promise.all([
          fetch(api.labels.barcodeUrl(SAMPLE.barcode!), { headers }),
          fetch(api.labels.barcodeUrl(SAMPLE.productUrl!, 'qrcode'), { headers }),
        ]);
        if (bc.ok) setBarcodeSvg(await bc.text());
        if (qr.ok) setQrSvg(await qr.text());
      } catch { /* предпросмотр без штрихкода */ }
    })();
  }, []);

  const select = (id: string) => {
    if (dirty && !confirm('Есть несохранённые изменения. Переключить шаблон без сохранения?')) return;
    const t = templates.find(x => x.id === id);
    setSelectedId(id);
    setDraft(t ? { ...t, layout: (t.layout || []).map(b => ({ ...b })) } : null);
    setDirty(false);
    setError(''); setNotice('');
  };

  const createTemplate = async () => {
    try {
      const t = await api.labels.createTemplate({ name: 'Новый шаблон', widthMm: 58, heightMm: 40, gapMm: 2, layout: defaultLayout() });
      setNotice('Шаблон создан');
      setTemplates(prev => [...prev, t]);
      setSelectedId(t.id);
      setDraft({ ...t });
      setDirty(false);
    } catch (e: any) {
      setError(e.message || 'Ошибка создания');
    }
  };

  const save = async () => {
    if (!draft) return;
    try {
      const saved = await api.labels.updateTemplate(draft.id, draft);
      setTemplates(prev => prev.map(t => (t.id === saved.id ? saved : t)));
      setDraft({ ...saved });
      setDirty(false);
      setNotice('Сохранено');
      setTimeout(() => setNotice(''), 2000);
    } catch (e: any) {
      setError(e.message || 'Ошибка сохранения');
    }
  };

  const remove = async () => {
    if (!draft) return;
    if (!confirm(`Удалить шаблон «${draft.name}»?`)) return;
    try {
      await api.labels.deleteTemplate(draft.id);
      setTemplates(prev => prev.filter(t => t.id !== draft.id));
      setDraft(null);
      setSelectedId('');
      setNotice('Шаблон удалён');
    } catch (e: any) {
      setError(e.message || 'Ошибка удаления');
    }
  };

  const patchDraft = (p: Partial<LabelTemplate>) => {
    setDraft(prev => (prev ? { ...prev, ...p } : prev));
    setDirty(true);
  };

  const patchBlock = (id: string, p: Partial<LabelBlock>) => {
    setDraft(prev => prev ? {
      ...prev,
      layout: prev.layout.map(b => (b.id === id ? { ...b, ...p } : b)),
    } : prev);
    setDirty(true);
  };

  const addBlock = (type: LabelBlockType) => {
    if (!draft) return;
    const b: LabelBlock = { id: newBlockId(), type, x: 2, y: 2, w: Math.max(10, draft.widthMm - 4), h: 8, fontSize: 10 };
    patchDraft({ layout: [...draft.layout, b] });
  };

  const removeBlock = (id: string) => {
    if (!draft) return;
    patchDraft({ layout: draft.layout.filter(b => b.id !== id) });
  };

  // Тестовая печать: один образец из предпросмотра с выбранной ориентацией
  const testPrint = () => {
    if (!draft) return;
    const html = printDocumentHtml(draft, [SAMPLE], 1, ctx, draft.orientation ?? 'auto');
    const win = window.open('', '_blank', 'width=640,height=800');
    if (!win) { alert('Разрешите всплывающие окна для тестовой печати'); return; }
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.onload = () => { win.focus(); win.print(); };
  };

  const ctx: LabelRenderCtx = useMemo(() => ({
    barcodes: { [SAMPLE.barcode!]: barcodeSvg, [`qr:${SAMPLE.productUrl}`]: qrSvg },
    logoUrl: getBranding().logoUrl,
  }), [barcodeSvg, qrSvg]);

  return (
    <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', alignItems: 'flex-start' }}>
      {/* Список шаблонов */}
      <div style={{ width: 240, flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 600, flex: 1 }}>Этикетки</div>
          <button style={btnPrimary} onClick={createTemplate}>+ Шаблон</button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {templates.map(t => (
            <button key={t.id} onClick={() => select(t.id)} style={{
              textAlign: 'left', padding: '10px 12px', borderRadius: 10, cursor: 'pointer', fontSize: 13,
              border: `1px solid ${t.id === selectedId ? 'var(--text-primary)' : 'var(--border-color)'}`,
              background: t.id === selectedId ? 'var(--bg-hover)' : 'var(--bg-card)',
              color: 'var(--text-primary)', fontWeight: t.id === selectedId ? 600 : 400,
            }}>
              <div>{t.name}</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                {t.widthMm}×{t.heightMm} мм{t.isDefault ? ' · по умолчанию' : ''}
              </div>
            </button>
          ))}
          {templates.length === 0 && (
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
              Шаблонов нет. Создайте первый — появится кнопка печати этикеток в номенклатуре.
            </div>
          )}
        </div>
      </div>

      {/* Редактор */}
      {draft && (
        <div style={{ flex: 1, minWidth: 320, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {error && <div style={{ color: '#dc2626', fontSize: 13 }}>{error}</div>}
          {notice && <div style={{ color: '#16a34a', fontSize: 13 }}>{notice}</div>}

          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <label style={{ flex: 1, minWidth: 200 }}>
              <span style={labelStyle}>Название шаблона</span>
              <input style={inputStyle} value={draft.name} onChange={e => patchDraft({ name: e.target.value })} />
            </label>
            {(['widthMm', 'heightMm', 'gapMm'] as const).map(f => (
              <label key={f} style={{ width: 90 }}>
                <span style={labelStyle}>{f === 'widthMm' ? 'Ширина, мм' : f === 'heightMm' ? 'Высота, мм' : 'Зазор, мм'}</span>
                <input type="number" min={f === 'gapMm' ? 0 : 5} max={300} step={1} style={inputStyle} value={draft[f]}
                  onChange={e => patchDraft({ [f]: Number(e.target.value) || 0 })} />
              </label>
            ))}
            <label style={{ width: 150, paddingTop: 14 }}>
              <span style={labelStyle}>Ориентация</span>
              <select style={inputStyle} value={draft.orientation ?? 'auto'}
                onChange={e => patchDraft({ orientation: e.target.value as LabelTemplate['orientation'] })}>
                <option value="auto">Как в шаблоне</option>
                <option value="landscape">Альбомная</option>
                <option value="portrait">Книжная</option>
              </select>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--text-primary)', paddingTop: 14 }}>
              <input type="checkbox" checked={draft.isDefault} onChange={e => patchDraft({ isDefault: e.target.checked })} />
              По умолчанию
            </label>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, paddingTop: 14 }}>
              <button style={btnGhost} onClick={testPrint}>Тестовая печать</button>
              <button style={btnGhost} onClick={remove}>Удалить</button>
              <button style={{ ...btnPrimary, opacity: dirty ? 1 : 0.6 }} onClick={save}>{dirty ? 'Сохранить' : 'Сохранено'}</button>
            </div>
          </div>

          {/* Предпросмотр */}
          <div>
            <div style={{ ...labelStyle, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Предпросмотр (образец)</div>
            <div style={{ background: 'var(--bg-hover)', borderRadius: 12, padding: 20, display: 'inline-block' }}>
              <div style={{ zoom: 1.2, width: `${draft.widthMm}mm`, height: `${draft.heightMm}mm` }}>
                <div dangerouslySetInnerHTML={{ __html: labelHtml(draft, SAMPLE, ctx) }} />
              </div>
            </div>
          </div>

          {/* Блоки */}
          <div>
            <div style={{ ...labelStyle, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Блоки этикетки</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
              {ADDABLE.map(t => (
                <button key={t} style={btnGhost} onClick={() => addBlock(t)}>+ {BLOCK_LABELS[t]}</button>
              ))}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {draft.layout.map(b => (
                <div key={b.id} style={{ border: '1px solid var(--border-color)', borderRadius: 12, padding: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 13, fontWeight: 600, minWidth: 130 }}>{BLOCK_LABELS[b.type]}</span>
                    {(['x', 'y', 'w', 'h'] as const).map(f => (
                      <label key={f} style={{ width: 74, fontSize: 12, color: 'var(--text-muted)' }}>
                        {f.toUpperCase()}, мм
                        <input type="number" min={0} max={300} step={0.5} style={{ ...inputStyle, marginTop: 2 }} value={b[f]}
                          onChange={e => patchBlock(b.id, { [f]: Number(e.target.value) || 0 })} />
                      </label>
                    ))}
                    <label style={{ width: 74, fontSize: 12, color: 'var(--text-muted)' }}>
                      Шрифт, pt
                      <input type="number" min={5} max={72} style={{ ...inputStyle, marginTop: 2 }} value={b.fontSize ?? 10}
                        onChange={e => patchBlock(b.id, { fontSize: Number(e.target.value) || 10 })} />
                    </label>
                    <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Выравн.
                      <select style={{ ...inputStyle, marginTop: 2, width: 90 }} value={b.align || 'left'}
                        onChange={e => patchBlock(b.id, { align: e.target.value as LabelBlock['align'] })}>
                        <option value="left">Влево</option>
                        <option value="center">Центр</option>
                        <option value="right">Вправо</option>
                      </select>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--text-muted)' }}>
                      <input type="checkbox" checked={!!b.bold} onChange={e => patchBlock(b.id, { bold: e.target.checked })} />
                      Жирный
                    </label>
                    <button style={{ ...btnGhost, marginLeft: 'auto', color: '#dc2626' }} onClick={() => removeBlock(b.id)}>Удалить</button>
                  </div>
                  {b.type === 'text' && (
                    <div style={{ marginTop: 10 }}>
                      <ReactQuill theme="snow" value={b.html || ''} onChange={(html: string) => patchBlock(b.id, { html })} style={{ background: 'var(--bg-card)' }} />
                    </div>
                  )}
                </div>
              ))}
              {draft.layout.length === 0 && (
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Блоков нет — этикетка будет пустой. Добавьте блоки кнопками выше.</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
