import type { CSSProperties } from 'react';

export type CampaignCardStyle = 'aurora' | 'neumorph' | 'glass' | 'ticket' | 'editorial' | 'neon';

export const CAMPAIGN_CARD_STYLES: { key: CampaignCardStyle; title: string; desc: string }[] = [
  { key: 'aurora', title: '1. Аврора 3D (яркий градиент)', desc: 'Объёмные карточки с переливом цветов, глянцевым бликом, белым бейджем скидки и матовой плашкой описания.' },
  { key: 'neumorph', title: '2. Неоморфизм (мягкий пластик)', desc: 'Мягкий рельеф и двойные тени, круглый медальон скидки слева и лаконичная приподнятая кнопка.' },
  { key: 'glass', title: '3. Стекло и свет (Glassmorphism)', desc: 'Полупрозрачное матовое стекло поверх цветных световых пятен с тонкой светящейся кромкой.' },
  { key: 'ticket', title: '4. Купон-билет (перфорация)', desc: 'Отрывной корешок с крупной скидкой, полукруглые вырезы, пунктир отрыва и чип промокода.' },
  { key: 'editorial', title: '5. Премиум-типографика', desc: 'Строгий минимализм: крупная цифра скидки, цветная верхняя полоса, тонкие разделители и чистая кнопка.' },
  { key: 'neon', title: '6. Тёмный неон (Cyber)', desc: 'Глубокий тёмный фон, светящаяся неоновая рамка, розовые и бирюзовые свечения и подсвеченная кнопка.' },
];

const VALID_CARD_STYLES = new Set<string>(CAMPAIGN_CARD_STYLES.map(s => s.key));
export function normalizeCampaignCardStyle(v: any): CampaignCardStyle {
  return VALID_CARD_STYLES.has(String(v)) ? (v as CampaignCardStyle) : 'aurora';
}

// WYSIWYG HTML -> текст с переносами строк (сохраняет разбиение по пунктам и абзацам)
function htmlToLines(html?: string | null): string {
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
}

function badgeOf(c: any): string {
  if (c.valueType === 'percent' && Number(c.value) > 0) return `−${c.value}%`;
  if (c.valueType === 'fixed' && Number(c.value) > 0) return `−${Number(c.value).toLocaleString('ru-RU')} ₽`;
  return c.promoCode || 'АКЦИЯ';
}

function descOf(c: any): string {
  const txt = htmlToLines(c.description);
  if (txt) return txt;
  if (c.kind === 'promocode' && c.promoCode) return `Промокод ${c.promoCode} — укажите его в корзине при оформлении заказа`;
  if (c.kind === 'category') return 'Скидка на выбранную категорию товаров и услуг каталога';
  return 'Выгодное специальное предложение в каталоге';
}

function periodOf(c: any): string {
  return c.endAt ? `до ${new Date(c.endAt).toLocaleDateString('ru-RU')}` : 'Бессрочная';
}

function ctaOf(c: any): string {
  if (c.kind === 'promocode') return 'Применить';
  if (c.kind === 'category' || c.categoryId) return 'В каталог';
  return 'Подробнее';
}

// Описание до 3 строк с сохранением переводов строк из WYSIWYG (без вложенных тегов внутри clamp)
function Desc3({ text, fontSize = 12.5, color, lineHeight = 1.28 }: { text: string; fontSize?: number; color: string; lineHeight?: number }) {
  return (
    <div style={{
      whiteSpace: 'pre-line', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical',
      overflow: 'hidden', lineHeight, fontSize, color, maxHeight: `${3 * lineHeight}em`, minHeight: `${3 * lineHeight}em`,
    }}>{text}</div>
  );
}

const oneLine: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

export interface ShowcaseProps {
  campaigns: any[];
  cardStyle?: string;
  onAction?: (c: any) => void;
  preview?: boolean;
}

export default function VitrineCampaignsShowcase({ campaigns, cardStyle: rawStyle, onAction, preview = false }: ShowcaseProps) {
  const cardStyle = normalizeCampaignCardStyle(rawStyle);
  if (!campaigns || !campaigns.length) return null;

  const handle = (c: any) => { if (!preview && onAction) onAction(c); };
  const list = preview ? campaigns.slice(0, 2) : campaigns;

  const renderCard = (c: any, idx: number) => {
    const key = `camp-${c.id || idx}-${idx}`;
    const desc = descOf(c);
    const badge = badgeOf(c);
    const cashback = Number(c.cashbackPercent || 0) > 0 ? `+${c.cashbackPercent}% баллами` : '';
    const dateStr = periodOf(c);
    const cta = ctaOf(c);
    const codeChip = c.promoCode ? (
      <span style={{ fontFamily: 'monospace', fontSize: 11, fontWeight: 700, letterSpacing: '0.03em' }}>{c.promoCode}</span>
    ) : null;

    if (cardStyle === 'aurora') {
      const themes = [
        { bg: 'linear-gradient(135deg, #ef4444 0%, #f97316 58%, #f59e0b 100%)', shadow: 'rgba(239,68,68,0.30)', accent: '#dc2626' },
        { bg: 'linear-gradient(135deg, #4f46e5 0%, #9333ea 55%, #ec4899 100%)', shadow: 'rgba(99,102,241,0.30)', accent: '#6d28d9' },
        { bg: 'linear-gradient(135deg, #059669 0%, #0d9488 55%, #06b6d4 100%)', shadow: 'rgba(13,148,136,0.30)', accent: '#0f766e' },
      ];
      const t = themes[idx % themes.length];
      return (
        <div key={key} onClick={() => handle(c)} style={{
          position: 'relative', overflow: 'hidden', borderRadius: 18, padding: 16, cursor: 'pointer',
          background: t.bg, boxShadow: `0 12px 26px ${t.shadow}, inset 0 1px 0 rgba(255,255,255,0.35)`,
          transition: 'transform .16s ease', height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column',
        }}>
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '55%', background: 'linear-gradient(180deg, rgba(255,255,255,0.22), rgba(255,255,255,0))', pointerEvents: 'none' }} />
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
            <span style={{ background: 'rgba(255,255,255,0.96)', color: t.accent, borderRadius: 12, padding: '3px 11px', fontSize: 18, fontWeight: 900, boxShadow: '0 4px 10px rgba(0,0,0,0.16)' }}>{badge}</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {cashback && <span style={{ background: 'rgba(255,255,255,0.22)', color: '#fff', borderRadius: 10, padding: '3px 9px', fontSize: 11, fontWeight: 700, backdropFilter: 'blur(6px)' }}>{cashback}</span>}
              {codeChip && <span style={{ background: 'rgba(0,0,0,0.2)', color: '#fff', borderRadius: 8, padding: '3px 8px' }}>{codeChip}</span>}
            </span>
          </div>
          <div style={{ position: 'relative', fontSize: 15.5, fontWeight: 800, color: '#fff', marginBottom: 8, ...oneLine, textShadow: '0 1px 3px rgba(0,0,0,0.18)' }}>{c.title}</div>
          <div style={{ position: 'relative', background: 'rgba(0,0,0,0.15)', borderRadius: 10, padding: '7px 10px', backdropFilter: 'blur(4px)', marginBottom: 10 }}>
            <Desc3 text={desc} fontSize={12} color="rgba(255,255,255,0.94)" />
          </div>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 'auto' }}>
            <span style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.85)', fontWeight: 500, whiteSpace: 'nowrap' }}>{dateStr}</span>
            <span style={{ background: '#fff', color: t.accent, borderRadius: 9, padding: '5px 12px', fontSize: 12, fontWeight: 800, boxShadow: '0 3px 8px rgba(0,0,0,0.15)', whiteSpace: 'nowrap', flexShrink: 0 }}>{cta}</span>
          </div>
        </div>
      );
    }

    if (cardStyle === 'neumorph') {
      return (
        <div key={key} onClick={() => handle(c)} style={{
          borderRadius: 22, padding: 16, cursor: 'pointer',
          background: 'linear-gradient(145deg, #ffffff 0%, #e9eef6 100%)',
          boxShadow: '9px 9px 22px rgba(163,177,198,0.38), -6px -6px 18px rgba(255,255,255,0.95), inset 0 1px 0 #ffffff',
          border: '1px solid rgba(255,255,255,0.7)', height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 10 }}>
            <div style={{
              width: 74, height: 74, borderRadius: '50%', flexShrink: 0,
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
              background: '#eef2f8', boxShadow: 'inset 4px 4px 9px rgba(163,177,198,0.45), inset -4px -4px 9px #ffffff',
            }}>
              <span style={{ fontSize: 19, fontWeight: 900, color: '#e11d48', lineHeight: 1.05 }}>{badge}</span>
              {cashback && <span style={{ fontSize: 9.5, fontWeight: 700, color: '#16a34a', marginTop: 3 }}>{cashback.replace(' баллами', '')} балл.</span>}
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 14.5, fontWeight: 800, color: '#1e293b', marginBottom: 4, ...oneLine }}>{c.title}</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {cashback && <span style={{ fontSize: 11, fontWeight: 700, color: '#15803d', background: '#dcfce7', padding: '2px 8px', borderRadius: 8 }}>{cashback}</span>}
                {codeChip && <span style={{ fontSize: 11, fontWeight: 700, color: '#475569', background: '#e2e8f0', padding: '2px 8px', borderRadius: 8 }}>{codeChip}</span>}
              </div>
            </div>
          </div>
          <div style={{ background: '#edf1f7', borderRadius: 14, padding: '8px 11px', boxShadow: 'inset 3px 3px 7px rgba(163,177,198,0.30), inset -3px -3px 7px #ffffff', marginBottom: 11 }}>
            <Desc3 text={desc} fontSize={12} color="#475569" />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 'auto' }}>
            <span style={{ fontSize: 11.5, color: '#64748b', fontWeight: 500, whiteSpace: 'nowrap' }}>{dateStr}</span>
            <span style={{ background: '#eef2f8', color: '#007AFF', borderRadius: 10, padding: '6px 13px', fontSize: 12, fontWeight: 700, boxShadow: '4px 4px 9px rgba(163,177,198,0.38), -3px -3px 8px #ffffff', whiteSpace: 'nowrap', flexShrink: 0 }}>{cta}</span>
          </div>
        </div>
      );
    }

    if (cardStyle === 'glass') {
      const glows = [
        ['#fb7185', '#38bdf8'], ['#a78bfa', '#34d399'], ['#fbbf24', '#f472b6'],
      ][idx % 3];
      return (
        <div key={key} onClick={() => handle(c)} style={{
          position: 'relative', overflow: 'hidden', borderRadius: 20, padding: 9, cursor: 'pointer',
          background: 'linear-gradient(140deg, #1e1b4b 0%, #1e293b 100%)',
          boxShadow: '0 14px 30px rgba(30,41,59,0.26)', height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column',
        }}>
          <div style={{ position: 'absolute', width: 150, height: 150, borderRadius: '50%', top: -40, left: -25, background: glows[0], filter: 'blur(32px)', opacity: 0.75, pointerEvents: 'none' }} />
          <div style={{ position: 'absolute', width: 150, height: 150, borderRadius: '50%', bottom: -55, right: -20, background: glows[1], filter: 'blur(32px)', opacity: 0.7, pointerEvents: 'none' }} />
          <div style={{
            position: 'relative', borderRadius: 14, padding: 14, flex: 1, boxSizing: 'border-box', display: 'flex', flexDirection: 'column',
            background: 'rgba(255,255,255,0.12)', backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)',
            border: '1px solid rgba(255,255,255,0.30)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.32)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 9, flexWrap: 'wrap' }}>
              <span style={{ background: 'rgba(255,255,255,0.92)', color: '#1e1b4b', borderRadius: 10, padding: '2px 10px', fontSize: 16, fontWeight: 900 }}>{badge}</span>
              <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {cashback && <span style={{ background: 'rgba(16,185,129,0.28)', border: '1px solid rgba(110,231,183,0.45)', color: '#d1fae5', borderRadius: 9, padding: '2px 8px', fontSize: 11, fontWeight: 700 }}>{cashback}</span>}
              </span>
            </div>
            <div style={{ fontSize: 15, fontWeight: 800, color: '#ffffff', marginBottom: 8, ...oneLine }}>{c.title}</div>
            <div style={{ marginBottom: 10 }}><Desc3 text={desc} fontSize={12} color="rgba(255,255,255,0.9)" /></div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 'auto' }}>
              <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.78)', whiteSpace: 'nowrap' }}>{dateStr}</span>
              <span style={{ background: 'rgba(255,255,255,0.20)', border: '1px solid rgba(255,255,255,0.38)', color: '#fff', borderRadius: 9, padding: '5px 11px', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0 }}>{cta}</span>
            </div>
          </div>
        </div>
      );
    }

    if (cardStyle === 'ticket') {
      const colors = ['#e11d48', '#2563eb', '#059669', '#7c3aed'];
      const accent = colors[idx % colors.length];
      return (
        <div key={key} onClick={() => handle(c)} style={{
          position: 'relative', display: 'flex', alignItems: 'stretch', borderRadius: 16, overflow: 'visible', cursor: 'pointer', height: '100%', boxSizing: 'border-box',
          background: 'var(--bg-card, #ffffff)', border: '1px solid rgba(15,23,42,0.09)',
          boxShadow: '0 6px 18px rgba(15,23,42,0.07)',
        }}>
          <div style={{
            width: 102, flexShrink: 0, borderRadius: '15px 0 0 15px', padding: '14px 10px',
            background: `linear-gradient(160deg, ${accent}, ${accent}cc)`, color: '#fff',
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 5,
          }}>
            <span style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', opacity: 0.85 }}>Купон</span>
            <span style={{ fontSize: badge.length > 6 ? 16 : 22, fontWeight: 900, lineHeight: 1.05, textAlign: 'center' }}>{badge}</span>
            {cashback && <span style={{ fontSize: 10, fontWeight: 700, textAlign: 'center', opacity: 0.95 }}>{cashback.replace(' баллами', '')} балл.</span>}
          </div>
          <div style={{ width: 0, borderLeft: '2px dashed rgba(148,163,184,0.55)', margin: '8px 0' }} />
          <div style={{ width: 18, height: 18, borderRadius: '50%', background: 'var(--bg-color, #f5f5f7)', border: '1px solid rgba(15,23,42,0.09)', position: 'absolute', left: 91, top: -10 }} />
          <div style={{ width: 18, height: 18, borderRadius: '50%', background: 'var(--bg-color, #f5f5f7)', border: '1px solid rgba(15,23,42,0.09)', position: 'absolute', left: 91, bottom: -10 }} />
          <div style={{ flex: 1, minWidth: 0, padding: '13px 14px 13px 14px', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 5 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: accent, whiteSpace: 'nowrap' }}>{cashback || 'Специальная акция'}</span>
              {codeChip && <span style={{ background: '#f1f5f9', color: '#0f172a', border: '1px dashed #94a3b8', borderRadius: 6, padding: '1px 7px', flexShrink: 0, whiteSpace: 'nowrap' }}>{codeChip}</span>}
            </div>
            <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-primary, #0f172a)', marginBottom: 6, ...oneLine }}>{c.title}</div>
            <div style={{ marginBottom: 9 }}><Desc3 text={desc} fontSize={12} color="var(--text-muted, #64748b)" /></div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderTop: '1px solid rgba(148,163,184,0.22)', paddingTop: 8, marginTop: 'auto' }}>
              <span style={{ fontSize: 11, color: 'var(--text-muted, #64748b)', whiteSpace: 'nowrap' }}>{dateStr}</span>
              <span style={{ fontSize: 12, fontWeight: 800, color: accent, whiteSpace: 'nowrap', flexShrink: 0 }}>{cta} →</span>
            </div>
          </div>
        </div>
      );
    }

    if (cardStyle === 'editorial') {
      const accentColors = ['#0f172a', '#b91c1c', '#1d4ed8', '#047857'];
      const topColor = accentColors[idx % accentColors.length];
      return (
        <div key={key} onClick={() => handle(c)} style={{
          borderRadius: 12, padding: 16, cursor: 'pointer',
          background: 'var(--bg-card, #ffffff)', border: '1px solid rgba(15,23,42,0.11)',
          borderTop: `4px solid ${topColor}`,
          boxShadow: '0 3px 10px rgba(15,23,42,0.04)',
          display: 'flex', flexDirection: 'column', height: '100%', boxSizing: 'border-box',
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 10 }}>
            <span style={{ fontSize: 32, fontWeight: 900, letterSpacing: '-0.03em', lineHeight: 1, color: 'var(--text-primary, #0f172a)' }}>{badge}</span>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-muted, #64748b)' }}>Акция</div>
              {cashback && <div style={{ fontSize: 11.5, fontWeight: 700, color: '#16a34a', marginTop: 3 }}>{cashback}</div>}
            </div>
          </div>
          <div style={{ borderTop: '1px solid var(--border-color, #e5e7eb)', paddingTop: 9 }}>
            <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--text-primary, #0f172a)', marginBottom: 6, ...oneLine }}>{c.title}</div>
            <div style={{ marginBottom: 10 }}><Desc3 text={desc} fontSize={12.5} color="var(--text-secondary, #475569)" /></div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 'auto' }}>
            <span style={{ fontSize: 11, color: 'var(--text-muted, #64748b)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{dateStr}{c.promoCode ? ` · ${c.promoCode}` : ''}</span>
            <span style={{ background: 'var(--text-primary, #0f172a)', color: 'var(--bg-card, #ffffff)', borderRadius: 8, padding: '6px 13px', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0 }}>{cta}</span>
          </div>
        </div>
      );
    }

    // neon — Тёмный неон Cyber
    return (
      <div key={key} onClick={() => handle(c)} style={{
        position: 'relative', overflow: 'hidden', borderRadius: 18, padding: 16, cursor: 'pointer',
        background: 'linear-gradient(155deg, #0b1120 0%, #171c36 100%)',
        border: '1px solid rgba(34,211,238,0.42)',
        boxShadow: '0 0 0 1px rgba(99,102,241,0.18), 0 12px 28px rgba(34,211,238,0.14), inset 0 0 26px rgba(99,102,241,0.08)',
        height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column',
      }}>
        <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 3, background: 'linear-gradient(90deg, #22d3ee, #e879f9, #22d3ee)' }} />
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 11, flexWrap: 'wrap' }}>
          <span style={{
            background: 'rgba(232,121,249,0.14)', color: '#f5d0fe', border: '1px solid rgba(232,121,249,0.55)',
            borderRadius: 10, padding: '3px 11px', fontSize: 16, fontWeight: 900, boxShadow: '0 0 14px rgba(232,121,249,0.28)',
          }}>{badge}</span>
          {cashback && <span style={{ color: '#67e8f9', fontSize: 11.5, fontWeight: 700, textShadow: '0 0 10px rgba(103,232,249,0.4)' }}>{cashback}</span>}
        </div>
        <div style={{ fontSize: 15, fontWeight: 800, color: '#ffffff', marginBottom: 8, ...oneLine }}>{c.title}</div>
        <div style={{ marginBottom: 10 }}><Desc3 text={desc} fontSize={12} color="#cbd5e1" /></div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 'auto' }}>
          <span style={{ fontSize: 11, color: '#94a3b8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{dateStr}{c.promoCode ? ` · ${c.promoCode}` : ''}</span>
          <span style={{ background: 'rgba(34,211,238,0.10)', border: '1px solid #22d3ee', color: '#22d3ee', borderRadius: 9, padding: '5px 12px', fontSize: 12, fontWeight: 700, boxShadow: '0 0 12px rgba(34,211,238,0.22)', whiteSpace: 'nowrap', flexShrink: 0 }}>{cta}</span>
        </div>
      </div>
    );
  };

  return (
    <div>
      {!preview && (
        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.04em', borderBottom: '1px solid var(--border-color)', paddingBottom: 6, marginBottom: 10 }}>Акции и скидки</div>
      )}
      <div style={{
        display: 'grid',
        gridTemplateColumns: preview ? 'minmax(0, 1fr)' : 'repeat(auto-fill, minmax(min(100%, 330px), 1fr))',
        gap: preview ? 10 : 14,
        alignItems: 'stretch',
      }}>
        {list.map((c, i) => <div key={`w-${c.id || i}`} style={{ minWidth: 0 }}>{renderCard(c, i)}</div>)}
      </div>
    </div>
  );
}
