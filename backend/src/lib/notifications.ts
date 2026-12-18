import { EventEmitter } from 'events';
import { prisma } from './prisma.js';
import { sendPushToUser } from './push.js';

export const notificationEmitter = new EventEmitter();
notificationEmitter.setMaxListeners(1000);

export interface CreateNotificationInput {
  userId: string;
  type: string;
  title: string;
  body: string;
  entityType?: string;
  entityId?: string;
  url?: string;
  sendPush?: boolean;
  // Тип и kind пробрасываются в существующие личные настройки push и SW.
  pushType?: 'task' | 'comment' | 'chat' | 'call' | 'deal' | 'news';
  pushKind?: string;
}

export async function createNotification(input: CreateNotificationInput) {
  const { userId, type, title, body, entityType, entityId, url, sendPush = true, pushType, pushKind } = input;
  const notif = await prisma.notification.create({
    data: {
      userId,
      type,
      title,
      body,
      entityType: entityType || null,
      entityId: entityId || null,
      url: url || null,
    },
  });
  notificationEmitter.emit('notification', { userId, notification: notif });
  if (sendPush) {
    try {
      await sendPushToUser(userId, { title, body, url: url || '/', kind: pushKind }, pushType);
    } catch (e: any) {
      console.error('[Notification] Push failed:', e.message || e);
    }
  }
  return notif;
}

export async function notifyTaskAssignees(
  taskId: string,
  payload: { title: string; body: string; url?: string },
  excludeUserId?: string
) {
  const assignees = await prisma.taskAssignee.findMany({
    where: { taskId },
    select: { userId: true },
  });
  const targets = assignees.map(a => a.userId).filter(id => id !== excludeUserId);
  return Promise.all(
    targets.map(uid =>
      createNotification({
        userId: uid,
        type: 'task',
        title: payload.title,
        body: payload.body,
        entityType: 'task',
        entityId: taskId,
        url: payload.url,
      })
    )
  );
}

export async function notifyTaskCurators(
  taskId: string,
  payload: { title: string; body: string; url?: string },
  excludeUserId?: string
) {
  const curators = await prisma.taskCurator.findMany({
    where: { taskId },
    select: { userId: true },
  });
  const targets = curators.map(c => c.userId).filter(id => id !== excludeUserId);
  return Promise.all(
    targets.map(uid =>
      createNotification({
        userId: uid,
        type: 'task',
        title: payload.title,
        body: payload.body,
        entityType: 'task',
        entityId: taskId,
        url: payload.url,
      })
    )
  );
}

export async function notifyTaskCreator(
  taskId: string,
  payload: { title: string; body: string; url?: string }
) {
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    select: { creatorId: true },
  });
  if (!task) return null;
  return createNotification({
    userId: task.creatorId,
    type: 'task',
    title: payload.title,
    body: payload.body,
    entityType: 'task',
    entityId: taskId,
    url: payload.url,
  });
}

export async function notifyRoleUsers(
  roleNames: string[],
  payload: { title: string; body: string; url?: string },
  excludeUserId?: string,
  sendPush: boolean = true
) {
  const users = await prisma.user.findMany({
    where: {
      role: { name: { in: roleNames } },
    },
    include: { role: true },
  });
  const targets = users
    .filter(u => {
      if (!u.role) return false;
      if (u.role.notifyOnNewTask === false) return false;
      return true;
    })
    .map(u => u.id)
    .filter(id => id !== excludeUserId);
  return Promise.all(
    targets.map(uid =>
      createNotification({
        userId: uid,
        type: 'task',
        title: payload.title,
        body: payload.body,
        entityType: 'task',
        entityId: payload.url?.split('/').pop() || '',
        url: payload.url,
        sendPush,
      })
    )
  );
}

// Единый формат уведомлений о сообщениях из внешних каналов (MAX, группа ВКонтакте, Telegram):
// кто написал, номер задачи и текст сообщения
export function formatExternalMessageNotifyBody(
  authorName: string,
  task: { ticketNumber?: number | null },
  messageText: string
): string {
  const num = task.ticketNumber ? '#' + task.ticketNumber + ' ' : '';
  const trimmed = (messageText || '').trim();
  const preview = trimmed.length > 280 ? trimmed.slice(0, 280) + '...' : trimmed;
  return `${authorName} написал в обсуждение задачи ${num}${preview ? ': ' + preview : ''}`;
}

// Единый формат уведомлений о задаче, созданной из сообщения внешнего канала:
// кто создал и номер задачи
export function formatExternalNewTaskNotifyBody(
  authorName: string,
  task: { ticketNumber?: number | null; title: string }
): string {
  const num = task.ticketNumber ? '#' + task.ticketNumber + ' ' : '';
  return `${authorName} создал задачу ${num}"${task.title}"`;
}

// Единая рассылка уведомления по аудитории задачи: исполнители, кураторы,
// создатель и (опционально) пользователи ролей. Каждый получатель получает
// РОВНО ОДНО уведомление, даже если он состоит сразу в нескольких группах
// (например, исполнитель и админ) — иначе на одно событие приходят дубли.
// excludeUserId исключает получателя из всех групп, кроме создателя задачи
// (совместимость с прежними notifyTaskAssignees/Curators/RoleUsers).
// rolePayload — отдельный текст для ролевой рассылки (если не задан — payload).
export async function notifyTaskAudience(
  taskId: string,
  payload: { title: string; body: string; url?: string },
  opts: {
    excludeUserId?: string;
    roleNames?: string[];
    rolePayload?: { title: string; body: string; url?: string };
    notifyCreator?: boolean;
    sendPush?: boolean;
    sendPushForRoles?: boolean;
  } = {}
) {
  const {
    excludeUserId,
    roleNames = [],
    rolePayload,
    notifyCreator = true,
    sendPush = true,
    sendPushForRoles = sendPush,
  } = opts;
  const [assignees, curators, task] = await Promise.all([
    prisma.taskAssignee.findMany({ where: { taskId }, select: { userId: true } }),
    prisma.taskCurator.findMany({ where: { taskId }, select: { userId: true } }),
    prisma.task.findUnique({ where: { id: taskId }, select: { creatorId: true } }),
  ]);
  const memberTargets = new Set<string>();
  for (const a of assignees) memberTargets.add(a.userId);
  for (const c of curators) memberTargets.add(c.userId);
  if (notifyCreator && task?.creatorId) memberTargets.add(task.creatorId);
  memberTargets.delete(excludeUserId || '');
  const results = await Promise.all(
    [...memberTargets].map(uid =>
      createNotification({
        userId: uid,
        type: 'task',
        title: payload.title,
        body: payload.body,
        entityType: 'task',
        entityId: taskId,
        url: payload.url,
        sendPush,
      })
    )
  );
  if (roleNames.length) {
    const roleUsers = await prisma.user.findMany({
      where: { role: { name: { in: roleNames } } },
      include: { role: true },
    });
    const roleTargets = new Set(
      roleUsers.filter(u => u.role && u.role.notifyOnNewTask !== false).map(u => u.id)
    );
    roleTargets.delete(excludeUserId || '');
    // Участники задачи уже получили уведомление — дубли им не шлём
    for (const uid of memberTargets) roleTargets.delete(uid);
    const rp = rolePayload || payload;
    await Promise.all(
      [...roleTargets].map(uid =>
        createNotification({
          userId: uid,
          type: 'task',
          title: rp.title,
          body: rp.body,
          entityType: 'task',
          entityId: taskId,
          url: rp.url,
          sendPush: sendPushForRoles,
        })
      )
    );
  }
  return results;
}
