// Панель выбора эмодзи/стикеров в композере чата (кнопка слева от микрофона).
// Вкладка «Эмодзи» — сетка по категориям; «Стикеры» — появятся после загрузки наборов.
import { useState } from 'react';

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
  // Наборы стикеров: просмотр всем, загрузка/удаление — админу
  packs?: StickerPack[];
  onSticker?: (path: string) => void;
  canManage?: boolean;
  onUploadPack?: (title: string, files: File[]) => void;
  onDeletePack?: (id: string) => void;
}

export function EmojiPicker({ onEmoji, packs, onSticker, canManage, onUploadPack, onDeletePack }: EmojiPickerProps) {
  const [tab, setTab] = useState<'emoji' | 'stickers'>('emoji');
  const [cat, setCat] = useState(0);
  const [packIdx, setPackIdx] = useState(0);
  const [packTitle, setPackTitle] = useState('');
  const [packFiles, setPackFiles] = useState<File[]>([]);
  const active = CATEGORIES[cat];
  const activePack = packs && packs.length ? packs[Math.min(packIdx, packs.length - 1)] : null;

  return (
    <div style={{
      position: 'absolute', bottom: 'calc(100% + 8px)', right: 0, zIndex: 1300,
      width: 332, maxWidth: 'calc(100vw - 24px)',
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
                <button key={e} onClick={() => onEmoji(e)} title={e}
                  style={{
                    background: 'none', border: 'none', cursor: 'pointer', fontSize: 21,
                    padding: '4px 0', borderRadius: 8, lineHeight: 1.2,
                  }}
                  onMouseEnter={ev => (ev.currentTarget.style.background = 'var(--bg-hover)')}
                  onMouseLeave={ev => (ev.currentTarget.style.background = '')}>
                  {e}
                </button>
              ))}
            </div>
          </div>
        </>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', height: 322 }}>
          {/* Выбор набора */}
          <div style={{ display: 'flex', gap: 2, padding: '6px 8px', borderBottom: '1px solid var(--border-color)', overflowX: 'auto', alignItems: 'center' }} className='no-scrollbar'>
            {(packs || []).map((p, i) => (
              <button key={p.id} onClick={() => setPackIdx(i)} title={canManage && onDeletePack ? `${p.title} — двойной клик удаляет` : p.title}
                onDoubleClick={() => { if (canManage && onDeletePack && confirm(`Удалить набор «${p.title}»?`)) onDeletePack(p.id); }}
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
                  <button key={s.id} onClick={() => onSticker?.(s.path)} title='Отправить стикер'
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                    onMouseEnter={ev => (ev.currentTarget.style.background = 'var(--bg-hover)')}
                    onMouseLeave={ev => (ev.currentTarget.style.background = '')}>
                    <img src={s.path} alt='' loading='lazy' style={{ width: 68, height: 68, objectFit: 'contain' }} />
                  </button>
                ))}
              </div>
            ) : (
              <div style={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, color: 'var(--text-muted)', fontSize: 13, textAlign: 'center' }}>
                <span style={{ fontSize: 40 }}>🎨</span>
                <div>Стикеров пока нет{canManage ? ' — загрузите первый набор ниже' : ''}</div>
              </div>
            )}
          </div>
          {/* Загрузка набора (только админ) */}
          {canManage && onUploadPack && (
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
