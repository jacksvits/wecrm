import { ImapFlow, ImapFlowOptions, FetchMessageObject } from 'imapflow';
import { simpleParser } from 'mailparser';
import { prisma } from '../lib/prisma.js';
import { uploadsRoot, tenantUploadPrefix } from '../lib/tenant.js';
import { postHandlerGreeting } from '../lib/handler-messages.js';
import { normalizeEmailDescription, normalizeEmailDescriptionHtml } from '../lib/email-description.js';
import { notifyTaskAssignees, notifyTaskCurators, notifyTaskCreator, notifyRoleUsers } from '../lib/notifications.js';
import { sendPushToRoleUsers, sendPushToTaskAssignees, sendPushToTaskCurators } from '../lib/push.js';
import { getDefaultTaskAssigneeIds, getDefaultTaskCuratorIds } from '../lib/task-defaults.js';
import { broadcast, CHANNELS } from '../lib/events.js';
import { resolveContactAuto } from '../lib/contact-dedup.js';
import { applyEmailFilters } from '../lib/email-filters.js';
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';

/**
 * Вставляет ссылки из HTML-части письма в plain text в markdown-формате
 * [текст якоря](URL) — правила парсинга (toEol/toWord) видят и текст, и адрес.
 * Отправители часто кладут адрес только в href (<a href="URL">текст</a>), а текстовая
 * часть содержит лишь текст ссылки. Перед показом значение конвертируется
 * mdLinksToHtml обратно в кликабельный HTML-якорь.
 */
export function inlineLinkUrls(text: string, html?: string): string {
  if (!html) return text;
  let result = text;
  const anchorRe = /<a\b[^>]*?href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = anchorRe.exec(html)) !== null) {
    // href из HTML приводим к виду plain-text: раскодируем &amp; и убираем пробелы по краям
    const url = m[1].trim().replace(/&amp;/gi, '&');
    let anchorText = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    // Кнопка-ссылка: внутри <a> только картинка — текстом якоря берём alt картинки
    if (!anchorText) {
      const imgAlt = /<img\b[^>]*?alt=["']([^"']*)["']/i.exec(m[2]);
      anchorText = (imgAlt?.[1] || '').trim();
    }
    if (!url || /^mailto:/i.test(url) || !anchorText) continue;
    if (result.includes(url)) continue; // URL уже присутствует в тексте
    // Текст якоря ищем с гибкими пробелами: plain-text часть письма может
    // отличаться от отрендеренного HTML (неразрывные пробелы, переносы
    // вёрстки, брайль-пробелы ⠀) — из-за этого URL раньше терялся для
    // правил парсинга (toEol/toWord), видевших только текст без ссылки
    const escaped = anchorText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const flexibleRe = new RegExp(escaped.replace(/ /g, '[\\s\\u00a0\\u2800]+'));
    const hit = flexibleRe.exec(result);
    if (hit) {
      result =
        result.slice(0, hit.index) +
        `[${anchorText}](${url})` +
        result.slice(hit.index + hit[0].length);
    }
  }
  return result;
}

// markdown-ссылки [текст](URL) из значений правил → кликабельный HTML-якорь,
// чтобы в обсуждении ссылка выглядела как в письме (текст-якорь, а не сырой URL)
function mdLinksToHtml(s: string): string {
  return s.replace(
    /\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g,
    (_m, text: string, url: string) =>
      `<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>`
  );
}

interface EmailWorkerConfig {
  imapHost: string;
  imapPort: number;
  imapUser: string;
  imapPass: string;
  checkIntervalMs: number;
  processedFolder?: string;
  defaultCreatorId?: string;
  secure?: boolean;
  rejectUnauthorized?: boolean;
  requireTLS?: boolean;
  /** Глобальная настройка «Помечать прочитанными» из настроек плагина (по умолчанию true) */
  markAsRead?: boolean;
}

/**
 * EmailWorker — сервис для создания задач из входящих писем по IMAP.
 *
 * Поддерживает два режима подключения:
 * - SSL/TLS (порт 993): secure=true
 * - STARTTLS (порт 143): secure=false, requireTLS=true
 */
export class EmailWorker {
  private config: EmailWorkerConfig;
  private timer?: NodeJS.Timeout;

  constructor(config: EmailWorkerConfig) {
    this.config = config;
  }

  async start() {
    console.log('[EmailWorker] Starting...');
    console.log(`[EmailWorker] Mode: ${this.config.secure !== false ? 'SSL/TLS' : 'STARTTLS'}, Host: ${this.config.imapHost}:${this.config.imapPort}`);
    await this.tick();
    this.timer = setInterval(() => this.tick(), this.config.checkIntervalMs);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    try {
      await this.processInbox();
    } catch (err) {
      console.error('[EmailWorker] Error:', err);
    }
  }

  private createClient(): ImapFlow {
    const secure = this.config.secure !== false;
    return new ImapFlow({
      host: this.config.imapHost,
      port: this.config.imapPort,
      secure,
      requireTLS: !secure && (this.config.requireTLS !== false),
      tls: {
        rejectUnauthorized: this.config.rejectUnauthorized !== false,
      },
      auth: { user: this.config.imapUser, pass: this.config.imapPass },
      logger: false,
    } as ImapFlowOptions);
  }

  // Курсор UID-окна: письма со старым UID мы уже обрабатывали, повторно в
  // задачи не превращаем. Файл живёт на NFS в uploadsRoot, имя — от IMAP-логина,
  // чтобы тенанты не пересекались.
  private cursorFile(): string {
    const safe = (this.config.imapUser || 'default').replace(/[^a-zA-Z0-9._@-]/g, '_');
    return path.join(uploadsRoot(), `email-worker-cursor-${safe}.json`);
  }

  private loadCursor(): { uidValidity?: number; lastUid: number } {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.cursorFile(), 'utf8'));
      return { uidValidity: parsed.uidValidity, lastUid: Number(parsed.lastUid) || 0 };
    } catch {
      return { lastUid: 0 };
    }
  }

  private saveCursor(uidValidity: number, lastUid: number) {
    try {
      fs.writeFileSync(this.cursorFile(), JSON.stringify({ uidValidity, lastUid }));
    } catch (err) {
      console.error('[EmailWorker] Failed to save UID cursor:', err);
    }
  }

  private async processInbox() {
    const client = this.createClient();
    // ImapFlow шлёт 'error' (Socket timeout и пр.) как eventEmitter — без
    // обработчика это unhandled 'error' и падение ВСЕГО процесса бэкендa:
    // умирали SSE, звонки, пуши (restart-цикл в docker). Глотаем: тик и так
    // поймает разрыв через исключения connect/search/fetch ниже.
    client.on('error', (err: Error) => {
      console.error('[EmailWorker] IMAP client error (ignored):', err?.message);
    });
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');

    try {
      // Воркер не должен полагаться только на флаг \\Unseen: письмо, прочитанное
      // в CRM или почтовом клиенте до ближайшего тика, иначе навсегда теряется
      // для автозадач. Поэтому кроме непрочитанных обрабатываем скользящее окно
      // UID — всё, что появилось в ящике после прошлого тика. При первом запуске
      // (или смене UIDVALIDITY — ящик пересоздали) окно ставим на текущий максимум,
      // чтобы не выгрести старую историю в задачи.
      const status = await client.status('INBOX', { uidNext: true, uidValidity: true });
      const maxUid = Math.max((status.uidNext ?? 1) - 1, 0);
      const cursor = this.loadCursor();
      let windowStart = cursor.lastUid + 1;
      if (cursor.uidValidity !== status.uidValidity) {
        windowStart = maxUid + 1;
        this.saveCursor(Number(status.uidValidity ?? 0), maxUid);
      }

      const unseenUids = ((await client.search({ not: { seen: true } }, { uid: true })) as number[] | false) || [];
      const windowUids: number[] = [];
      for (let u = windowStart; u <= maxUid; u++) windowUids.push(u);
      const uids = [...new Set([...unseenUids, ...windowUids])].sort((a, b) => a - b);

      if (uids.length === 0) {
        console.log('[EmailWorker] No new emails');
        return;
      }

      console.log(`[EmailWorker] Found ${uids.length} new email(s)`);

      for (const uid of uids) {
        try {
          const message = (await client.fetchOne(uid, { source: true }, { uid: true })) as FetchMessageObject;
          if (!message.source) {
            console.log(`[EmailWorker] Message ${uid} has no source, skipping`);
            continue;
          }

          const parsed = await simpleParser(message.source);
          const messageId = parsed.messageId || `fallback-${uid}`;
          const senderEmail = parsed.from?.value[0]?.address?.toLowerCase() || null;
          const senderName = parsed.from?.value[0]?.name || senderEmail || 'Неизвестный отправитель';
          const subject = parsed.subject || '';
          const allAttachments = parsed.attachments || [];

          // Фильтры писем: условия (отправитель/получатель/тема/тело/вложения) и действия
          const toField = parsed.to as any;
          const toAddresses = ((toField ? toField.value : []) as any[])
            .map((v: any) => (v.address || '').toLowerCase())
            .filter(Boolean);
          // HTML-часть нужна до фильтров: URL ссылок встраиваем в текст для правил парсинга
          const htmlSource = typeof parsed.html === 'string' ? parsed.html : undefined;
          const decision = await applyEmailFilters({
            from: senderEmail || '',
            to: toAddresses,
            subject,
            // URL из href вставляются после текста якоря — правила toEol/toWord видят ссылки
            body: inlineLinkUrls(parsed.text || '', htmlSource),
            hasAttachments: allAttachments.some((a: any) => a.filename && a.content && a.content.length > 0),
          });

          // Прочитанность письма: значение из фильтра (если задано) имеет приоритет
          // над глобальной настройкой плагина «Помечать прочитанными» (дефолт — помечать)
          const markSeen = decision.markRead ?? this.config.markAsRead ?? true;

          const existing = await prisma.task.findUnique({
            where: { emailMessageId: messageId },
          });
          if (existing) {
            console.log(`[EmailWorker] Task already exists for message ${messageId}`);
            await this.markProcessed(client, uid, { folder: decision.moveToFolder, markSeen });
            continue;
          }

          // Фильтр с действием «не создавать задачу»: письмо обрабатывается только по флагам/папке
          if (decision.matched && !decision.createTask) {
            console.log(`[EmailWorker] Filter "${decision.filterName}" ignored email from ${senderEmail}`);
            await this.markProcessed(client, uid, { folder: decision.moveToFolder, markSeen });
            continue;
          }

          // Приоритет из фильтра валидируем: невалидное значение прервало бы создание задачи (enum Prisma)
          const VALID_PRIORITIES = ['low', 'medium', 'high', 'urgent'];
          let priority = decision.priority || 'medium';
          if (decision.priority && !VALID_PRIORITIES.includes(priority)) {
            console.warn(`[EmailWorker] Invalid priority "${priority}" from filter "${decision.filterName}", fallback to "medium"`);
            priority = 'medium';
          }
          if (!decision.priority) {
            if (subject.includes('#urgent')) priority = 'urgent';
            else if (subject.includes('#high')) priority = 'high';
            else if (subject.includes('#low')) priority = 'low';
          }

          const cleanTitle = subject.replace(/#\w+/g, '').trim() || 'Задача из email';

          let creatorId = this.config.defaultCreatorId;
          if (senderEmail) {
            const user = await prisma.user.findUnique({
              where: { email: senderEmail },
            });
            if (user) creatorId = user.id;
          }

          if (!creatorId) {
            console.warn(`[EmailWorker] No default creator configured, skipping email from ${senderEmail}`);
            await this.markProcessed(client, uid, { folder: decision.moveToFolder, markSeen });
            continue;
          }

          let contactId: string | undefined;
          if (senderEmail) {
            const resolved = await resolveContactAuto(
              { email: senderEmail, name: senderName },
              {
                name: senderName,
                email: senderEmail,
                type: 'client',
                notes: `Автоматически создан из письма: ${cleanTitle}`,
              },
            );
            contactId = resolved.contactId;
            if (resolved.created) {
              console.log(`[EmailWorker] Created new contact ${contactId} for ${senderEmail}`);
            }
          }

          // Исполнители/кураторы по умолчанию из настроек пользователей (как при ручном создании задачи)
          const defaultAssignees = await getDefaultTaskAssigneeIds();
          const defaultCurators = await getDefaultTaskCuratorIds();
          // Действия фильтра: исполнители из фильтра имеют приоритет над дефолтными
          const assigneeIds = decision.assigneeIds.length ? decision.assigneeIds : defaultAssignees;
          // Статус из фильтра резолвим по справочнику статусов (как у parsed.status)
          let filterStatus: string | undefined;
          if (decision.status) {
            const statusRow = await prisma.status.findUnique({
              where: { entityType_name: { entityType: 'task', name: decision.status.toLowerCase() } },
            });
            if (statusRow) filterStatus = statusRow.name;
            else console.warn(`[EmailWorker] Filter status "${decision.status}" not found, keeping default`);
          }
          // Инлайн-картинки письма (contentId/cid): сохраняем на диск до создания
          // задачи, чтобы описание могло ссылаться на них по URL вместо cid:
          const inlineImages = (allAttachments as any[]).filter(
            (a: any) => a.contentId && a.content && a.content.length > 0
          );
          const inlineImagePaths = new Map<string, string>();
          let inlineImageRecords: { filename: string; originalName: string; mimeType: string; size: number; path: string }[] = [];
          if (inlineImages.length > 0) {
            const IMAGES_DIR = path.join(uploadsRoot(), 'comments');
            if (!fs.existsSync(IMAGES_DIR)) {
              fs.mkdirSync(IMAGES_DIR, { recursive: true });
            }
            for (const img of inlineImages) {
              const ext = path.extname(img.filename || '') || `.${(img.contentType || 'png').split('/')[1] || 'png'}`;
              const filename = `${randomUUID()}${ext}`;
              fs.writeFileSync(path.join(IMAGES_DIR, filename), img.content);
              const dbPath = `${tenantUploadPrefix() || '/uploads'}/comments/${filename}`;
              inlineImagePaths.set(String(img.contentId).replace(/^<|>$/g, ''), dbPath);
              inlineImageRecords.push({
                filename,
                originalName: img.filename || `inline-image${ext}`,
                mimeType: img.contentType || 'image/png',
                size: img.content.length,
                path: dbPath,
              });
            }
          }

          const description = htmlSource
            ? normalizeEmailDescriptionHtml(htmlSource, (cid) => inlineImagePaths.get(cid) || null)
            : normalizeEmailDescription(parsed.text, htmlSource);

          // Якорь задачи в календаре — реальное время письма (Date из заголовка),
          // а не момент обработки воркером (иначе в дневной шкале задача
          // висит на фантомном слоте «время создания → +30 мин»). Битая дата
          // или сильно в будущем — fallback на now() (дефолт схемы).
          const receivedAt = (() => {
            const d = parsed.date ? new Date(parsed.date) : null;
            if (d && !isNaN(d.getTime()) && d.getTime() <= Date.now() + 60 * 60 * 1000) return d;
            return new Date();
          })();

          const task = await prisma.task.create({
            data: {
              title: cleanTitle,
              startDate: receivedAt,
              description,
              priority,
              status: filterStatus || 'open',
              projectId: decision.projectId,
              creatorId,
              contactId,
              emailMessageId: messageId,
              sourceEmail: senderEmail,
              assignees: assigneeIds.length
                ? { create: assigneeIds.map((uid) => ({ userId: uid })) }
                : undefined,
              curators: defaultCurators.length
                ? { create: defaultCurators.map((uid) => ({ userId: uid })) }
                : undefined,
            },
          });

          // Лог фильтра пишется до создания задачи — проставляем в нём id созданной задачи
          if (decision.filterId) {
            await prisma.emailFilterLog.updateMany({
              where: { filterId: decision.filterId, taskId: null },
              data: { taskId: task.id },
            });
          }

          // Регистрируем инлайн-картинки как вложения задачи
          for (const rec of inlineImageRecords) {
            await prisma.fileAttachment.create({
              data: { ...rec, entityType: 'task', entityId: task.id, authorId: creatorId },
            });
          }

          // Применение правил парсинга тела письма (шаблон → поле задачи)
          if (decision.parsed) {
            const updateData: any = {};
            if (decision.parsed.title) updateData.title = decision.parsed.title;
            if (decision.parsed.description) {
              const current = task.description || '';
              const parsedHtml = mdLinksToHtml(decision.parsed.description);
              updateData.description = current
                ? `${current}\n\n${parsedHtml}`
                : parsedHtml;
            }
            if (decision.parsed.address) updateData.address = decision.parsed.address;
            if (decision.parsed.priority) updateData.priority = decision.parsed.priority;
            if (decision.parsed.status) {
              const status = await prisma.status.findUnique({
                where: { entityType_name: { entityType: 'task', name: decision.parsed.status.toLowerCase() } },
              });
              if (status) updateData.status = status.name;
              else console.warn(`[EmailWorker] Parsed status "${decision.parsed.status}" not found, keeping default`);
            }
            if (Object.keys(updateData).length) {
              await prisma.task.update({ where: { id: task.id }, data: updateData });
              console.log(`[EmailWorker] Applied parsed fields to task ${task.id}: ${Object.keys(updateData).join(', ')}`);
            }

            // Распарсенные данные — каждое найденное значение отдельным сообщением
            // в обсуждении; перед значением — «свой текст» правила (если задан)
            const PARSED_FIELD_LABELS: Record<string, string> = {
              title: 'Тема', description: 'Описание', address: 'Адрес',
              priority: 'Приоритет', status: 'Статус', discussion: 'Обсуждение',
            };
            const parsedComments = decision.parsed.comments || [];
            for (const item of parsedComments) {
              const label = PARSED_FIELD_LABELS[item.field] || item.field;
              const valueHtml = mdLinksToHtml(item.value);
              const content = item.prefix
                ? `${item.prefix}\n${valueHtml}`
                : `📋 ${label}: ${valueHtml}`;
              await prisma.comment.create({
                data: {
                  content,
                  authorId: creatorId,
                  taskId: task.id,
                },
              });
            }
            if (parsedComments.length) {
              console.log(`[EmailWorker] Posted ${parsedComments.length} parsed message(s) to discussion of task ${task.id}`);
            }
          }

          postHandlerGreeting(task.id); // Обработчик: «Приветствие» в обсуждение новой задачи

          // Отправляем уведомления о новой задаче из письма (аналогично ручному созданию)
          try {
            const rolePayload = {
              title: 'Новая задача без исполнителя',
              body: `Создана задача из письма: ${cleanTitle}`,
              url: '/tasks/' + task.id,
            };
            // Push и in-app уведомления исполнителям и кураторам по умолчанию
            const assigneePayload = {
              title: 'Новая задача из письма',
              body: `Создана задача из письма: ${cleanTitle}`,
              url: '/tasks/' + task.id,
            };
            sendPushToTaskAssignees(task.id, assigneePayload, creatorId).catch(() => {});
            sendPushToTaskCurators(task.id, assigneePayload, creatorId).catch(() => {});
            await notifyTaskAssignees(task.id, assigneePayload, creatorId);
            await notifyTaskCurators(task.id, assigneePayload, creatorId);
            // Push уведомления админам и менеджерам
            sendPushToRoleUsers(['admin', 'manager'], rolePayload, 'task', creatorId).catch(() => {});
            // IN-APP уведомления админам и менеджерам (push отправлен отдельно выше)
            await notifyRoleUsers(['admin', 'manager'], rolePayload, creatorId, false);
            // Обновление списка задач в реальном времени
            broadcast(CHANNELS.TASKS, { action: 'create', entity: 'task', id: task.id });
            console.log(`[EmailWorker] Notifications sent for new task ${task.id}`);
          } catch (notifyErr) {
            console.error(`[EmailWorker] Failed to send notifications for task ${task.id}:`, notifyErr);
          }

          // Обработка вложений из письма: сохраняем на диск и создаём комментарий
          const hasRealAttachments = allAttachments.filter(
            (a: any) => a.filename && a.content && a.content.length > 0
          );
          if (hasRealAttachments.length > 0) {
            const COMMENTS_DIR = path.join(uploadsRoot(), 'comments');
            if (!fs.existsSync(COMMENTS_DIR)) {
              fs.mkdirSync(COMMENTS_DIR, { recursive: true });
            }

            const attachmentIds: string[] = [];
            for (const att of hasRealAttachments) {
              const ext = path.extname(att.filename || '') || '';
              const filename = `${randomUUID()}${ext}`;
              const filePath = path.join(COMMENTS_DIR, filename);
              fs.writeFileSync(filePath, att.content);
              const dbPath = `${tenantUploadPrefix() || '/uploads'}/comments/${filename}`;

              const fileAtt = await prisma.fileAttachment.create({
                data: {
                  filename,
                  originalName: att.filename || 'attachment',
                  mimeType: att.contentType || 'application/octet-stream',
                  size: att.content.length,
                  path: dbPath,
                  entityType: 'comment',
                  entityId: task.id, // временно привязываем к задаче, потом обновим на comment.id
                  authorId: creatorId,
                },
              });
              attachmentIds.push(fileAtt.id);
            }

            // Создаём комментарий с вложениями
            const comment = await prisma.comment.create({
              data: {
                content: '📎 Вложение из письма',
                authorId: creatorId,
                taskId: task.id,
              },
            });

            // Обновляем entityId вложений на comment.id
            await prisma.fileAttachment.updateMany({
              where: { id: { in: attachmentIds } },
              data: { entityId: comment.id },
            });

            console.log(`[EmailWorker] Created comment with ${attachmentIds.length} attachment(s) for task ${task.id}`);

            // Отправляем уведомления о комментарии с вложениями
            try {
              const taskForNotify = await prisma.task.findUnique({
                where: { id: task.id },
                include: {
                  assignees: { include: { user: true } },
                  curators: { include: { user: true } },
                  creator: true,
                },
              });
              if (taskForNotify) {
                const notifyPayload = {
                  title: 'Новое вложение из email',
                  body: `К задаче "${taskForNotify.title}" добавлено вложение из письма`,
                  url: '/tasks/' + taskForNotify.id,
                };
                const excludeUserId = creatorId;
                await notifyTaskAssignees(taskForNotify.id, notifyPayload, excludeUserId);
                await notifyTaskCurators(taskForNotify.id, notifyPayload, excludeUserId);
                await notifyTaskCreator(taskForNotify.id, notifyPayload);
                await notifyRoleUsers(['admin'], notifyPayload, excludeUserId);
              }
            } catch (notifyErr) {
              console.error(`[EmailWorker] Failed to send comment notifications for task ${task.id}:`, notifyErr);
            }
          }

          await prisma.activity.create({
            data: {
              action: 'created_from_email',
              entity: 'task',
              entityId: task.id,
              userId: creatorId,
              details: `Задача создана из письма от ${senderName} <${senderEmail || 'нет email'}>`,
            },
          });

          console.log(`[EmailWorker] Created task ${task.id}: "${cleanTitle}" from ${senderEmail}`);
          await this.markProcessed(client, uid, { folder: decision.moveToFolder, markSeen });
        } catch (err) {
          // Письмо остаётся непрочитанным: повтор на следующем тике, остальные письма не блокируются
          console.error(`[EmailWorker] Failed to process UID ${uid}:`, err);
        }
      }

      // Двигаем курсор окна: эти UID на следующих тиках не трогаем.
      // Упавшие UID остались непрочитанными — их доберёт обычный поиск unseen
      this.saveCursor(Number(status.uidValidity ?? 0), maxUid);
    } finally {
      lock.release();
      await client.logout();
    }
  }

  /**
   * Перемещает письмо в папку (folder фильтра или processedFolder по умолчанию) через messageMove.
   * markSeen: true — пометить \Seen, false — оставить непрочитанным (снять \Seen),
   * undefined — старое поведение: \Seen, если письмо осталось в INBOX после MOVE.
   */
  private async markProcessed(client: ImapFlow, uid: number, options?: { folder?: string; markSeen?: boolean }) {
    try {
      const folder = options?.folder ?? this.config.processedFolder;
      if (folder) {
        console.log(`[EmailWorker] Moving UID ${uid} to folder "${folder}"`);
        await client.messageMove(uid, folder, { uid: true });
        console.log(`[EmailWorker] UID ${uid} moved successfully`);
      }

      if (options?.markSeen === false) {
        // Оставить письмо непрочитанным
        try {
          await client.messageFlagsRemove(uid, ['\\Seen'], { uid: true });
          console.log(`[EmailWorker] UID ${uid} left unread`);
        } catch {
          // Флаг мог отсутствовать
        }
        return;
      }

      if (options?.markSeen === true) {
        try {
          await client.messageFlagsSet(uid, ['\\Seen'], { uid: true });
          console.log(`[EmailWorker] UID ${uid} marked as \\Seen`);
        } catch {
          // Игнорируем ошибки флагов
        }
        return;
      }

      // Проверяем, осталось ли письмо в INBOX (некоторые серверы не удаляют при MOVE)
      try {
        const stillThere = await client.fetchOne(uid, { uid: true }, { uid: true });
        if (stillThere) {
          console.log(`[EmailWorker] UID ${uid} still in INBOX, marking as \\Seen`);
          await client.messageFlagsSet(uid, ['\\Seen'], { uid: true });
          console.log(`[EmailWorker] UID ${uid} marked as \\Seen`);
        }
      } catch {
        // Письмо удалено из INBOX — это нормально
      }
    } catch (err: any) {
      console.error(`[EmailWorker] Failed to process UID ${uid}:`, err.message || err);
    }
  }
}
