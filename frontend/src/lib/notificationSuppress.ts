// Подавление уведомлений, пока соответствующая переписка открыта на экране.
// TaskDetail регистрирует просматриваемое обсуждение задачи. Пока контекст активен
// и вкладка браузера видима и в фокусе, useNotifications не показывает такие
// уведомления (без звука, без попадания в список колокольчика и счётчик —
// сообщение и так сразу приходит в открытый чат через realtime-широковещание).

const viewingTaskDiscussions = new Set<string>();

// Монтирование GlobalChat (страница /chat или плавающее окно). Пока чат
// открыт, глобальный слушатель useChatSound молчит — звук играет сам чат,
// иначе сообщение прозвучало бы дважды
let globalChatOpenCount = 0;
export function startGlobalChatSession(): () => void {
  globalChatOpenCount += 1;
  return () => {
    globalChatOpenCount = Math.max(0, globalChatOpenCount - 1);
  };
}
export function isGlobalChatOpen(): boolean {
  return globalChatOpenCount > 0;
}

// Открытая на экране комната чата (страница /chat / панель поддержки).
// Пока комната просматривается, пилюля «Чат» на её новые сообщения не
// мигнет: сообщение и так сразу падает в открытую ленту, а после автопрочтения
// придёт chat_read — вот тогда счётчик и пересчитается
const viewingChatRooms = new Set<string>();
export function startViewingChatRoom(chatId: string): () => void {
  viewingChatRooms.add(chatId);
  return () => {
    viewingChatRooms.delete(chatId);
  };
}
export function isViewingChatRoom(chatId: string): boolean {
  return viewingChatRooms.has(chatId);
}

// Для «Поддержки организаций» chatId дополняется slug tenant'а: один и тот же
// идентификатор не может подавить уведомление другой организации.
const viewingSupportRooms = new Set<string>();
export function startViewingSupportRoom(slug: string, chatId: string): () => void {
  const key = `${slug}:${chatId}`;
  viewingSupportRooms.add(key);
  const stopChatViewing = startViewingChatRoom(chatId);
  return () => {
    viewingSupportRooms.delete(key);
    stopChatViewing();
  };
}

// Просматриваемый контекст глушит уведомления только когда пользователь
// действительно смотрит на экран: вкладка видима и окно в фокусе.
// В свёрнутой вкладке или другом окне звук/счётчик работают как обычно.
function isActuallyViewing(): boolean {
  if (typeof document === 'undefined') return false;
  return document.visibilityState === 'visible' && document.hasFocus();
}

// Регистрирует просматриваемое обсуждение задачи; возвращает функцию остановки
export function startViewingTaskDiscussion(taskId: string): () => void {
  viewingTaskDiscussions.add(taskId);
  return () => {
    viewingTaskDiscussions.delete(taskId);
  };
}

// Уведомление о комментарии в обсуждении задачи, которое пользователь
// прямо сейчас смотрит на экране, — не показываем совсем
export function isNotificationSuppressed(notification: {
  type?: string;
  entityType?: string | null;
  entityId?: string | null;
}): boolean {
  if (!isActuallyViewing()) return false;
  if (
    notification.type === 'comment' &&
    notification.entityType === 'task' &&
    notification.entityId &&
    viewingTaskDiscussions.has(notification.entityId)
  ) {
    return true;
  }
  if (
    notification.type === 'comment' &&
    notification.entityType === 'support_chat' &&
    notification.entityId &&
    viewingSupportRooms.has(notification.entityId)
  ) {
    return true;
  }
  return false;
}
