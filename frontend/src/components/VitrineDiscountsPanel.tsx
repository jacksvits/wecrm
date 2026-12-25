import VitrinePromoSlider, { PROMO_SLIDER_STYLES } from './VitrinePromoSlider';
import VitrineCampaignsShowcase, { CAMPAIGN_CARD_STYLES } from './VitrineCampaignsShowcase';
import { Suspense, useEffect, useState } from 'react';
import ReactQuill from './LazyQuill';
import { api } from '../api/client';

const labelStyle: any = { fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4, display: 'block' };
const sectionStyle: any = { fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.04em', borderBottom: '1px solid var(--border-color)', paddingBottom: 6, marginBottom: 10, marginTop: 6 };
const inputStyle: any = { width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: 14, boxSizing: 'border-box' };

const KIND_LABELS: Record<string, string> = { products: 'На товары', category: 'На категорию', promocode: 'Промокод', order_sum: 'От суммы заказа' };

const emptyForm: any = {
  title: '', kind: 'products', valueType: 'percent', value: 10, promoCode: '',
  productIds: [], categoryId: '', categoryIds: [], minOrderSum: '', limitUses: '', cashbackPercent: 0,
  startAt: '', endAt: '', isActive: true, description: '', sortOrder: 0,
};

const toLocalInput = (d: any) => {
  if (!d) return '';
  const dt = new Date(d);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
};


/** Быстрый поиск и выбор категории витрины (одиночный выбор) */
function CategoryPicker({ cats, value, onChange, catName }: { cats: any[]; value: string; onChange: (id: string) => void; catName: (id: string) => string }) {
  const [q, setQ] = useState('');
  const ql = q.trim().toLowerCase();
  const filtered = cats.filter((c: any) => {
    if (!ql) return true;
    const full = catName(c.id).toLowerCase();
    const short = String(c.name || '').toLowerCase();
    return full.includes(ql) || short.includes(ql);
  }).slice(0, 120);
  return (
    <div>
      {value && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6, padding: '7px 10px', borderRadius: 8, background: 'rgba(22,163,74,0.1)', border: '1px solid rgba(22,163,74,0.35)', fontSize: 13, color: 'var(--text-primary)' }}>
          <span style={{ fontWeight: 600 }}>✓ {catName(value)}</span>
          <button type="button" onClick={() => { onChange(''); setQ(''); }} title="Очистить выбор категории" style={{ border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 14, padding: '0 4px' }}>✕</button>
        </div>
      )}
      <input style={{ ...inputStyle, marginBottom: 6 }} value={q} onChange={e => setQ(e.target.value)} placeholder="Быстрый поиск категории — начните вводить название..." />
      <div style={{ maxHeight: 190, overflowY: 'auto', border: '1px solid var(--border-color)', borderRadius: 8, padding: 4 }}>
        {filtered.map((c: any) => {
          const active = c.id === value;
          return (
            <div key={c.id} data-cat-id={c.id} onClick={() => onChange(c.id)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '6px 8px', borderRadius: 6, fontSize: 13, cursor: 'pointer', background: active ? 'rgba(22,163,74,0.14)' : 'transparent', color: 'var(--text-primary)', fontWeight: active ? 600 : 400 }}>
              <span>{catName(c.id)}</span>
              {active && <span style={{ color: '#16a34a', fontWeight: 700 }}>✓</span>}
            </div>
          );
        })}
        {!filtered.length && <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: 8 }}>Категории не найдены</div>}
      </div>
    </div>
  );
}

export default function VitrineDiscountsPanel() {
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<any>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [cats, setCats] = useState<any[]>([]);
  // Дизайн мобильного слайдера акций: сохранённый стиль и выбранный в превью
  const [sliderStyle, setSliderStyle] = useState<string>('gloss');
  const [selectedStyle, setSelectedStyle] = useState<string>('gloss');
  const [styleSaving, setStyleSaving] = useState(false);
  const [styleMsg, setStyleMsg] = useState('');
  // Дизайн блока акций рядом с промо-блоками (карточки с описанием)
  const [cardStyle, setCardStyle] = useState<string>('aurora');
  const [selectedCardStyle, setSelectedCardStyle] = useState<string>('aurora');
  const [cardSaving, setCardSaving] = useState(false);
  const [cardMsg, setCardMsg] = useState('');
  const [previewList, setPreviewList] = useState<any[]>([]);
  const [prodOpts, setProdOpts] = useState<any[]>([]);
  const [prodQuery, setProdQuery] = useState('');
  const [promoCatQuery, setPromoCatQuery] = useState('');
  const [selectedNames, setSelectedNames] = useState<Record<string, string>>({});

  const load = () => {
    setLoading(true);
    Promise.all([api.discounts.list(), api.discounts.categories()])
      .then(([l, c]: any[]) => { setList(l); setCats(c); })
      .catch((e: any) => setError(e.message || 'Ошибка загрузки'))
      .finally(() => setLoading(false));
    api.discounts.getSliderSettings().then((r: any) => {
      setSliderStyle(r?.sliderStyle || 'gloss'); setSelectedStyle(r?.sliderStyle || 'gloss');
      setCardStyle(r?.cardStyle || 'aurora'); setSelectedCardStyle(r?.cardStyle || 'aurora');
    }).catch(() => {});
    api.vitrinePromo.campaigns().then((real: any[]) => {
      const demos = [
        { id: 'demo-prev-1', title: 'Промокод под новый год!', kind: 'promocode', valueType: 'percent', value: 20, promoCode: 'START2027', cashbackPercent: 20, description: 'Скидка 20% на услуги сервисного центра + кэшбэк 20% от суммы оплаты', endAt: '2026-12-31T16:00:00Z' },
        { id: 'demo-prev-2', title: 'Скидка 10% на работы сервисного центра', kind: 'category', valueType: 'percent', value: 10, cashbackPercent: 10, description: 'Ремонт ноутбуков, установка ПО и чистка техники со скидкой', endAt: '2026-12-31T16:00:00Z' },
        { id: 'demo-prev-3', title: 'Скидка от суммы заказа', kind: 'order_sum', valueType: 'percent', value: 15, cashbackPercent: 5, description: 'Дополнительная скидка при заказе от 10 000 ₽', endAt: null },
      ];
      const list = Array.isArray(real) ? real : [];
      const merged = [...list];
      for (const d of demos) { if (merged.length >= 3) break; if (!merged.some(m => m.id === d.id)) merged.push(d); }
      setPreviewList(merged);
    }).catch(() => {
      setPreviewList([
        { id: 'demo-prev-1', title: 'Промокод под новый год!', kind: 'promocode', valueType: 'percent', value: 20, promoCode: 'START2027', cashbackPercent: 20, description: 'Скидка 20% на услуги сервисного центра + кэшбэк 20% от суммы оплаты', endAt: '2026-12-31T16:00:00Z' },
        { id: 'demo-prev-2', title: 'Скидка 10% на работы сервисного центра', kind: 'category', valueType: 'percent', value: 10, cashbackPercent: 10, description: 'Ремонт ноутбуков, установка ПО и чистка техники со скидкой', endAt: '2026-12-31T16:00:00Z' },
        { id: 'demo-prev-3', title: 'Скидка от суммы заказа', kind: 'order_sum', valueType: 'percent', value: 15, cashbackPercent: 5, description: 'Дополнительная скидка при заказе от 10 000 ₽', endAt: null },
      ]);
    });
  };
  useEffect(load, []);

  useEffect(() => {
    if (!modal) return;
    const selIds: string[] = form.productIds || [];
    if (selIds.length) {
      api.discounts.products('', selIds).then((r: any) => {
        const names: Record<string, string> = {};
        (r || []).forEach((p: any) => { names[p.id] = p.name; });
        setSelectedNames(prev => ({ ...prev, ...names }));
      }).catch(() => {});
    }
  }, [modal, (form.productIds || []).join(',')]);
  useEffect(() => {
    if (!modal) return;
    const t = setTimeout(() => {
      api.discounts.products(prodQuery).then((r: any) => {
        setProdOpts(r);
        const names: Record<string, string> = {};
        (r || []).forEach((p: any) => { names[p.id] = p.name; });
        setSelectedNames(prev => ({ ...prev, ...names }));
      }).catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [prodQuery, modal]);

  const openNew = () => { setEditId(null); setForm({ ...emptyForm }); setProdQuery(''); setPromoCatQuery(''); setModal(true); setError(''); };
  const openEdit = (c: any) => {
    setEditId(c.id);
    setForm({
      title: c.title, kind: c.kind, valueType: c.valueType, value: c.value,
      promoCode: c.promoCode || '', productIds: c.productIds || [], categoryId: c.categoryId || '',
      categoryIds: Array.isArray(c.categoryIds) && c.categoryIds.length ? c.categoryIds : (c.categoryId ? [c.categoryId] : []),
      minOrderSum: c.minOrderSum ?? '', limitUses: c.limitUses ?? '', cashbackPercent: c.cashbackPercent || 0,
      startAt: toLocalInput(c.startAt), endAt: toLocalInput(c.endAt), isActive: c.isActive,
      description: c.description || '', sortOrder: c.sortOrder || 0,
    });
    setProdQuery('');
    setPromoCatQuery('');
    setModal(true); setError('');
  };

  const save = async () => {
    setSaving(true); setError('');
    try {
      const cids: string[] = form.kind === 'category'
        ? (form.categoryId ? [form.categoryId] : [])
        : (Array.isArray(form.categoryIds) && form.categoryIds.length ? form.categoryIds : (form.categoryId ? [form.categoryId] : []));
      const payload = { ...form, categoryIds: cids, categoryId: cids[0] || null, productIds: form.productIds || [] };
      if (editId) await api.discounts.update(editId, payload); else await api.discounts.create(payload);
      setModal(false); load();
    } catch (e: any) { setError(e.message || 'Ошибка сохранения'); }
    finally { setSaving(false); }
  };

  const remove = async (c: any) => {
    if (!window.confirm(`Удалить акцию «${c.title}»?`)) return;
    try { await api.discounts.remove(c.id); load(); } catch (e: any) { alert(e.message); }
  };

  const toggleProduct = (id: string) => {
    const cur: string[] = form.productIds || [];
    setForm({ ...form, productIds: cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id] });
  };

  const toggleCategoryMulti = (id: string) => {
    const cur: string[] = form.categoryIds || [];
    setForm({ ...form, categoryIds: cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id] });
  };

  const catName = (id: string | null) => {
    const find = (cid: string): string => {
      const node = cats.find(x => x.id === cid);
      if (!node) return '';
      const parent = node.parentId ? find(node.parentId) : '';
      return parent ? `${parent} / ${node.name}` : node.name;
    };
    return id ? find(id) || '—' : '—';
  };

  const fmtVal = (c: any) => c.valueType === 'percent' ? `${c.value}%` : `${c.value} ₽`;
  const set = (k: string, v: any) => setForm((prev: any) => ({ ...prev, [k]: v }));

  const campaignState = (c: any): { label: string; bg: string; color: string } => {
    const now = Date.now();
    if (!c.isActive) return { label: 'Выкл.', bg: '#f3f4f6', color: '#6b7280' };
    if (c.startAt && new Date(c.startAt).getTime() > now) return { label: `Запланирована с ${new Date(c.startAt).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`, bg: '#fef3c7', color: '#92400e' };
    if (c.endAt && new Date(c.endAt).getTime() < now) return { label: 'Завершена', bg: '#f3f4f6', color: '#6b7280' };
    if (c.limitUses != null && c.usedCount >= c.limitUses) return { label: 'Лимит исчерпан', bg: '#fee2e2', color: '#b91c1c' };
    return { label: 'Активна', bg: '#dcfce7', color: '#166534' };
  };

  const saveStyle = async () => {
    setStyleSaving(true); setStyleMsg('');
    try {
      const r: any = await api.discounts.saveSliderSettings(selectedStyle);
      setSliderStyle(r.sliderStyle || selectedStyle);
      setStyleMsg('Дизайн сохранён — уже действует на мобильной витрине ✓');
      setTimeout(() => setStyleMsg(''), 4000);
    } catch (e: any) {
      setStyleMsg(e.message || 'Ошибка сохранения дизайна');
    } finally { setStyleSaving(false); }
  };

  const saveCardStyle = async () => {
    setCardSaving(true); setCardMsg('');
    try {
      const r: any = await api.discounts.saveSliderSettings({ cardStyle: selectedCardStyle });
      setCardStyle(r.cardStyle || selectedCardStyle);
      setCardMsg('Дизайн карточек сохранён — уже показан рядом с промо-блоками ✓');
      setTimeout(() => setCardMsg(''), 4000);
    } catch (e: any) {
      setCardMsg(e.message || 'Ошибка сохранения дизайна');
    } finally { setCardSaving(false); }
  };

  const cardPreviewList = previewList.slice(0, 2).map((p: any, i: number) => ({
    ...p,
    description: i === 0
      ? '• Скидка действует на выбранные категории и товары\n• Переносы строк сохраняются, выводится до 3 строк\n• Кэшбэк начисляется баллами на кошелёк покупателя'
      : (p.description || 'Скидка на популярные товары каталога\nДействует при оформлении заказа на витрине\nПодробности — в карточке предложения'),
  }));

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', maxWidth: 760, lineHeight: 1.5 }}>
          Скидки и акции действуют на встроенной витрине (/shop). На позицию применяется максимальная скидка из подходящих акций; от суммы заказа — одна лучшая. Кэшбэк начисляется баллами на кошелёк покупателя (привязка по телефону/email при заказе).
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <a href="/shop" target="_blank" rel="noopener noreferrer" style={{ padding: '9px 16px', borderRadius: 8, border: '1px solid var(--border-color)', textDecoration: 'none', color: 'var(--text-primary)', fontSize: 13, fontWeight: 600, background: 'var(--bg-card)' }}>Открыть витрину ↗</a>
          <button onClick={openNew} className="btn-action" style={{ padding: '9px 18px', fontWeight: 600 }}>+ Создать акцию</button>
        </div>
      </div>
      <div style={{ marginBottom: 20, padding: 16, borderRadius: 14, background: 'var(--bg-card)', border: '1px solid var(--border-color)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>Дизайн блока акций (там же, где промо-блоки)</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>Блок акций выводится вместе с промо-блоками в основной колонке витрины, в каждой карточке показывается описание до 3 строк. Ниже — 6 готовых видов дизайна с живым превью.</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {cardMsg && <span style={{ fontSize: 12, color: cardMsg.includes('✓') ? '#16a34a' : '#dc2626', fontWeight: 600 }}>{cardMsg}</span>}
            <button
              type="button"
              onClick={saveCardStyle}
              disabled={cardSaving || selectedCardStyle === cardStyle}
              className="btn-action"
              style={{ padding: '9px 18px', fontWeight: 600, opacity: cardSaving || selectedCardStyle === cardStyle ? 0.5 : 1, cursor: cardSaving || selectedCardStyle === cardStyle ? 'default' : 'pointer' }}
            >
              {cardSaving ? 'Сохранение...' : (selectedCardStyle === cardStyle ? 'Дизайн уже применён' : 'Применить выбранный дизайн')}
            </button>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))', gap: 16 }}>
          {CAMPAIGN_CARD_STYLES.map((st) => {
            const isSelected = selectedCardStyle === st.key;
            return (
              <div key={st.key} style={{
                borderRadius: 14, border: `2px solid ${isSelected ? '#007AFF' : 'var(--border-color)'}`,
                background: isSelected ? 'rgba(0,122,255,0.04)' : 'var(--bg-secondary, #fafafa)', padding: 12,
                boxShadow: isSelected ? '0 4px 16px rgba(0,122,255,0.15)' : 'none',
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4, gap: 6 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-primary)' }}>{st.title}</div>
                  {cardStyle === st.key && <span style={{ fontSize: 10, fontWeight: 700, background: '#dcfce7', color: '#166534', padding: '2px 8px', borderRadius: 8, whiteSpace: 'nowrap' }}>СЕЙЧАС НА ВИТРИНЕ</span>}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 10, lineHeight: 1.35 }}>{st.desc}</div>
                <div style={{ borderRadius: 12, background: '#f5f6f8', border: '1px solid #e5e7eb', padding: 10, overflow: 'hidden' }}>
                  <VitrineCampaignsShowcase campaigns={cardPreviewList} cardStyle={st.key} preview onAction={() => {}} />
                </div>
                <button
                  type="button"
                  onClick={() => { setSelectedCardStyle(st.key); setCardMsg(''); }}
                  style={{
                    marginTop: 12, width: '100%', padding: '8px 12px', borderRadius: 9, cursor: 'pointer', fontSize: 13, fontWeight: 600,
                    border: isSelected ? 'none' : '1px solid var(--border-color)',
                    background: isSelected ? '#007AFF' : 'var(--bg-card)', color: isSelected ? '#fff' : 'var(--text-primary)',
                  }}
                >
                  {isSelected ? '✓ Выбран' : 'Выбрать этот дизайн'}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div style={{ marginBottom: 20, padding: 16, borderRadius: 14, background: 'var(--bg-card)', border: '1px solid var(--border-color)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>Дизайн мобильного слайдера акций</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>6 объёмных стилей на всю ширину экрана телефона и не выше четверти его высоты, с описанием снизу. Слайды в превью можно листать.</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {styleMsg && <span style={{ fontSize: 12, color: styleMsg.includes('✓') ? '#16a34a' : '#dc2626', fontWeight: 600 }}>{styleMsg}</span>}
            <button
              type="button"
              onClick={saveStyle}
              disabled={styleSaving || selectedStyle === sliderStyle}
              className="btn-action"
              style={{ padding: '9px 18px', fontWeight: 600, opacity: styleSaving || selectedStyle === sliderStyle ? 0.5 : 1, cursor: styleSaving || selectedStyle === sliderStyle ? 'default' : 'pointer' }}
            >
              {styleSaving ? 'Сохранение...' : (selectedStyle === sliderStyle ? 'Дизайн уже применён' : 'Применить выбранный дизайн')}
            </button>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))', gap: 16 }}>
          {PROMO_SLIDER_STYLES.map((st) => {
            const isSelected = selectedStyle === st.key;
            return (
              <div key={st.key} style={{
                borderRadius: 14, border: `2px solid ${isSelected ? '#007AFF' : 'var(--border-color)'}`,
                background: isSelected ? 'rgba(0,122,255,0.04)' : 'var(--bg-secondary, #fafafa)', padding: 12,
                boxShadow: isSelected ? '0 4px 16px rgba(0,122,255,0.15)' : 'none',
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-primary)' }}>{st.title}</div>
                  {sliderStyle === st.key && <span style={{ fontSize: 10, fontWeight: 700, background: '#dcfce7', color: '#166534', padding: '2px 8px', borderRadius: 8 }}>СЕЙЧАС НА ВИТРИНЕ</span>}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 10, lineHeight: 1.35 }}>{st.desc}</div>
                {/* Рамка телефона с превью на всю ширину экрана */}
                <div style={{ maxWidth: 350, margin: '0 auto', background: '#1e293b', borderRadius: 26, padding: 7, boxShadow: '0 8px 20px rgba(15,23,42,0.18)' }}>
                  <div style={{ borderRadius: 20, overflow: 'hidden', background: '#f4f6f8' }}>
                    <div style={{ height: 28, background: '#fff', borderBottom: '1px solid #e5e7eb', display: 'flex', alignItems: 'center', gap: 8, padding: '0 10px' }}>
                      <span style={{ fontSize: 11, fontWeight: 800, color: '#1a1a1a' }}>WeLANS</span>
                      <div style={{ flex: 1, height: 16, borderRadius: 5, background: '#f1f5f9', border: '1px solid #e2e8f0' }} />
                      <div style={{ width: 18, height: 16, borderRadius: 5, background: '#6366f1' }} />
                    </div>
                    <VitrinePromoSlider campaigns={previewList} style={st.key} previewMode onAction={() => {}} />
                    <div style={{ height: 20, background: '#f4f6f8', borderTop: '1px solid #e5e7eb', display: 'flex', alignItems: 'center', paddingLeft: 10 }}>
                      <span style={{ fontSize: 9, color: '#94a3b8' }}>Витрина товаров…</span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => { setSelectedStyle(st.key); setStyleMsg(''); }}
                  style={{
                    marginTop: 12, width: '100%', padding: '8px 12px', borderRadius: 9, cursor: 'pointer', fontSize: 13, fontWeight: 600,
                    border: isSelected ? 'none' : '1px solid var(--border-color)',
                    background: isSelected ? '#007AFF' : 'var(--bg-card)', color: isSelected ? '#fff' : 'var(--text-primary)',
                  }}
                >
                  {isSelected ? '✓ Выбран' : 'Выбрать этот дизайн'}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {error && !modal && <div style={{ color: '#ef4444', marginBottom: 8 }}>{error}</div>}
      {loading ? <div style={{ color: 'var(--text-muted)' }}>Загрузка...</div> : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: 'left', color: 'var(--text-muted)', fontSize: 11, textTransform: 'uppercase' }}>
                <th style={{ padding: '8px 10px' }}>Акция</th>
                <th style={{ padding: '8px 10px' }}>Тип</th>
                <th style={{ padding: '8px 10px' }}>Скидка</th>
                <th style={{ padding: '8px 10px' }}>Кэшбэк</th>
                <th style={{ padding: '8px 10px' }}>Период</th>
                <th style={{ padding: '8px 10px' }}>Применений</th>
                <th style={{ padding: '8px 10px' }}>Статус</th>
                <th style={{ padding: '8px 10px' }}></th>
              </tr>
            </thead>
            <tbody>
              {!list.length && <tr><td colSpan={8} style={{ padding: 20, color: 'var(--text-muted)' }}>Акций пока нет — создайте первую</td></tr>}
              {list.map(c => (
                <tr key={c.id} style={{ borderTop: '1px solid var(--border-color)', opacity: c.isActive ? 1 : 0.6 }}>
                  <td style={{ padding: '10px' }}>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{c.title}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {c.kind === 'promocode' && `Промокод: ${c.promoCode} · ${((c.categoryIds && c.categoryIds.length) || (c.categoryId) || (c.productIds && c.productIds.length)) ? 'ограничен' : 'на весь заказ'}`}
                      {c.kind === 'category' && `Категория: ${catName(c.categoryId)}`}
                      {c.kind === 'products' && `Товаров: ${(c.productIds || []).length}`}
                      {c.kind === 'order_sum' && `От суммы: ${c.minOrderSum ? c.minOrderSum + ' ₽' : 'любая'}`}
                    </div>
                  </td>
                  <td style={{ padding: '10px' }}>{KIND_LABELS[c.kind] || c.kind}</td>
                  <td style={{ padding: '10px', fontWeight: 700, color: '#ef4444' }}>{fmtVal(c)}</td>
                  <td style={{ padding: '10px', color: '#16a34a', fontWeight: 600 }}>{c.cashbackPercent > 0 ? `+${c.cashbackPercent}%` : '—'}</td>
                  <td style={{ padding: '10px', fontSize: 12, color: 'var(--text-muted)' }}>
                    {c.startAt ? new Date(c.startAt).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'сразу'} → {c.endAt ? new Date(c.endAt).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'бессрочно'}
                  </td>
                  <td style={{ padding: '10px' }}>{c.usedCount}{c.limitUses ? ` / ${c.limitUses}` : ''}</td>
                  <td style={{ padding: '10px' }}>
                    {(() => { const st = campaignState(c); return <span style={{ padding: '3px 8px', borderRadius: 8, fontSize: 11, fontWeight: 600, background: st.bg, color: st.color }}>{st.label}</span>; })()}
                  </td>
                  <td style={{ padding: '10px', whiteSpace: 'nowrap' }}>
                    <button onClick={() => openEdit(c)} style={{ marginRight: 6, padding: '5px 10px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--bg-card)', cursor: 'pointer', fontSize: 12 }}>Изменить</button>
                    <button onClick={() => remove(c)} style={{ padding: '5px 10px', borderRadius: 6, border: '1px solid #fca5a5', background: 'transparent', color: '#dc2626', cursor: 'pointer', fontSize: 12 }}>Удалить</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 400, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={() => setModal(false)}>
          <div style={{ background: 'var(--bg-card)', borderRadius: 14, width: '100%', maxWidth: 760, maxHeight: '92vh', overflowY: 'auto', padding: 20 }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div style={{ fontSize: 17, fontWeight: 700 }}>{editId ? 'Редактировать акцию' : 'Новая акция / скидка'}</div>
              <button onClick={() => setModal(false)} style={{ border: 'none', background: 'transparent', fontSize: 18, cursor: 'pointer', color: 'var(--text-muted)' }}>✕</button>
            </div>

            <div style={sectionStyle}>Основное</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 10 }}>
              <div style={{ gridColumn: '1 / -1' }}>
                <span style={labelStyle}>Название акции</span>
                <input style={inputStyle} value={form.title} onChange={e => set('title', e.target.value)} placeholder="Например: Скидка 20% на ножи" />
              </div>
              <div>
                <span style={labelStyle}>Тип скидки</span>
                <select style={inputStyle} value={form.kind} onChange={e => set('kind', e.target.value)}>
                  <option value="products">На выбранные товары</option>
                  <option value="category">На категорию</option>
                  <option value="promocode">Промокод</option>
                  <option value="order_sum">От суммы заказа</option>
                </select>
              </div>
              <div>
                <span style={labelStyle}>Порядок в ленте акций</span>
                <input type="number" style={inputStyle} value={form.sortOrder} onChange={e => set('sortOrder', e.target.value)} />
              </div>
              {form.kind === 'promocode' && (
                <div style={{ gridColumn: '1 / -1' }}>
                  <span style={labelStyle}>Промокод (вводится покупателем в корзине)</span>
                  <input style={inputStyle} value={form.promoCode} onChange={e => set('promoCode', e.target.value.toUpperCase())} placeholder="WELCOME10" />
                </div>
              )}
            </div>

            <div style={sectionStyle}>Условия и кэшбэк</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginBottom: 10 }}>
              <div>
                <span style={labelStyle}>Вид значения скидки</span>
                <select style={inputStyle} value={form.valueType} onChange={e => set('valueType', e.target.value)}>
                  <option value="percent">Процент (%)</option>
                  <option value="fixed">Сумма (₽)</option>
                </select>
              </div>
              <div>
                <span style={labelStyle}>{form.valueType === 'percent' ? 'Размер скидки, %' : 'Размер скидки, ₽'}</span>
                <input type="number" step="0.01" min="0" style={inputStyle} value={form.value} onChange={e => set('value', e.target.value)} />
              </div>
              <div>
                <span style={labelStyle}>Кэшбэк баллами с заказа, %</span>
                <input type="number" step="0.01" min="0" max="100" style={inputStyle} value={form.cashbackPercent} onChange={e => set('cashbackPercent', e.target.value)} />
              </div>
            </div>

            {form.kind === 'products' && (
              <div style={{ marginBottom: 10 }}>
                <span style={labelStyle}>Товары акции (отмечено: {(form.productIds || []).length})</span>
                <input style={{ ...inputStyle, marginBottom: 6 }} value={prodQuery} onChange={e => setProdQuery(e.target.value)} placeholder="Поиск по названию или артикулу..." />
                <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid var(--border-color)', borderRadius: 8, padding: 6 }}>
                  {prodOpts.map((p: any) => (
                    <label key={p.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '4px 6px', fontSize: 13, cursor: 'pointer' }}>
                      <input type="checkbox" checked={(form.productIds || []).includes(p.id)} onChange={() => toggleProduct(p.id)} />
                      <span>{p.name}</span><span style={{ color: 'var(--text-muted)', fontSize: 11 }}>{p.sku || ''}</span>
                    </label>
                  ))}
                  {!prodOpts.length && <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: 6 }}>Товары не найдены</div>}
                </div>
              </div>
            )}
            {form.kind === 'promocode' && (
              <div style={{ marginBottom: 12, padding: 12, borderRadius: 10, border: `1px solid ${(!(form.categoryIds || []).length && !(form.productIds || []).length) ? '#f59e0b' : '#16a34a'}`, background: 'var(--bg-card)' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: (!(form.categoryIds || []).length && !(form.productIds || []).length) ? '#d97706' : '#16a34a', marginBottom: 8 }}>
                  {(!(form.categoryIds || []).length && !(form.productIds || []).length)
                    ? '⚠ Ограничения не выбраны — промокод сейчас действует на ВСЮ корзину!'
                    : `✓ Ограничение задано: категорий — ${(form.categoryIds || []).length}, товаров — ${(form.productIds || []).length}. Скидка только на них.`}
                </div>
                <span style={labelStyle}>Категории для промокода (включая подкатегории, можно несколько)</span>
                <input style={{ ...inputStyle, marginBottom: 6 }} value={promoCatQuery} onChange={e => setPromoCatQuery(e.target.value)} placeholder="Быстрый поиск категории..." />
                <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid var(--border-color)', borderRadius: 8, padding: 6, marginBottom: 10 }}>
                  {cats.filter((c: any) => {
                    const ql = promoCatQuery.trim().toLowerCase();
                    return !ql || catName(c.id).toLowerCase().includes(ql) || String(c.name || '').toLowerCase().includes(ql);
                  }).map((c: any) => (
                    <label key={c.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '3px 6px', fontSize: 13, cursor: 'pointer' }}>
                      <input type="checkbox" checked={(form.categoryIds || []).includes(c.id)} onChange={() => toggleCategoryMulti(c.id)} />
                      <span>{catName(c.id)}</span>
                    </label>
                  ))}
                  {!cats.length && <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: 4 }}>Категории загружаются...</div>}
                  {!!cats.length && !cats.some((c: any) => { const ql = promoCatQuery.trim().toLowerCase(); return !ql || catName(c.id).toLowerCase().includes(ql) || String(c.name || '').toLowerCase().includes(ql); }) && <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: 4 }}>Категории не найдены</div>}
                </div>
                <span style={labelStyle}>Или конкретные товары / услуги для промокода (можно несколько)</span>
                {(form.productIds || []).length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                    {(form.productIds || []).map((pid: string) => (
                      <span key={pid} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: '#dcfce7', color: '#166534', borderRadius: 12, padding: '2px 8px', fontSize: 12 }}>
                        {selectedNames[pid] || 'Товар'}
                        <button type="button" onClick={() => toggleProduct(pid)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#166534', padding: 0 }}>✕</button>
                      </span>
                    ))}
                  </div>
                )}
                <input style={{ ...inputStyle, marginBottom: 6 }} value={prodQuery} onChange={e => setProdQuery(e.target.value)} placeholder="Поиск товара или услуги по названию..." />
                <div style={{ maxHeight: 150, overflowY: 'auto', border: '1px solid var(--border-color)', borderRadius: 8, padding: 6 }}>
                  {prodOpts.map((p: any) => (
                    <label key={p.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '3px 6px', fontSize: 13, cursor: 'pointer' }}>
                      <input type="checkbox" checked={(form.productIds || []).includes(p.id)} onChange={() => toggleProduct(p.id)} />
                      <span>{p.name}</span><span style={{ color: 'var(--text-muted)', fontSize: 11 }}>{p.sku || ''}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {(form.kind === 'category' || form.kind === 'order_sum') && (
              <div style={{ marginBottom: 10 }}>
                {form.kind === 'category' ? (
                  <>
                    <span style={labelStyle}>Категория витрины (включая подкатегории)</span>
                    <CategoryPicker
                      cats={cats}
                      value={form.categoryId || ''}
                      onChange={(id) => setForm((prev: any) => ({ ...prev, categoryId: id || '', categoryIds: id ? [id] : [] }))}
                      catName={catName}
                    />
                  </>
                ) : (
                  <>
                    <span style={labelStyle}>Минимальная сумма заказа для скидки, ₽</span>
                    <input type="number" min="0" style={inputStyle} value={form.minOrderSum} onChange={e => set('minOrderSum', e.target.value)} placeholder="Например: 5000" />
                  </>
                )}
              </div>
            )}
            <div style={{ marginBottom: 10 }}>
              <span style={labelStyle}>Ограничение числа применений (пусто — без лимита)</span>
              <input type="number" min="0" style={{ ...inputStyle, maxWidth: 260 }} value={form.limitUses} onChange={e => set('limitUses', e.target.value)} />
            </div>

            <div style={sectionStyle}>Период и статус</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 10 }}>
              <div>
                <span style={labelStyle}>Начало действия</span>
                <input type="datetime-local" style={inputStyle} value={form.startAt} onChange={e => set('startAt', e.target.value)} />
              </div>
              <div>
                <span style={labelStyle}>Окончание действия</span>
                <input type="datetime-local" style={inputStyle} value={form.endAt} onChange={e => set('endAt', e.target.value)} />
              </div>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, marginBottom: 10, cursor: 'pointer' }}>
              <input type="checkbox" checked={form.isActive} onChange={e => set('isActive', e.target.checked)} />
              Активна (показывается на витрине и применяется к заказам)
            </label>

            <div style={sectionStyle}>Описание акции на витрине</div>
            <div style={{ marginBottom: 12 }}>
              <Suspense fallback={<div style={{ padding: 12, color: 'var(--text-muted)' }}>Загрузка редактора...</div>}>
                <ReactQuill theme="snow" value={form.description || ''} onChange={(html: string) => set('description', html)} style={{ background: 'var(--bg-card)', marginBottom: 36 }} />
              </Suspense>
            </div>

            {error && <div style={{ color: '#ef4444', fontSize: 13, marginBottom: 10 }}>{error}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button onClick={() => setModal(false)} style={{ padding: '9px 16px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'transparent', cursor: 'pointer' }}>Отмена</button>
              <button onClick={save} disabled={saving} className="btn-action" style={{ padding: '9px 22px', fontWeight: 600 }}>{saving ? 'Сохранение...' : 'Сохранить'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
