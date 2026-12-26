// Панель выбора эмодзи/стикеров в композере чата (кнопка слева от микрофона).
// Вкладка «Эмодзи» — сетка по категориям; «Стикеры» — появятся после загрузки наборов.
import { useLayoutEffect, useRef, useState } from 'react';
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

export function EmojiPicker({ onEmoji, packs, onSticker, canManage, onUploadPack, onDeletePack }: EmojiPickerProps) {
  const isMobile = useIsMobile();
  const rootRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<'emoji' | 'stickers'>('emoji');
  const [cat, setCat] = useState(0);
  const [packIdx, setPackIdx] = useState(0);
  const [packTitle, setPackTitle] = useState('');
  const [packFiles, setPackFiles] = useState<File[]>([]);
  const [mobilePos, setMobilePos] = useState<{ left: number; bottom: number } | null>(null);
  // Загрузка и удаление наборов — только админ и только на десктопе
  const canEditPacks = !!canManage && !isMobile;
  const active = CATEGORIES[cat];
  const activePack = packs && packs.length ? packs[Math.min(packIdx, packs.length - 1)] : null;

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
          {isMobile ? (
            /* Мобильная версия: единая лента сверху вниз, сгруппированная по наборам, без вкладок и загрузки */
            <div style={{ flex: 1, overflowY: 'auto', maxHeight: '52vh', WebkitOverflowScrolling: 'touch' as any, padding: '4px 12px 12px', overscrollBehavior: 'contain' }} className='no-scrollbar'>
              {(packs || []).length ? (packs || []).map(p => (
                <div key={p.id}>
                  <div style={{
                    position: 'sticky', top: -4, zIndex: 1, margin: '0 -2px', padding: '9px 2px 6px',
                    background: 'var(--bg-card)', fontSize: 12, fontWeight: 700, color: 'var(--text-primary)',
                    borderBottom: '1px solid var(--border-color)',
                  }}>
                    {p.title} <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>({p.stickers.length})</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, paddingTop: 8 }}>
                    {p.stickers.map(s => (
                      <button key={s.id} onClick={() => onSticker?.(s.path)} title='Отправить стикер' className='emoji-cell'
                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        {(s.path || '').endsWith('.tgs') ? (
                          <LottieSticker path={s.path} size={68} />
                        ) : (
                          <img src={s.path} alt='' loading='lazy' style={{ width: 68, height: 68, objectFit: 'contain' }} />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )) : (
                <div style={{ height: 180, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, color: 'var(--text-muted)', fontSize: 13, textAlign: 'center' }}>
                  <span style={{ fontSize: 40 }}>🎨</span>
                  <div>Стикеров пока нет</div>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Десктоп: выбор набора вкладками */}
              <div style={{ display: 'flex', gap: 2, padding: '6px 8px', borderBottom: '1px solid var(--border-color)', overflowX: 'auto', alignItems: 'center' }} className='no-scrollbar'>
                {(packs || []).map((p, i) => (
                  <button key={p.id} onClick={() => setPackIdx(i)} title={canEditPacks && onDeletePack ? `${p.title} — двойной клик удаляет` : p.title}
                    onDoubleClick={() => { if (canEditPacks && onDeletePack && confirm(`Удалить набор «${p.title}»?`)) onDeletePack(p.id); }}
                    style={{
                      background: i === packIdx ? 'var(--bg-hover)' : 'none', border: 'none', cursor: 'pointer',
                      fontSize: 12, fontWeight: i === packIdx ? 700 : 500, padding: '5px 10px', borderRadius: 8,
                      color: i === packIdx ? 'var(--text-primary)' : 'var(--text-muted)', flexShrink: 0, fontFamily: 'inherit',
                    }}>
                    {p.title}
                  </button>
                ))}
                {!packs?.length && (
                  <span style={{ fontSize: 12, color: 'var(--text-muted)', padding: '5px 8px' }}>Наборов пока нет</span>
                )}
              </div>
              {/* Сетка стикеров */}
              <div style={{ flex: 1, overflowY: 'auto', padding: '10px 12px' }} className='no-scrollbar'>
                {activePack ? (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                    {activePack.stickers.map(s => (
                      <button key={s.id} onClick={() => onSticker?.(s.path)} title='Отправить стикер' className='emoji-cell'
                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        {(s.path || '').endsWith('.tgs') ? (
                          <LottieSticker path={s.path} size={68} />
                        ) : (
                          <img src={s.path} alt='' loading='lazy' style={{ width: 68, height: 68, objectFit: 'contain' }} />
                        )}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, color: 'var(--text-muted)', fontSize: 13, textAlign: 'center' }}>
                    <span style={{ fontSize: 40 }}>🎨</span>
                    <div>Стикеров пока нет{canEditPacks ? ' — загрузите первый набор ниже' : ''}</div>
                  </div>
                )}
              </div>
              {/* Загрузка набора — только админ с десктопа */}
              {canEditPacks && onUploadPack && (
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
            </>
          )}
        </div>
      )}
    </div>
  );
}
