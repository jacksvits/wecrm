// ===== Плагин «Авито сообщения»: переписка с покупателями -> задачи с обсуждением =====
// По образцу vk-community/processor.ts: новый диалог = задача, сообщения = комментарии.
// API: GET  /messenger/v1/accounts/{user_id}/chats — чаты аккаунта
//      GET  /messenger/v1/accounts/{user_id}/chats/{chat_id}/messages — сообщения чата
//      POST /messenger/v1/accounts/{user_id}/chats/{chat_id}/messages — отправка
// Требует пользовательский токен (getAvitoUserToken из lib/avito.js).
import { prisma } from './prisma.js';
import { getAvitoUserToken, getAvitoAccountId } from './avito.js';
import { getDefaultTaskAssigneeIds } from './task-defaults.js';

const AVITO_MSG_API = 'https://api.avito.ru/messenger/v1';

async function avitoMsgApi(method: string, path: string, body?: any): Promise<any> {
  const token = await getAvitoUserToken();
  const res = await fetch(`${AVITO_MSG_API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data: any = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data?.error?.description || data?.error?.code || data?.message || '';
    throw new Error(`Авито мессенджер ${method} ${path}: HTTP ${res.status} ${msg}`.trim());
  }
  return data;
}

/** Список чатов аккаунта */
async function getAvitoChats(accountId: string): Promise<any[]> {
  const data = await avitoMsgApi('GET', `/accounts/${accountId}/chats?per_page=100`);
  return data?.chats || [];
}

/** Сообщения чата (последние limit) */
async function getAvitoChatMessages(accountId: string, chatId: string, limit = 50): Promise<any[]> {
  const data = await avitoMsgApi('GET', `/accounts/${accountId}/chats/${chatId}/messages?limit=${limit}`);
  return data?.messages || [];
}

/** Отправить сообщение в чат Авито */
export async function sendAvitoMessage(accountId: string, chatId: string, text: string): Promise<void> {
  await avitoMsgApi('POST', `/accounts/${accountId}/chats/${chatId}/messages`, { text });
}

function msgText(m: any): string {
  if (m?.content?.text) return String(m.content.text);
  if (m?.type === 'image') return '[изображение]';
  if (m?.type === 'link') return '[ссылка]';
  return `[${m?.type || 'сообщение'}]`;
}

/**
 * Один цикл опроса: непрочитанные чаты -> новые сообщения -> задача + обсуждение.
 * Исполнитель задачи — defaultAssigneeId из настроек плагина «Авито сообщения».
 */
export async function pollAvitoMessages(): Promise<{ chats: number; messages: number; tasks: number; errors: string[] }> {
  const settings = await prisma.avitoMessagesSettings.findFirst({ orderBy: { createdAt: 'asc' } });
  if (!settings?.isActive) return { chats: 0, messages: 0, tasks: 0, errors: [] };

  const summary = { chats: 0, messages: 0, tasks: 0, errors: [] as string[] };
  const accountId = await getAvitoAccountId();
  const chats = await getAvitoChats(accountId);

  const firstUser = await prisma.user.findFirst({ orderBy: { createdAt: 'asc' } });
  const defaultAssigneeIds = [
    ...new Set([
      ...(settings.defaultAssigneeId ? [settings.defaultAssigneeId] : []),
      ...(await getDefaultTaskAssigneeIds()),
    ]),
  ].filter(Boolean);
  const authorId = settings.defaultAssigneeId || firstUser?.id;

  for (const chat of chats) {
    const chatId = String(chat?.id ?? '');
    if (!chatId) continue;
    // чаты без непрочитанных сообщений пропускаем (last_message есть всегда)
    if (!chat?.unread_count && !(chat?.context?.last_message)) continue;
    try {
      const messages = await getAvitoChatMessages(accountId, chatId);
      if (!messages.length) continue;
      // только входящие от покупателя
      const incoming = messages.filter((m: any) => m?.direction === 'in');
      if (!incoming.length) continue;
      summary.chats++;

      const buyer = chat?.users?.find((u: any) => String(u?.id) !== String(accountId)) || chat?.users?.[0] || {};
      const buyerName: string = buyer?.name || chat?.context?.title || 'Покупатель Авито';
      const buyerId: string = String(buyer?.id || '');

      // дедуп по avitoMessageId
      const ids = incoming.map((m: any) => String(m.id));
      const existing = await prisma.comment.findMany({
        where: { avitoMessageId: { in: ids } },
        select: { avitoMessageId: true },
      });
      const existingIds = new Set(existing.map((c: any) => c.avitoMessageId));
      const fresh = incoming.filter((m: any) => !existingIds.has(String(m.id)));
      if (!fresh.length) continue;

      // задача по чату: открытая существующая или новая
      let task = await prisma.task.findFirst({
        where: { avitoChatId: chatId },
        orderBy: { createdAt: 'desc' },
      });
      let createdNew = false;
      if (!task || task.isCompleted) {
        if (!authorId) {
          summary.errors.push('Нет пользователя для создания задачи (укажите исполнителя по умолчанию)');
          continue;
        }
        task = await prisma.task.create({
          data: {
            title: `Авито: ${buyerName}`,
            description: `Переписка Авито с ${buyerName}${chat?.context?.value ? ` по объявлению «${chat.context.value}»` : ''}`,
            status: 'open',
            priority: 'medium',
            creatorId: authorId,
            projectId: undefined,
            avitoChatId: chatId,
            avitoUserId: buyerId,
            avitoUserName: buyerName,
            assignees: { create: defaultAssigneeIds.map((userId: string) => ({ userId })) },
          },
        });
        createdNew = true;
        summary.tasks++;
      } else if (buyerName && !task.avitoUserName) {
        await prisma.task.update({ where: { id: task.id }, data: { avitoUserName: buyerName } });
      }

      for (const m of fresh) {
        try {
          await prisma.comment.create({
            data: {
              taskId: task!.id,
              content: `${buyerName}: ${msgText(m)}`,
              authorId: authorId!,
              avitoMessageId: String(m.id),
              isInternal: false,
            },
          });
          summary.messages++;
        } catch (err: any) {
          // дубликат (race) — пропускаем
          if (!/Unique constraint/.test(err.message)) summary.errors.push(`msg ${m.id}: ${err.message}`);
        }
      }
      void createdNew;
    } catch (err: any) {
      summary.errors.push(`chat ${chatId}: ${err.message}`);
    }
  }
  return summary;
}
