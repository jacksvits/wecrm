// Единый плеер звуковых уведомлений: отдельные звуки для сообщений и задач.
// Раньше каждый компонент создавал свой Audio и молча глотал ошибки play() —
// из-за политики autoplay мобильных браузеров звуки не воспроизводились вообще.
// Разблокировка: первый клик/касание «прогревает» аудио внутри пользовательского
// жеста — после этого браузер разрешает play() и на SSE-событиях.

const DEFAULT_SOUNDS = { message: '/icq-message.mp3', task: '/new-task.mp3' } as const;
type SoundKind = keyof typeof DEFAULT_SOUNDS;

const players: Partial<Record<SoundKind, HTMLAudioElement>> = {};

function getPlayer(kind: SoundKind): HTMLAudioElement {
  if (!players[kind]) {
    const a = new Audio(DEFAULT_SOUNDS[kind]);
    a.preload = 'auto';
    a.volume = 0.5;
    players[kind] = a;
  }
  return players[kind]!;
}

// Разблокировка autoplay первым жестом пользователя (iOS Safari / PWA и др.).
// ВАЖНО: «разогреваем» именно ОБЩИЕ плееры — на iOS autoplay разблокируется
// только для конкретного элемента, отдельный бесшумный файл не помог бы.
// Играем их с нулевой громкостью: жест засчитывается, щелчка не слышно.
export function initSoundUnlock() {
  const unlock = () => {
    (Object.keys(DEFAULT_SOUNDS) as SoundKind[]).forEach((kind) => {
      const a = getPlayer(kind);
      a.volume = 0;
      a.play()
        .then(() => { a.pause(); a.currentTime = 0; a.volume = 0.5; })
        .catch(() => { a.volume = 0.5; });
    });
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
    window.removeEventListener('touchstart', unlock);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
  window.addEventListener('touchstart', unlock);
}

function play(kind: SoundKind, enabled: boolean | undefined, customUrl?: string | null) {
  if (enabled === false) return;
  const a = getPlayer(kind);
  const src = customUrl || DEFAULT_SOUNDS[kind];
  // Свой звук: подменяем src плеера (дефолтный не трогаем)
  if (a.src !== new URL(src, window.location.origin).href) a.src = src;
  // Принудительно возвращаем громкость: защита от гонки, когда звук пришёл
  // посреди «разогрева» с нулевой громкостью (иначе играл бы тишину)
  a.volume = 0.5;
  a.currentTime = 0;
  a.play().catch((e) => console.warn('[sound] play blocked:', e?.name || e));
}

// Звук нового сообщения (общий чат, обсуждения задач, внешние каналы).
export function playMessageSound(enabled?: boolean, customUrl?: string | null) {
  play('message', enabled, customUrl);
}

// Звук новой задачи (назначение, изменения).
export function playTaskSound(enabled?: boolean, customUrl?: string | null) {
  play('task', enabled, customUrl);
}

// Обратная совместимость: раньше все звуки шли через одну функцию
export const playNotificationSound = playMessageSound;
