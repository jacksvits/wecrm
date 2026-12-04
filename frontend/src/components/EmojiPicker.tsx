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

interface EmojiPickerProps {
  onEmoji: (emoji: string) => void;
  onOpenStickers?: () => void;
}

export function EmojiPicker({ onEmoji, onOpenStickers }: EmojiPickerProps) {
  const [tab, setTab] = useState<'emoji' | 'stickers'>('emoji');
  const [cat, setCat] = useState(0);
  const active = CATEGORIES[cat];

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
        <div style={{ height: 322, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 20, color: 'var(--text-muted)', fontSize: 13, textAlign: 'center' }}>
          <span style={{ fontSize: 42 }}>🎨</span>
          <div>Здесь появятся стикеры.<br />Пока отправляйте изображения обычным вложением.</div>
          {onOpenStickers && (
            <button onClick={onOpenStickers}
              style={{
                background: 'var(--accent, #2e7d6b)', border: 'none', color: '#fff', cursor: 'pointer',
                fontFamily: 'inherit', fontSize: 13, fontWeight: 600, padding: '8px 14px', borderRadius: 10,
              }}>
              Загрузить стикеры…
            </button>
          )}
        </div>
      )}
    </div>
  );
}
