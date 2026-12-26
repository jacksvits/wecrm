// Панель выбора эмодзи/стикеров в композере чата (кнопка слева от микрофона).
// Вкладка «Эмодзи» — сетка по категориям; «Стикеры» — единая лента по наборам (на мобильном без управления наборами).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LottieSticker } from './LottieSticker';
import { useIsMobile } from '../hooks/useIsMobile';

interface Category {
  icon: string;
  label: string;
  emojis: string[];
}

const CATEGORIES: Category[] = [
  {
    icon: '😀', label: 'Эмоции', emojis: [
      '😀','😃','😄','😁','😆','😅','🤣','😂','🙂','🙃','😉','😊','😇','🥰','😍','🤩',
      '😘','😗','😚','😙','🥲','😋','😛','😜','🤪','😝','🤑','🤗','🤭','🤫','🤔','🫡','🤐',
      '🤨','😐','😑','😶','🫥','😏','😒','🙄','😬','😌','😔','😪','🤤','😴','😷','🤒',
    ],
  },
  {
    icon: '👍', label: 'Жесты', emojis: [
      '👍','👎','👌','✌️','🤞','🤟','🤘','🤙','👈','👉','👆','👇','☝️','✋','🤚','🖐',
      '🖖','👋','🤏','💪','🙏','✍️','🤝','💅','👏','🙌','🫶','👐','🤲','🫱','🫲','👊','✊',
    ],
  },
  {
    icon: '🐻', label: 'Животные', emojis: [
      '🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🙈',
      '🙉','🙊','🐒','🐔','🐧','🐦','🐤','🦆','🦅','🦉','🦇','🐺','🐗','🐴','🦄','🐝',
    ],
  },
  {
    icon: '🍔', label: 'Еда', emojis: [
      '🍏','🍎','🍐','🍊','🍋','🍌','🍉','🍇','🍓','🫐','🍈','🍒','🍑','🥭','🍍','🥥',
      '🥝','🍅','🍆','🥑','🥦','🥬','🥒','🌶','🫑','🌽','🥕','🫒','🧄','🧅','🥔','🍠',
    ],
  },
  {
    icon: '⚽', label: 'Спорт', emojis: [
      '⚽','🏀','🏈','⚾','🥎','🎾','🏐','🏉','🥏','🎱','🏓','🏸','🏒','🏑','🥍','🏏',
      '🥅','⛳','🪁','🏹','🎣','🤿','🥊','🥋','🎽','🛹','🛼','🛷','⛸️','🥌','🎿','⛷️',
    ],
  },
  {
    icon: '🚗', label: 'Транспорт', emojis: [
      '🚗','🚕','🚙','🚌','🚎','🏎️','🚓','🚑','🚒','🚐','🛻','🚚','🚛','🚜','🛴','🚲',
      '🛵','🏍️','🛺','🚨','🚔','🚍','🚘','🚖','🚡','🚠','🚟','🚃','🚋','🚞','🚝','🚄',
    ],
  },
  {
    icon: '💡', label: 'Предметы', emojis: [
      '💡','🔦','🕯️','📱','📲','💻','⌨️','🖥️','🖨️','🖱️','🖲️','🕹️','💽','💾','💿','📀',
      '📼','📷','📸','📹','🎥','📽️','🎞️','📞','☎️','📟','📠','📺','📻','🎙️','🔧','🔨',
    ],
  },
  {
    icon: '❤️', label: 'Символы', emojis: [
      '❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','❣️','💕','💞','💓','💗','💖',
      '💘','💝','💟','💯','✨','🔥','🎉','🎊','🎈','🎁','🏆','🥇','🥈','🥉','⚡','☀️',
    ],
  },
];

export interface StickerPack {
  id: string;
  title: string;
  stickers: { id: string; path: string }[];
}

interface EmojiPickerProps {
  onEmoji: (emoji: string) => void;
  // Наборы стикеров: просмотр всем, загрузка/удаление — только админу с десктопа
  packs?: StickerPack[];
  onSticker?: (path: string) => void;
  canManage?: boolean;
  onUploadPack?: (title: string, files: File[]) => void;
  onDeletePack?: (id: string) => void;
}

// Секция набора в ленте стикеров: отрисовывается лениво, когда секция приближается к экрану.
// Статичные превью остаются смонтированными после первой отрисовки — без перерисовок при прокрутке.
function PackFeedSection({ pack, onSticker, showDelete, onDelete }: {
  pack: StickerPack;
  onSticker?: (path: string) => void;
  showDelete?: boolean;
  onDelete?: (id: string) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const approxRows = Math.max(1, Math.ceil(pack.stickers.length / 4));
  const minHeight = 44 + approxRows * 80;

  useEffect(() => {
    if (visible) return;
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) {
        setVisible(true);
        io.disconnect();
      }
    }, { rootMargin: '320px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  return (
    <div ref={wrapRef}>
      <div style={{
        position: 'sticky', top: -4, zIndex: 1, margin: '0 -2px', padding: '9px 2px 6px',
        background: 'var(--bg-card)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
        borderBottom: '1px solid var(--border-color)',
      }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {pack.title} <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>({pack.stickers.length})</span>
        </span>
        {showDelete && onDelete && (
          <button onClick={() => { if (confirm(`Удалить набор «${pack.title}»?`)) onDelete(pack.id); }}
            title={`Удалить набор «${pack.title}»`}
            style={{
              background: 'none', border: '1px solid var(--border-color)', cursor: 'pointer', color: 'var(--text-muted)',
              fontSize: 11, padding: '2px 7px', borderRadius: 6, fontFamily: 'inherit', flexShrink: 0,
            }}>
            Удалить
          </button>
        )}
      </div>
      {visible ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, paddingTop: 8 }}>
          {pack.stickers.map(s => (
            <button key={s.id} onClick={() => onSticker?.(s.path)} title='Отправить стикер' className='emoji-cell'
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {(s.path || '').endsWith('.tgs') ? (
                <LottieSticker path={s.path} size={68} static />
              ) : (
                <img src={s.path} alt='' loading='lazy' decoding='async' style={{ width: 68, height: 68, objectFit: 'contain' }} />
              )}
            </button>
          ))}
        </div>
      ) : (
        <div style={{ minHeight: minHeight - 44 }} />
      )}
    </div>
  );
}

export function EmojiPicker({ onEmoji, packs, onSticker, canManage, onUploadPack, onDeletePack }: EmojiPickerProps) {
  const isMobile = useIsMobile();
  const rootRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<'emoji' | 'stickers'>('emoji');
  const [cat, setCat] = useState(0);
  const [packTitle, setPackTitle] = useState('');
  const [packFiles, setPackFiles] = useState<File[]>([]);
  const [mobilePos, setMobilePos] = useState<{ left: number; bottom: number } | null>(null);
  // Загрузка и удаление наборов — только админ и только на десктопе
  const canEditPacks = !!canManage && !isMobile;
  const active = CATEGORIES[cat];

  // На мобильном панель раскрываем по ширине экрана с полями 12px и ровно над композером —
  // иначе панель шириной 332px, привязанная к правой кнопке, уезжает за левый край экрана.
  useLayoutEffect(() => {
    if (!isMobile) { setMobilePos(null); return; }
    const update = () => {
      const parent = rootRef.current?.parentElement;
      if (!parent) return;
      const r = parent.getBoundingClientRect();
      setMobilePos({ left: 12, bottom: Math.max(8, window.innerHeight - r.top + 8) });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [isMobile]);

  const panelPos: React.CSSProperties = isMobile
    ? { position: 'fixed', left: mobilePos?.left ?? 12, bottom: mobilePos?.bottom ?? 160, width: 'calc(100vw - 24px)', maxWidth: 480 }
    : { position: 'absolute', bottom: 'calc(100% + 8px)', right: 0, width: 332, maxWidth: 'calc(100vw - 24px)' };

  return (
    <div ref={rootRef} style={{
      ...panelPos, zIndex: 1300,
      background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 16,
      boxShadow: '0 12px 40px rgba(0,0,0,0.35)', overflow: 'hidden',
      display: 'flex', flexDirection: 'column',
    }}>
      {/* Вкладки */}
      <div style={{ display: 'flex', borderBottom: '1px solid var(--border-color)' }}>
        {([['emoji', 'Эмодзи'], ['stickers', 'Стикеры']] as const).map(([t, label]) => (
          <button key={t} onClick={() => setTab(t)}
            style={{
              flex: 1, background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit',
              fontSize: 13, fontWeight: 700, padding: '10px 0',
              color: tab === t ? 'var(--text-primary)' : 'var(--text-muted)',
              borderBottom: tab === t ? '2px solid var(--accent, #2e7d6b)' : '2px solid transparent',
            }}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'emoji' ? (
        <>
          {/* Категории */}
          <div style={{
            display: 'flex', gap: 2, padding: '6px 8px',
            borderBottom: '1px solid var(--border-color)', overflowX: 'auto',
          }} className='no-scrollbar'>
            {CATEGORIES.map((c, i) => (
              <button key={c.label} title={c.label} onClick={() => setCat(i)}
                style={{
                  background: i === cat ? 'var(--bg-hover)' : 'none', border: 'none', cursor: 'pointer',
                  fontSize: 17, padding: '3px 7px', borderRadius: 8, flexShrink: 0,
                }}>
                {c.icon}
              </button>
            ))}
          </div>
          {/* Сетка эмодзи */}
          <div style={{ overflowY: 'auto', height: 264, padding: '6px 10px 10px' }} className='no-scrollbar'>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', padding: '4px 2px 6px', textTransform: 'uppercase', letterSpacing: 0.4 }}>
              {active.label}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)' }}>
              {active.emojis.map(e => (
                <button key={e} onClick={() => onEmoji(e)} title={e} className='emoji-cell'
                  style={{
                    background: 'none', border: 'none', cursor: 'pointer', fontSize: 21,
                    padding: '4px 0', borderRadius: 8, lineHeight: 1.2,
                  }}>
                  {e}
                </button>
              ))}
            </div>
          </div>
        </>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', height: isMobile ? 'auto' : 322, maxHeight: isMobile ? '62vh' : undefined }}>
          {/* Единая лента сверху вниз по наборам — и на мобильном, и на десктопе */}
          <div style={{ flex: 1, overflowY: 'auto', maxHeight: isMobile ? '52vh' : undefined, WebkitOverflowScrolling: 'touch' as any, padding: '4px 12px 12px', overscrollBehavior: 'contain' }} className='no-scrollbar'>
            {(packs || []).length ? (packs || []).map(p => (
              <PackFeedSection
                key={p.id}
                pack={p}
                onSticker={onSticker}
                showDelete={!isMobile && canEditPacks}
                onDelete={!isMobile && canEditPacks ? onDeletePack : undefined}
              />
            )) : (
              <div style={{ height: isMobile ? 180 : '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, color: 'var(--text-muted)', fontSize: 13, textAlign: 'center', minHeight: isMobile ? undefined : 200 }}>
                <span style={{ fontSize: 40 }}>🎨</span>
                <div>Стикеров пока нет{!isMobile && canEditPacks ? ' — загрузите первый набор ниже' : ''}</div>
              </div>
            )}
          </div>
          {/* Загрузка набора — только админ с десктопа */}
          {!isMobile && canEditPacks && onUploadPack && (
            <div style={{ borderTop: '1px solid var(--border-color)', padding: '8px 10px', display: 'flex', gap: 6, alignItems: 'center' }}>
              <input value={packTitle} onChange={e => setPackTitle(e.target.value)} placeholder='Название набора'
                style={{ flex: '0 0 110px', background: 'var(--bg-hover)', border: '1px solid var(--border-color)', borderRadius: 8, padding: '6px 8px', color: 'var(--text-primary)', fontSize: 12, outline: 'none' }} />
              <input type='file' multiple accept='image/*' id='sticker-pack-input'
                onChange={e => setPackFiles(Array.from(e.target.files || []))}
                style={{ display: 'none' }} />
              <label htmlFor='sticker-pack-input'
                style={{ fontSize: 12, color: 'var(--text-muted)', cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 90 }}>
                {packFiles.length ? `Выбрано: ${packFiles.length}` : 'Выбрать файлы'}
              </label>
              <button
                onClick={() => {
                  if (!packFiles.length) return;
                  onUploadPack(packTitle.trim() || 'Набор стикеров', packFiles);
                  setPackTitle(''); setPackFiles([]);
                  const inp = document.getElementById('sticker-pack-input') as HTMLInputElement | null;
                  if (inp) inp.value = '';
                }}
                disabled={!packFiles.length}
                style={{
                  background: 'var(--accent, #2e7d6b)', border: 'none', color: '#fff', cursor: packFiles.length ? 'pointer' : 'default',
                  fontFamily: 'inherit', fontSize: 12, fontWeight: 600, padding: '7px 12px', borderRadius: 8, opacity: packFiles.length ? 1 : 0.5,
                }}>
                Загрузить
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
