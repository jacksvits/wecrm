/**
 * Интеграция запросов организаций (tenant_tickets) с задачами платформы.
 *
 * Каждый запрос организации в поддержку = задача в платформенной БД
 * (welans.cc) от системного пользователя «Поддержка WeCRM». Текст обращения
 * и вся переписка дублируются в обсуждении задачи (comments):
 *  - сообщение организации → комментарий с подписью автора и организации;
 *  - комментарий сотрудника платформы в обсуждении → сообщение в тикете.
 * Вложения сообщений тикета копируются в файлы соответствующих комментариев
 * (FileAttachment, entityType 'comment'), чтобы файлы были видны прямо в задаче.
 * Статусы тикета и задачи синхронизируются в обе стороны.
 */
import { randomBytes } from 'crypto';
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { platformPrisma } from './tenant.js';

const SUPPORT_EMAIL = 'support@wecrm.local';

/** Вложения тикетов живут отдельно от файлов задач (см. tenant-support.ts) */
const SUPPORT_UPLOAD_DIR = '/app/uploads/tenant_support';
/** Файлы вложений комментариев задач платформы: </uploads>/tasks/<год>/<месяц>/<номер тикета>/ */
const PLATFORM_UPLOADS_DIR = '/app/uploads';

/** Системный пользователь платформы — автор задач из обращений организаций */
export async function getOrCreateSupportUser() {
  const existing = await platformPrisma.user.findUnique({ where: { email: SUPPORT_EMAIL } });
  if (existing) return existing;
  const adminRole = await platformPrisma.role.findFirst({ where: { name: 'admin' } });
  // Случайный пароль: вход через логин для этого пользователя не предусмотрен
  const password = await bcrypt.hash(randomBytes(32).toString('hex'), 10);
  return platformPrisma.user.create({
    data: {
      email: SUPPORT_EMAIL,
      password,
      name: 'Поддержка WeCRM',
      roleId: adminRole?.id || null,
    },
  });
}

/** Статус тикета (open | answered | closed) → статус задачи */
export function ticketToTaskStatus(ticketStatus: string): string {
  if (ticketStatus === 'closed') return 'win';
  if (ticketStatus === 'answered') return 'in_progress';
  return 'open';
}

/** Статус задачи (open | in_progress | load | cancelled | win) → статус тикета */
export function taskToTicketStatus(taskStatus: string): string {
  if (taskStatus === 'win' || taskStatus === 'cancelled') return 'closed';
  if (taskStatus === 'in_progress' || taskStatus === 'load') return 'answered';
  return 'open';
}

/** Текст комментария в задаче для сообщения организации — с подписью автора */
function tenantCommentBody(authorName: string, tenantName: string, body: string): string {
  return `${authorName} (${tenantName}):\n${body}`;
}

/**
 * Вложения сообщения тикета → файлы комментария задачи.
 * Файл копируем (не перемещаем) из tenant_support в папку задачи на главном
 * префиксе: задача живёт в платформенной БД и скачивается главным бэкендом,
 * поэтому пути считаем явно, без uploadsRoot() (в контексте tenant-запроса
 * он вернул бы префикс организации). Отсутствующий на диске файл — не ошибка:
 * запись в БД всё равно создаём, чтобы было видно, что вложение существовало.
 */
async function copyTicketAttachmentsToComment(
  task: { id: string; ticketNumber: number | null; createdAt: Date },
  commentId: string,
  authorId: string,
  attachments: { filename: string; originalName: string; mimeType: string; size: number }[],
) {
  if (!attachments?.length) return;
  const d = task.createdAt && !Number.isNaN(new Date(task.createdAt).getTime()) ? new Date(task.createdAt) : new Date();
  const year = String(d.getFullYear());
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const num = String(task.ticketNumber ?? task.id);
  const taskDir = path.join(PLATFORM_UPLOADS_DIR, 'tasks', year, month, num);
  fs.mkdirSync(taskDir, { recursive: true });
  for (const a of attachments) {
    const src = path.join(SUPPORT_UPLOAD_DIR, a.filename);
    let finalName = a.filename;
    const ext = path.extname(a.filename);
    const base = path.basename(a.filename, ext);
    let counter = 1;
    while (fs.existsSync(path.join(taskDir, finalName))) {
      finalName = `${base} (${counter})${ext}`;
      counter++;
    }
    try {
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(taskDir, finalName));
      } else {
        console.error(`[support-ticket-tasks] файл вложения не найден на диске: ${src}`);
      }
      await platformPrisma.fileAttachment.create({
        data: {
          filename: finalName,
          originalName: a.originalName,
          mimeType: a.mimeType,
          size: a.size,
          path: `/uploads/tasks/${year}/${month}/${num}/${finalName}`,
          entityType: 'comment',
          entityId: commentId,
          authorId,
        },
      });
    } catch (e: any) {
      console.error('[support-ticket-tasks] attachment → comment:', e.message);
    }
  }
}

/**
 * Создать задачу платформы для тикета и перенести всю переписку в обсуждение.
 * Идемпотентно: если задача уже создана — ничего не делает.
 */
export async function createTaskForTicket(ticketId: string) {
  const ticket = await platformPrisma.tenantTicket.findUnique({
    where: { id: ticketId },
    include: { messages: { orderBy: { createdAt: 'asc' }, include: { attachments: true } } },
  });
  if (!ticket || ticket.taskId) return;
  const support = await getOrCreateSupportUser();

  const task = await platformPrisma.task.create({
    data: {
      title: `[${ticket.tenantName}] ${ticket.subject} (от ${ticket.authorName})`,
      description:
        `Обращение в поддержку платформы.\n` +
        `Организация: «${ticket.tenantName}» (${ticket.tenantSlug})\n` +
        `Автор: ${ticket.authorName} <${ticket.authorEmail}>`,
      status: ticketToTaskStatus(ticket.status),
      priority: 'medium',
      creatorId: support.id,
      assignees: { create: [{ userId: support.id }] },
    },
  });

  for (const m of ticket.messages) {
    const comment = await platformPrisma.comment.create({
      data: {
        taskId: task.id,
        authorId: support.id,
        content:
          m.authorRole === 'tenant'
            ? tenantCommentBody(m.authorName, ticket.tenantName, m.body)
            : m.body,
      },
    });
    await copyTicketAttachmentsToComment(task, comment.id, support.id, m.attachments);
  }

  await platformPrisma.tenantTicket.update({ where: { id: ticket.id }, data: { taskId: task.id } });
}

/** Сообщение в тикете → комментарий в обсуждении задачи.
 *  Сообщения организации подписываются автором и организацией; ответы
 *  поддержки (из старой админки тикетов) authored от реального админа. */
export async function addTicketMessageToTask(
  ticketId: string,
  message: { id: string; authorRole: string; authorName: string; body: string },
  platformAuthorId?: string,
) {
  const ticket = await platformPrisma.tenantTicket.findUnique({ where: { id: ticketId } });
  if (!ticket?.taskId) return;
  const support = await getOrCreateSupportUser();
  const isTenant = message.authorRole === 'tenant';
  const authorId = !isTenant && platformAuthorId ? platformAuthorId : support.id;
  const content = isTenant
    ? tenantCommentBody(message.authorName, ticket.tenantName, message.body)
    : message.body;
  const comment = await platformPrisma.comment.create({
    data: { taskId: ticket.taskId, authorId, content },
  });
  // Вложения сообщения → файлы комментария (привязаны к сообщению до вызова)
  const attachments = await platformPrisma.tenantTicketAttachment.findMany({
    where: { messageId: message.id },
  });
  if (attachments.length) {
    const task = await platformPrisma.task.findUnique({
      where: { id: ticket.taskId! },
      select: { id: true, ticketNumber: true, createdAt: true },
    });
    if (task) await copyTicketAttachmentsToComment(task, comment.id, authorId, attachments);
  }
}

/**
 * Бэкфилл: вложения существующих тикетов → комментарии связанных задач.
 * Идемпотентно — повторный прогон ничего не дублирует. Можно вызывать
 * из одноразового скрипта на сервере (node dist/lib/support-ticket-tasks.js
 * не подходит — модуль без CLI; вызывать через node -e с require/import).
 */
export async function backfillTicketAttachments(log: (msg: string) => void = console.log) {
  const tickets = await platformPrisma.tenantTicket.findMany({
    where: { taskId: { not: null } },
    include: { messages: { orderBy: { createdAt: 'asc' }, include: { attachments: true } } },
  });
  let copied = 0;
  let skipped = 0;
  for (const ticket of tickets) {
    if (!ticket.taskId) continue;
    const messagesWithAtt = ticket.messages.filter(m => m.attachments.length > 0);
    if (!messagesWithAtt.length) continue;
    const task = await platformPrisma.task.findUnique({
      where: { id: ticket.taskId },
      select: { id: true, ticketNumber: true, createdAt: true },
    });
    if (!task) continue;
    const comments = await platformPrisma.comment.findMany({
      where: { taskId: task.id },
      orderBy: { createdAt: 'asc' },
    });
    const used = new Set<string>();
    for (const m of messagesWithAtt) {
      const expected = m.authorRole === 'tenant'
        ? tenantCommentBody(m.authorName, ticket.tenantName, m.body)
        : m.body;
      const comment = comments.find(c => !used.has(c.id) && c.content === expected);
      if (!comment) {
        log(`[backfill] нет комментария для сообщения ${m.id} (тикет ${ticket.id})`);
        skipped++;
        continue;
      }
      used.add(comment.id);
      const existing = await platformPrisma.fileAttachment.count({
        where: { entityType: 'comment', entityId: comment.id },
      });
      if (existing >= m.attachments.length) {
        skipped++;
        continue;
      }
      await copyTicketAttachmentsToComment(task, comment.id, comment.authorId, m.attachments);
      copied++;
    }
  }
  log(`[backfill] готово: сообщений с вложениями скопировано — ${copied}, пропущено — ${skipped}`);
}

/** Комментарий сотрудника в обсуждении задачи → сообщение в тикете организации */
export async function addTaskCommentToTicket(taskId: string, authorName: string, content: string) {
  const ticket = await platformPrisma.tenantTicket.findFirst({ where: { taskId } });
  if (!ticket || ticket.status === 'closed') return;
  await platformPrisma.tenantTicketMessage.create({
    data: { ticketId: ticket.id, authorRole: 'platform', authorName, body: content },
  });
  await platformPrisma.tenantTicket.update({ where: { id: ticket.id }, data: { status: 'answered' } });
}

/** Смена статуса тикета → синхронизация статуса задачи */
export async function syncTicketStatusToTask(ticketId: string) {
  const ticket = await platformPrisma.tenantTicket.findUnique({ where: { id: ticketId } });
  if (!ticket?.taskId) return;
  const status = ticketToTaskStatus(ticket.status);
  await platformPrisma.task.update({ where: { id: ticket.taskId }, data: { status } });
}

/** Смена статуса задачи → синхронизация статуса тикета */
export async function syncTaskStatusToTicket(taskId: string) {
  const ticket = await platformPrisma.tenantTicket.findFirst({ where: { taskId } });
  if (!ticket) return;
  const task = await platformPrisma.task.findUnique({ where: { id: taskId }, select: { status: true } });
  if (!task) return;
  const status = taskToTicketStatus(task.status);
  if (status !== ticket.status) {
    await platformPrisma.tenantTicket.update({ where: { id: ticket.id }, data: { status } });
  }
}
