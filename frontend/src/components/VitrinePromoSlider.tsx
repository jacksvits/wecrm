import type { CSSProperties } from 'react';
import { useEffect, useRef, useState } from 'react';

export type PromoSliderStyle = 'gloss' | 'neumorph' | 'coverflow' | 'glass' | 'luxury' | 'stack';

export const PROMO_SLIDER_STYLES: { key: PromoSliderStyle; title: string; desc: string }[] = [
  { key: 'gloss', title: '1. Глянцевый 3D-баннер', desc: 'Яркий красно-оранжевый глянец с бликом, объёмная плашка скидки и стеклянный кэшбэк.' },
  { key: 'neumorph', title: '2. Неоморфизм (мягкий объём)', desc: 'Светлый матовый пластик с мягкими тенями и вдавленной панелью описания.' },
  { key: 'coverflow', title: '3. 3D CoverFlow (перспектива)', desc: 'Главный слайд по центру, соседние — повёрнуты в глубину с двух сторон.' },
  { key: 'glass', title: '4. Объёмное стекло (Glass)', desc: 'Полупрозрачное стекло с размытием на тёмном фоне со световыми пятнами.' },
  { key: 'luxury', title: '5. Премиум: бархат и золото', desc: 'Бордовый бархат, золотая окантовка и металлический бейдж скидки.' },
  { key: 'stack', title: '6. 3D-стопка слоёв', desc: 'Карточка лежит на цветной стопке следующих акций, объёмный текст скидки.' },
];

const VALID_KEYS = new Set<string>(PROMO_SLIDER_STYLES.map(s => s.key));
export function normalizeSliderStyle(v: any): PromoSliderStyle {
  return VALID_KEYS.has(String(v)) ? (v as PromoSliderStyle) : 'gloss';
}

// HTML из WYSIWYG -> чистый текст С переносами строк: <br> и концы абзацев/списков становятся \n,
// пробелы внутри строк нормализуются, пустые строки схлопываются. Ограничение по символам убрано — режется только визуально по строкам.
const htmlToLines = (html?: string | null): string => {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .split('\n')
    .map(line => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

const stripHtml = (html?: string | null) => htmlToLines(html);

function promoBadge(c: any) {
  return c.valueType === 'percent' ? `−${c.value}%` : `−${Number(c.value || 0).toLocaleString('ru-RU')} ₽`;
}
function promoDesc(c: any) {
  const txt = htmlToLines(c.description);
  if (txt) return txt;
  if (c.kind === 'promocode' && c.promoCode) return `Промокод ${c.promoCode} — примените его в корзине при оформлении заказа`;
  if (c.kind === 'category') return 'Скидка на выбранную категорию товаров и услуг';
  return 'Выгодное предложение в каталоге';
}
function promoPeriod(c: any) {
  return c.endAt ? `до ${new Date(c.endAt).toLocaleDateString('ru-RU')}` : 'Бессрочная';
}

// Текст описания с сохранением переносов строк и строгим лимитом в 3 строки (без вложенных тегов внутри clamp)
function DescText({ text, fontSize }: { text: string; fontSize: number }) {
  return (
    <div style={{
      whiteSpace: 'pre-line', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical',
      overflow: 'hidden', lineHeight: 1.25, fontSize, maxHeight: '3.75em',
    }}>{text}</div>
  );
}

interface Props {
  campaigns: any[];
  style: PromoSliderStyle;
  onAction?: (c: any) => void;
  previewMode?: boolean; // в превью высоты фиксированы под рамку телефона, на витрине — в vh (<= четверти экрана)
}

export default function VitrinePromoSlider({ campaigns, style: rawStyle, onAction, previewMode = false }: Props) {
  const style = normalizeSliderStyle(rawStyle);
  const [idx, setIdx] = useState(0);
  const touchStartX = useRef<number | null>(null);
  useEffect(() => { if (idx >= campaigns.length) setIdx(0); }, [campaigns.length, idx]);

  const count = campaigns.length;
  if (!count) return null;

  const cur = ((idx % count) + count) % count;
  const go = (next: number) => setIdx(((next % count) + count) % count);
  const handleAction = (c: any) => { if (onAction) onAction(c); };

  // Жесты свайпа влево/вправо
  const touchHandlers = {
    onTouchStart: (e: any) => { touchStartX.current = e.touches?.[0]?.clientX ?? null; },
    onTouchEnd: (e: any) => {
      if (touchStartX.current == null) return;
      const endX = e.changedTouches?.[0]?.clientX ?? touchStartX.current;
      const dx = touchStartX.current - endX;
      if (Math.abs(dx) > 35 && count > 1) go(cur + (dx > 0 ? 1 : -1));
      touchStartX.current = null;
    },
  };

  // Высоты карточек: на витрине в vh (общая высота блока с точками < 25vh), в превью — в px под ширину рамки телефона
  const cardH = (vh: string, px: number) => (previewMode ? `${px}px` : vh);

  const dots = (dark = false) => count > 1 ? (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 6, marginTop: previewMode ? 7 : '0.9vh' }}>
      {campaigns.map((c: any, i: number) => (
        <button
          key={c.id}
          type="button"
          aria-label={`Слайд ${i + 1}`}
          onClick={(e) => { e.stopPropagation(); go(i); }}
          style={{
            width: i === cur ? 20 : 7, height: 7, borderRadius: 4, border: 'none', padding: 0, cursor: 'pointer',
            background: i === cur ? (dark ? '#fff' : '#ef4444') : (dark ? 'rgba(255,255,255,0.4)' : '#cbd5e1'),
            transition: 'all 0.2s ease',
          }}
        />
      ))}
    </div>
  ) : null;

  const arrows = (dark = false) => count > 1 ? (
    <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
      <button type="button" aria-label="Предыдущая акция" onClick={(e) => { e.stopPropagation(); go(cur - 1); }}
        style={{ width: 26, height: 26, borderRadius: 8, border: dark ? '1px solid rgba(255,255,255,0.3)' : '1px solid var(--border-color, #ddd)', background: dark ? 'rgba(255,255,255,0.14)' : 'var(--bg-card, #fff)', color: dark ? '#fff' : 'var(--text-primary, #111)', fontSize: 15, cursor: 'pointer', padding: 0, lineHeight: 1 }}>‹</button>
      <button type="button" aria-label="Следующая акция" onClick={(e) => { e.stopPropagation(); go(cur + 1); }}
        style={{ width: 26, height: 26, borderRadius: 8, border: dark ? '1px solid rgba(255,255,255,0.3)' : '1px solid var(--border-color, #ddd)', background: dark ? 'rgba(255,255,255,0.14)' : 'var(--bg-card, #fff)', color: dark ? '#fff' : 'var(--text-primary, #111)', fontSize: 15, cursor: 'pointer', padding: 0, lineHeight: 1 }}>›</button>
    </div>
  ) : null;

  // ===== 3. CoverFlow — реальная 3D перспектива со всеми слайдами =====
  if (style === 'coverflow') {
    return (
      <div style={{ width: '100%', marginBottom: previewMode ? 0 : '1vh', flexShrink: 0, overflow: 'hidden', paddingTop: previewMode ? 4 : '0.5vh' }} {...touchHandlers}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 12px 4px' }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted, #888)', textTransform: 'uppercase', letterSpacing: '.05em' }}>🔥 Акции и скидки</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>{count > 1 && <span style={{ fontSize: 11, color: 'var(--text-muted, #888)' }}>{cur + 1} / {count}</span>}{arrows()}</div>
        </div>
        <div style={{ position: 'relative', width: '100%', height: cardH('18.5vh', 160), perspective: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', transformStyle: 'preserve-3d' }}>
          {campaigns.map((c: any, i: number) => {
            // смещение с учётом кольца
            let diff = i - cur;
            if (diff > count / 2) diff -= count;
            if (diff < -count / 2) diff += count;
            const abs = Math.abs(diff);
            const isCenter = diff === 0;
            const sidePalette = ['linear-gradient(135deg,#334155,#0f172a)', 'linear-gradient(135deg,#0ea5e9,#1d4ed8)', 'linear-gradient(135deg,#16a34a,#065f46)', 'linear-gradient(135deg,#7c3aed,#4c1d95)'];
            const transform = isCenter
              ? 'translateX(0px) rotateY(0deg) scale(1)'
              : `translateX(${diff * 72}%) rotateY(${diff > 0 ? -42 : 42}deg) scale(${Math.max(0.7, 1 - abs * 0.12)})`;
            return (
              <div
                key={c.id}
                onClick={(e) => { e.stopPropagation(); if (!isCenter) go(i); else handleAction(c); }}
                style={{
                  position: isCenter ? 'relative' : 'absolute',
                  width: '88%', maxWidth: previewMode ? '88%' : 560, height: '100%', borderRadius: 20, padding: '11px 16px', boxSizing: 'border-box',
                  color: '#fff', overflow: 'hidden', zIndex: 10 - abs, opacity: abs > 2 ? 0 : (isCenter ? 1 : 0.92),
                  transform, transition: 'transform 0.45s cubic-bezier(.2,.8,.2,1), opacity 0.35s ease',
                  background: isCenter ? 'linear-gradient(145deg, #ef4444 0%, #b91c1c 100%)' : sidePalette[i % sidePalette.length],
                  boxShadow: isCenter ? '0 18px 30px -10px rgba(185,28,28,0.6), inset 0 2px 0 rgba(255,255,255,0.4)' : '0 10px 20px rgba(0,0,0,0.25)',
                  cursor: 'pointer',
                }}
              >
                <div style={{ position: 'absolute', top: 0, left: '12%', right: '12%', height: 3, background: 'rgba(255,255,255,0.65)', borderRadius: 3 }} />
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ background: '#fff', color: '#dc2626', fontWeight: 900, fontSize: previewMode ? 19 : 22, padding: '2px 11px', borderRadius: 10, boxShadow: '0 4px 8px rgba(0,0,0,0.25)' }}>{promoBadge(c)}</span>
                  {c.cashbackPercent > 0 && <span style={{ fontSize: 11, fontWeight: 700, color: '#fde047' }}>+{c.cashbackPercent}% баллами</span>}
                </div>
                <div style={{ fontSize: previewMode ? 15 : 17, fontWeight: 800, marginTop: 7, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.title}</div>
                <div style={{ position: 'absolute', bottom: 9, left: 16, right: 16, fontSize: previewMode ? 10.5 : 11.5, color: 'rgba(255,255,255,0.95)', borderTop: '1px solid rgba(255,255,255,0.22)', paddingTop: 6, overflow: 'hidden' }}>
                  <DescText text={promoDesc(c)} fontSize={previewMode ? 10.5 : 11} />
                </div>
              </div>
            );
          })}
        </div>
        {dots()}
      </div>
    );
  }

  // ===== 6. 3D-стопка слоёв =====
  if (style === 'stack') {
    const layerColors = ['#fbbf24', '#fb7185', '#34d399'];
    return (
      <div style={{ width: '100%', margin: previewMode ? 0 : '0 0 1vh', padding: previewMode ? '4px 12px 0' : '0.4vh 12px 0', boxSizing: 'border-box', flexShrink: 0 }} {...touchHandlers}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4, padding: '0 2px' }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted, #888)', textTransform: 'uppercase', letterSpacing: '.05em' }}>🔥 Акции и скидки</span>
          {arrows()}
        </div>
        <div style={{ position: 'relative', height: cardH('19.5vh', 168) }}>
          {[2, 1].map(depth => {
            if (count <= depth) return null;
            const lIdx = (cur + depth) % count;
            const bg = layerColors[(lIdx) % layerColors.length];
            return (
              <div key={`l-${depth}`} style={{
                position: 'absolute', left: depth === 1 ? 8 : 18, right: depth === 1 ? 8 : 18,
                top: depth === 1 ? 8 : 15, height: previewMode ? 152 : '17.8vh', borderRadius: 20,
                background: bg, boxShadow: '0 6px 14px rgba(0,0,0,0.12)',
                transform: `rotate(${depth === 1 ? -1.5 : 2.2}deg)`, transition: 'all 0.35s ease',
              }} />
            );
          })}
          <div key={campaigns[cur].id} onClick={() => handleAction(campaigns[cur])} style={{
            position: 'relative', width: '100%', height: cardH('18vh', 158), borderRadius: 20, overflow: 'hidden', padding: previewMode ? '9px 14px' : '1.3vh 16px', boxSizing: 'border-box',
            background: 'linear-gradient(160deg, #ffffff 0%, #f1f5f9 100%)',
            boxShadow: '0 14px 24px -8px rgba(15,23,42,0.28), 0 3px 0 #cbd5e1, inset 0 1px 0 #fff', cursor: 'pointer',
            animation: 'promoCardIn 0.28s ease',
          }}>
            <style>{'@keyframes promoCardIn { from { opacity: 0.55; transform: translateX(10px) scale(0.98); } to { opacity: 1; transform: none; } }'}</style>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ fontSize: previewMode ? 33 : 36, fontWeight: 900, lineHeight: 1, color: '#ef4444', textShadow: '1px 1px 0 #b91c1c, 2px 2px 0 #b91c1c, 3px 3px 0 #b91c1c, 5px 6px 10px rgba(185,28,28,0.25)' }}>{promoBadge(campaigns[cur])}</div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: previewMode ? 14 : 15, fontWeight: 800, color: '#1e293b', lineHeight: 1.2, overflow: 'hidden', whiteSpace: 'nowrap' }}>{campaigns[cur].title}</div>
                {campaigns[cur].cashbackPercent > 0 && <span style={{ display: 'inline-block', marginTop: 4, fontSize: 11, fontWeight: 700, color: '#16a34a', background: '#dcfce7', padding: '2px 8px', borderRadius: 10 }}>+{campaigns[cur].cashbackPercent}% баллами</span>}
              </div>
            </div>
            <div style={{ position: 'absolute', bottom: 9, left: 14, right: 14, marginTop: 0, padding: '4px 9px', borderRadius: 11, background: '#f8fafc', border: '1px dashed #cbd5e1', fontSize: previewMode ? 10.5 : 11, color: '#475569', lineHeight: 1.3, overflow: 'hidden' }}>
              <DescText text={promoDesc(campaigns[cur])} fontSize={previewMode ? 10.5 : 11} />
            </div>
          </div>
        </div>
        {dots()}
      </div>
    );
  }

  // ===== 1, 2, 4, 5 — одиночный объёмный баннер на всю ширину =====
  const c = campaigns[cur];
  const keyAnim = <style>{'@keyframes promoCardIn { from { opacity: 0.6; transform: translateY(6px) scale(0.99); } to { opacity: 1; transform: none; } }'}</style>;

  if (style === 'glass') {
    return (
      <div style={{ width: '100%', position: 'relative', overflow: 'hidden', flexShrink: 0, marginBottom: previewMode ? 0 : '0.6vh', padding: previewMode ? '8px 14px' : '1vh 3.6vw', boxSizing: 'border-box',
        background: 'radial-gradient(circle at 20% 20%, #7c3aed, transparent 55%), radial-gradient(circle at 85% 80%, #f97316, transparent 55%), linear-gradient(135deg, #0f172a, #1e1b4b)' }} {...touchHandlers}>
        {keyAnim}
        <div onClick={() => handleAction(c)} key={c.id} style={{
          height: cardH('18.4vh', 160), borderRadius: 20, padding: previewMode ? '10px 14px' : '1.2vh 3.8vw', boxSizing: 'border-box',
          background: 'linear-gradient(135deg, rgba(255,255,255,0.22), rgba(255,255,255,0.08))',
          backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)',
          border: '1px solid rgba(255,255,255,0.4)', boxShadow: '0 14px 28px rgba(0,0,0,0.35), inset 0 2px 2px rgba(255,255,255,0.35)',
          cursor: 'pointer', animation: 'promoCardIn 0.28s ease', position: 'relative',
        }}>
          <div style={{ position: 'absolute', top: 0, left: '8%', right: '8%', height: 1.5, background: 'linear-gradient(90deg, transparent, #fff, transparent)', opacity: 0.8 }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={{ background: 'rgba(255,255,255,0.94)', color: '#7c3aed', fontWeight: 900, fontSize: previewMode ? 20 : 23, padding: '2px 12px', borderRadius: 13, boxShadow: '0 0 20px rgba(255,255,255,0.5)' }}>{promoBadge(c)}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {c.cashbackPercent > 0 && <span style={{ border: '1px solid rgba(134,239,172,0.7)', color: '#bbf7d0', background: 'rgba(22,163,74,0.25)', fontSize: 11.5, fontWeight: 700, padding: '5px 9px', borderRadius: 15 }}>+{c.cashbackPercent}% баллами</span>}
              {arrows(true)}
            </div>
          </div>
          <div style={{ color: '#fff', fontSize: previewMode ? 15 : 17, fontWeight: 800, marginTop: 7, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{c.title}</div>
          <div style={{ marginTop: 6, padding: '5px 9px', borderRadius: 11, background: 'rgba(15,23,42,0.28)', border: '1px solid rgba(255,255,255,0.14)', color: 'rgba(255,255,255,0.95)', fontSize: previewMode ? 10.5 : 11, lineHeight: 1.3, overflow: 'hidden' }}>
            <DescText text={promoDesc(c)} fontSize={previewMode ? 10.5 : 11} />
          </div>
        </div>
        {dots(true)}
      </div>
    );
  }

  const wrapCommon: CSSProperties = { width: '100%', marginBottom: previewMode ? 0 : '0.8vh', flexShrink: 0, boxSizing: 'border-box' };
  let cardStyle: CSSProperties = {};
  let badgeStyle: CSSProperties = {};
  let cashStyle: CSSProperties = {};
  let titleStyle: CSSProperties = {};
  let descStyle: CSSProperties = {};
  let wrapBg: CSSProperties = {};
  let wrapPadding: string = previewMode ? '8px 12px 2px' : '0.8vh 0 0';

  if (style === 'gloss') {
    wrapBg = { background: '#f4f6f8' }; // лёгкая подложка под тень, ширина карточки — на всю ширину
    cardStyle = {
      background: 'radial-gradient(120% 130% at 85% 0%, #ff9a3c 0%, transparent 55%), linear-gradient(135deg, #dc2626 0%, #ef4444 48%, #b91c1c 100%)',
      boxShadow: '0 12px 24px -8px rgba(220,38,38,0.5), 0 4px 0 #991b1b, inset 0 2px 0 rgba(255,255,255,0.5)',
      borderRadius: '0 0 20px 20px', position: 'relative', overflow: 'hidden', color: '#fff',
      height: cardH('18.4vh', 160), padding: previewMode ? '10px 16px' : '1.2vh 16px',
    };
    badgeStyle = { background: 'linear-gradient(180deg,#ffffff,#e2e8f0)', color: '#dc2626', fontWeight: 900, fontSize: previewMode ? 24 : 27, padding: '2px 13px', borderRadius: 13, boxShadow: '0 5px 0 #cbd5e1, 0 8px 16px rgba(0,0,0,0.25)' };
    cashStyle = { background: 'rgba(255,255,255,0.22)', border: '1px solid rgba(255,255,255,0.45)', color: '#fff', fontWeight: 700, fontSize: 11.5, padding: '5px 10px', borderRadius: 20 };
    titleStyle = { color: '#fff', fontSize: previewMode ? 16 : 18, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 800, marginTop: 7, textShadow: '0 2px 6px rgba(120,0,0,0.3)' };
    descStyle = { position: 'absolute', left: 0, right: 0, bottom: 0, padding: '6px 16px 8px', background: 'linear-gradient(180deg, rgba(0,0,0,0), rgba(60,0,0,0.6))', color: 'rgba(255,255,255,0.96)', fontSize: previewMode ? 10.5 : 11.5, lineHeight: 1.3, overflow: 'hidden' };
  } else if (style === 'neumorph') {
    wrapBg = { background: '#e6ebf0' };
    wrapPadding = previewMode ? '8px 14px 2px' : '0.8vh 3vw 0';
    cardStyle = {
      background: 'linear-gradient(145deg, #f5f8fb, #dde4ec)', borderRadius: 24, position: 'relative',
      boxShadow: '10px 12px 22px rgba(163,177,198,0.6), -8px -8px 18px rgba(255,255,255,0.95)',
      height: cardH('17.6vh', 160), padding: previewMode ? '10px 14px' : '1.2vh 16px', overflow: 'hidden',
    };
    badgeStyle = { background: 'linear-gradient(145deg,#f87171,#dc2626)', color: '#fff', fontWeight: 900, fontSize: previewMode ? 19 : 22, padding: '4px 14px', borderRadius: 15, boxShadow: '5px 6px 12px rgba(220,38,38,0.3), inset 0 2px 2px rgba(255,255,255,0.35)' };
    cashStyle = { background: '#e6ebf0', color: '#16a34a', fontWeight: 800, fontSize: 11.5, padding: '7px 11px', borderRadius: 13, boxShadow: 'inset 3px 3px 6px rgba(163,177,198,0.45), inset -3px -3px 6px rgba(255,255,255,0.9)' };
    titleStyle = { fontSize: previewMode ? 15 : 16.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 800, color: '#334155', marginTop: 8 };
    descStyle = { position: 'absolute', bottom: 10, left: 14, right: 14, marginTop: 0, background: '#e6ebf0', borderRadius: 12, padding: '5px 10px', fontSize: previewMode ? 10.5 : 11, color: '#64748b', lineHeight: 1.3, boxShadow: 'inset 3px 3px 6px rgba(163,177,198,0.35), inset -3px -3px 6px rgba(255,255,255,0.85)', overflow: 'hidden' };
  } else {
    // luxury
    wrapBg = { background: 'linear-gradient(180deg, #f8f6f2, #efeae1)' };
    wrapPadding = previewMode ? '7px 12px 2px' : '0.8vh 3vw 0';
    cardStyle = {
      background: 'radial-gradient(90% 100% at 90% 10%, rgba(245,197,66,0.18), transparent 60%), linear-gradient(135deg, #2b0a12 0%, #4c1120 55%, #21050b 100%)',
      boxShadow: '0 12px 26px -8px rgba(43,10,18,0.55), 0 0 0 1.5px #d4af37, inset 0 1px 0 rgba(255,230,150,0.35)',
      borderRadius: 20, position: 'relative', overflow: 'hidden', color: '#fff',
      height: cardH('18.2vh', 160), padding: previewMode ? '10px 15px' : '1.2vh 16px',
    };
    badgeStyle = { fontWeight: 900, fontSize: previewMode ? 22 : 25, padding: '2px 13px', borderRadius: 11, color: '#3b1d00', background: 'linear-gradient(135deg, #bf953f 0%, #fcf6ba 35%, #d4af37 65%, #b38728 100%)', boxShadow: '0 4px 0 #8a6a1c, 0 8px 16px rgba(0,0,0,0.4)' };
    cashStyle = { color: '#fde68a', fontSize: 11.5, fontWeight: 700, border: '1px solid rgba(212,175,55,0.45)', padding: '5px 9px', borderRadius: 14, background: 'rgba(212,175,55,0.08)' };
    titleStyle = { color: '#f8e8c2', fontSize: previewMode ? 15 : 17, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 800, marginTop: 7 };
    descStyle = { position: 'absolute', bottom: 8, left: 15, right: 15, color: '#e7d2a0', fontSize: previewMode ? 10.5 : 11, paddingTop: 6, borderTop: '1px solid rgba(212,175,55,0.25)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
  }

  return (
    <div style={{ ...wrapCommon, ...wrapBg }} {...touchHandlers}>
      <style>{'@keyframes promoCardIn { from { opacity: 0.6; transform: translateY(6px); } to { opacity: 1; transform: none; } }'}</style>
      <div style={{ padding: wrapPadding, position: 'relative' }}>
        {style !== 'gloss' && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 4 }}>{arrows(style === 'luxury')}</div>
        )}
        <div key={c.id} onClick={() => handleAction(c)} style={{ ...cardStyle, cursor: 'pointer', animation: 'promoCardIn 0.25s ease' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={badgeStyle}>{promoBadge(c)}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {c.cashbackPercent > 0 && <span style={cashStyle}>+{c.cashbackPercent}% баллами</span>}
              {style === 'gloss' ? arrows(true) : null}
            </div>
          </div>
          <div style={titleStyle}>{c.title}</div>
          <div style={descStyle}><DescText text={promoDesc(c)} fontSize={previewMode ? 10.5 : 11} /></div>
        </div>
      </div>
      <div style={{ ...wrapBg === undefined ? {} : { background: wrapBg.background } }}>{dots()}</div>
    </div>
  );
}
