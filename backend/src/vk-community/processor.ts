import { prisma } from '../lib/prisma.js';
import { uploadsRoot, tenantUploadPrefix } from '../lib/tenant.js';
import { taskDirFor, taskUploadUrlPrefix } from '../lib/task-dir.js';
import { processAutoReply } from '../lib/auto-reply.js';
import { postHandlerGreeting } from '../lib/handler-messages.js';
import { broadcast, CHANNELS } from '../lib/events.js';
import { notifyTaskAudience, formatExternalMessageNotifyBody, formatExternalNewTaskNotifyBody } from '../lib/notifications.js';
import { getDefaultTaskAssigneeIds, getDefaultTaskCuratorIds } from '../lib/task-defaults.js';
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';

// Директории текущего tenant'а (с префиксом /t-<slug>, см. lib/tenant.ts)

// Пересланное сообщение (fwd_messages): у каждого вложенного свои текст,
// отправитель, дата и свои вложенные пересылки
export interface VkFwdMessage {
  id: number;
  date: number;
  from_id: number;
  text?: string;
  attachments?: any[];
  fwd_messages?: VkFwdMessage[] | null;
}

export interface VkMessage {
  id: number;
  date: number;
  peer_id: number;
  from_id: number;
  text: string;
  out?: number;
  update_time?: number;
  attachments?: any[];
  // Исходное сообщение, если это ответ (reply) в переписке ВК
  reply_message?: { id: number; from_id?: number; text?: string; attachments?: any[] } | null;
  // Пересланные сообщения — Callback API и история диалогов присылают их
  // вложенным массивом; без разбора содержимое пересылки терялось
  fwd_messages?: VkFwdMessage[] | null;
}

async function api(method: string, params: Record<string, any> = {}, accessToken: string) {
  const qs = new URLSearchParams({
    v: '5.199',
    access_token: accessToken,
    ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
  });
  const url = `https://api.vk.com/method/${method}?${qs.toString()}`;
  const res = await fetch(url);
  const json: any = await res.json();
  if (json.error) {
    throw new Error(`VK API error: ${json.error.error_msg} (code ${json.error.error_code})`);
  }
  return json.response;
}

async function getUserInfo(userId: number, accessToken: string) {
  try {
    // Запрашиваем также фото профиля, чтобы сохранить аватарку контакта,
    // и дату рождения (bdate) — для автоподстановки в карточку контакта
    const res = await api('users.get', { user_ids: userId, fields: 'photo_200,bdate' }, accessToken);
    return res?.[0] || null;
  } catch {
    return null;
  }
}

// Парсит дату рождения из ВК (формат "D.M.YYYY", может приходить без года — "D.M").
// Возвращает Date (полночь UTC) только для полной даты; частичная дата — null
function parseVkBdate(bdate: string | undefined | null): Date | null {
  if (!bdate) return null;
  const parts = bdate.split('.').map((p) => parseInt(p, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  const [day, month, year] = parts;
  if (day < 1 || day > 31 || month < 1 || month > 12 || year < 1900) return null;
  return new Date(Date.UTC(year, month - 1, day));
}

// Скачивает аватарку пользователя ВК на локальный сервер (в uploads),
// чтобы контакт не зависел от временных ссылок VK CDN
async function downloadVkAvatar(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) {
      console.error('[VK Processor] Avatar download HTTP', res.status, url);
      return null;
    }
    const buffer = await res.arrayBuffer();
    const ext = path.extname(new URL(url).pathname) || '.jpg';
    const filename = `${randomUUID()}${ext}`;
    const dir = path.join(uploadsRoot(), 'avatars', 'contacts');
    fs.mkdirSync(dir, { recursive: true });
    const filepath = path.join(dir, filename);
    fs.writeFileSync(filepath, Buffer.from(buffer));
    console.log('[VK Processor] Avatar saved to', filepath);
    return `${tenantUploadPrefix() || '/uploads'}/avatars/contacts/${filename}`;
  } catch (err) {
    console.error('[VK Processor] Avatar download error:', err);
    return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function downloadVkAttachment(
  attachment: any,
  taskDir: string,
  urlPrefix: string
): Promise<{ filename: string; originalName: string; mimeType: string; size: number; path: string } | null> {
  try {
    let url: string | null = null;
    let originalName = 'vk_file';
    let ext = '';

    if (attachment.type === 'photo') {
      const sizes = attachment.photo?.sizes || [];
      const largest = sizes[sizes.length - 1];
      url = largest?.url || attachment.photo?.max_size?.url;
      ext = '.jpg';
      originalName = `vk_photo_${attachment.photo?.id || 'unknown'}${ext}`;
    } else if (attachment.type === 'doc') {
      url = attachment.doc?.url;
      ext = path.extname(attachment.doc?.title || '') || '.bin';
      originalName = attachment.doc?.title || `vk_doc_${attachment.doc?.id || 'unknown'}${ext}`;
    } else if (attachment.type === 'video') {
      console.log('[VK Processor] Video attachment skipped');
      return null;
    } else if (attachment.type === 'audio') {
      url = attachment.audio?.url;
      ext = '.mp3';
      originalName = `${attachment.audio?.artist || 'unknown'} - ${attachment.audio?.title || 'unknown'}${ext}`;
    } else if (attachment.type === 'sticker') {
      console.log('[VK Processor] Sticker attachment skipped');
      return null;
    } else {
      console.log('[VK Processor] Unknown attachment type:', attachment.type);
      return null;
    }

    if (!url) {
      console.log('[VK Processor] No URL for attachment type:', attachment.type);
      return null;
    }

    // Скачиваем с повторами: CDN ВК периодически отдаёт транзиентные ошибки
    // (5xx/таймауты) — файл должен доехать, а не потеряться. Дозапрос ссылки
    // через VK API не помогает: photos.getById/docs.getById недоступны с
    // токеном сообщества (ошибка 27)
    const attempts = 3;
    let buffer: ArrayBuffer | null = null;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        const res = await fetch(url);
        if (!res.ok) {
          console.error(`[VK Processor] Download failed (attempt ${attempt}/${attempts}): HTTP ${res.status}, type ${attachment.type}`);
          if (attempt < attempts) await sleep(1500);
          continue;
        }
        buffer = await res.arrayBuffer();
        if (attempt > 1) {
          console.log(`[VK Processor] Download succeeded on attempt ${attempt}/${attempts}, type ${attachment.type}`);
        }
        break;
      } catch (fetchErr) {
        console.error(`[VK Processor] Download error (attempt ${attempt}/${attempts}), type ${attachment.type}:`, fetchErr);
        if (attempt < attempts) await sleep(1500);
      }
    }

    if (!buffer) {
      console.error('[VK Processor] All download attempts failed for attachment type:', attachment.type);
      return null;
    }

    const size = buffer.byteLength;
    console.log(`[VK Processor] Attachment downloaded: type ${attachment.type}, ${size} bytes`);
    const filename = `${randomUUID()}${ext}`;
    const filepath = path.join(taskDir, filename);
    fs.writeFileSync(filepath, Buffer.from(buffer));

    let mimeType = 'application/octet-stream';
    if (ext === '.jpg' || ext === '.jpeg') mimeType = 'image/jpeg';
    else if (ext === '.png') mimeType = 'image/png';
    else if (ext === '.gif') mimeType = 'image/gif';
    else if (ext === '.mp3') mimeType = 'audio/mpeg';
    else if (ext === '.pdf') mimeType = 'application/pdf';

    return { filename, originalName, mimeType, size, path: `${urlPrefix}/${filename}` };
  } catch (err) {
    console.error('[VK Processor] downloadVkAttachment error:', err);
    return null;
  }
}

// Строгое выделение служебного префикса автора. Распознаём ТОЛЬКО форматы,
// которые добавляет сам процессор («Мы (ВК): », «[Имя](ссылка):\n») — иначе
// тело сообщения, содержащее «…:\n», принималось за префикс: при правке
// текст задваивался, сравнение не сходилось и каждый тик воркера порождал
// новое ложное «сообщение отредактировано».
function splitVkPrefix(content: string): { prefix: string; body: string } {
  if (content.startsWith('Мы (ВК): ')) {
    return { prefix: 'Мы (ВК): ', body: content.slice('Мы (ВК): '.length) };
  }
  const md = content.match(/^\[[^\]]*\]\([^)]*\):\n/);
  if (md) {
    return { prefix: md[0], body: content.slice(md[0].length) };
  }
  return { prefix: '', body: content };
}

// Возвращает исходный текст сообщения без служебных пометок, которые мы
// добавляем при сохранении: префиксы «Мы (ВК): » / «[Имя](url):», счётчик
// «[N влож.]», заглушки для сообщений без текста
function stripVkDecorations(content: string): string {
  let t = splitVkPrefix(content).body
    .replace(/\n\n\[💬 Переписка в ВК\]\([^)]+\)\s*$/, '')
    .replace(/\s*\[\d+ влож\.\]\s*$/, '');
  if (t === '📎 Вложение из ВК' || t === '📎 Вложение из ВК (исходящее)') t = '';
  return t.trim();
}

// При отправке комментария из CRM в ВК добавляются подпись сотрудника и,
// при наличии файлов, список ссылок на вложения. В обсуждении CRM эти
// служебные части не хранятся — их нельзя считать редактированием в ВК.
function stripCrmOutgoingDecorations(content: string, authorName: string): string {
  const authorPrefix = `${authorName}:\n`;
  const body = content.startsWith(authorPrefix) ? content.slice(authorPrefix.length) : content;
  return body.replace(/\n\n📎 Вложения:[\s\S]*$/, '').trim();
}

// Ссылка на диалог с клиентом в сообщениях сообщества ВК
function vkDialogUrl(groupId: number, peerId: number | bigint): string {
  return `https://vk.com/gim${groupId}?sel=${peerId}`;
}

// Маркер ссылки на переписку в первом сообщении задачи из ВК
const VK_DIALOG_LINK_RE = /\n\n\[💬 Переписка в ВК\]\([^)]+\)\s*$/;

/** Максимальная длина цитируемого текста исходного сообщения */
const VK_QUOTE_MAX = 200;

/** Разметка цитаты исходного сообщения для reply из ВК */
function formatVkReplyQuote(reply: { text?: string; attachments?: any[] } | null | undefined): string {
  if (!reply) return '';
  let quoted = (reply.text || '').trim();
  if (!quoted && reply.attachments?.length) quoted = '[вложение]';
  if (!quoted) return '';
  const short = quoted.length > VK_QUOTE_MAX ? quoted.slice(0, VK_QUOTE_MAX) + '…' : quoted;
  return `↩ Ответ на: ${short}\n`;
}

/** Максимальная длина текста одного пересланного сообщения в блоке */
const VK_FWD_MAX = 500;

// Имена отправителей пересланных сообщений разрешаем через users.get и
// кэшируем на время работы процесса: создание комментария и синхронизация
// правок строят блок одинаково, правка не считается «редактированием»
const vkFwdSenderCache = new Map<number, Promise<string>>();

async function getVkFwdSenderName(fromId: number, accessToken: string | undefined): Promise<string> {
  if (fromId < 0) return 'Сообщество';
  if (!accessToken) return `ID ${fromId}`;
  if (!vkFwdSenderCache.has(fromId)) {
    vkFwdSenderCache.set(fromId, api('users.get', { user_ids: fromId }, accessToken)
      .then((res: any[]) => {
        const u = res?.[0];
        const name = u ? `${u.first_name || ''} ${u.last_name || ''}`.trim() : '';
        return name || `ID ${fromId}`;
      })
      .catch(() => `ID ${fromId}`));
  }
  return vkFwdSenderCache.get(fromId)!;
}

/** Разметка пересланных сообщений (fwd_messages): рекурсивно, каждое —
 *  отправитель, дата и текст (вложения без текста помечаем заглушкой) */
async function formatVkFwdMessages(
  fwd: VkFwdMessage[] | null | undefined,
  accessToken: string | undefined,
  depth = 0,
): Promise<string> {
  if (!fwd || fwd.length === 0) return '';
  const indent = '> '.repeat(depth + 1);
  const parts: string[] = [];
  for (const m of fwd) {
    const sender = await getVkFwdSenderName(m.from_id, accessToken);
    const when = m.date ? new Date(m.date * 1000).toLocaleString('ru-RU') : '';
    let body = (m.text || '').trim();
    if (!body && m.attachments?.length) body = '[вложение]';
    if (body.length > VK_FWD_MAX) body = body.slice(0, VK_FWD_MAX) + '…';
    const nested = await formatVkFwdMessages(m.fwd_messages, accessToken, depth + 1);
    parts.push([
      `${indent}⟶ ${sender}${when ? ', ' + when : ''}:`,
      body ? indent + body : null,
      nested || null,
    ].filter(Boolean).join('\n'));
  }
  return parts.join('\n');
}

/** Цитата для reply-сообщения ВК: исходное ищем в обсуждении задачи по
 *  vkMessageId (текст берём из CRM без служебных пометок и ссылок); не нашли
 *  — цитируем текст из данных ВК (reply_message приходит целиком) */
async function vkReplyQuote(msg: VkMessage, taskId: string): Promise<string> {
  const reply = msg.reply_message;
  if (!reply || reply.id === msg.id) return '';
  const original = await prisma.comment.findUnique({ where: { vkMessageId: reply.id } });
  if (original && original.taskId === taskId) {
    let body = stripVkDecorations(original.content).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
    if (body) {
      const short = body.length > VK_QUOTE_MAX ? body.slice(0, VK_QUOTE_MAX) + '…' : body;
      return `↩ Ответ на: ${short}\n`;
    }
  }
  return formatVkReplyQuote(reply);
}

// Блокировки правок по id сообщения ВК: webhook (Callback API) и воркер
// (история диалогов) работают параллельно — без блокировки одна правка
// обрабатывалась дважды и порождала дублирующие записи
const vkEditInFlight = new Set<number>();

// Синхронизация правки сообщения ВК: текст изменился — обновляем сам
// комментарий и ставим метку editedAt (видна в интерфейсе как «(ред.)»).
// Отдельные служебные сообщения в обсуждении не создаём.
async function syncVkMessageEdit(comment: any, msg: VkMessage, accessToken?: string) {
  if (vkEditInFlight.has(msg.id)) return;
  vkEditInFlight.add(msg.id);
  try {
    let freshText = (msg.text || '').trim();
    // Блок пересланных сообщений пересобираем тем же форматированием, что при
    // создании: сравнение с сохранённым текстом сойдётся и правка не
    // породит ложное «сообщение отредактировано»
    const fwdBlock = await formatVkFwdMessages(msg.fwd_messages, accessToken);
    if (fwdBlock) freshText = `${fwdBlock}\n\n${freshText}`.trim();
    if (!freshText) return;

    // Перечитываем комментарий из БД: параллельный обработчик мог успеть
    // его обновить — снимок из аргумента уже неактуален
    const actual = await prisma.comment.findUnique({
      where: { id: comment.id },
      include: { author: { select: { id: true, name: true, avatar: true } } },
    });
    if (!actual) return;

    const authorPrefix = actual.author?.name ? `${actual.author.name}:\n` : '';
    const isCrmOutgoing = msg.out === 1 && Boolean(authorPrefix) && freshText.startsWith(authorPrefix);
    if (isCrmOutgoing) {
      freshText = stripCrmOutgoingDecorations(freshText, actual.author.name);
      if (!freshText) return;
    }

    const stripped = stripVkDecorations(actual.content);
    // Цитата reply-сообщения — служебная часть: сравниваем и пересобираем
    // текст без неё, саму цитату сохраняем
    const quoteMatch = stripped.match(/^(↩ Ответ на: [^\n]*\n)/);
    const quote = quoteMatch ? quoteMatch[1] : '';
    let storedText = quote ? stripped.slice(quote.length) : stripped;
    if (isCrmOutgoing) {
      storedText = stripCrmOutgoingDecorations(storedText, actual.author.name);
    }
    if (storedText === freshText) return;

    const suffix = msg.attachments?.length ? ` [${msg.attachments.length} влож.]` : '';
    const { prefix } = splitVkPrefix(actual.content);
    const dialogLink = actual.content.match(VK_DIALOG_LINK_RE)?.[0] || '';
    // prefix + quote + freshText гарантированно сходится: при следующем
    // сравнении stripVkDecorations вернёт ровно quote + freshText
    const newContent = prefix + quote + freshText + suffix + dialogLink;

    const updated = await prisma.comment.update({
      where: { id: actual.id },
      data: { content: newContent, editedAt: new Date() },
      include: { author: { select: { id: true, name: true, avatar: true } } },
    });
    const attachments = await prisma.fileAttachment.findMany({
      where: { entityType: 'comment', entityId: actual.id },
      select: { id: true, originalName: true, mimeType: true, size: true, path: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
    console.log(`[VK Processor] Msg ${msg.id} edited, comment ${actual.id} updated`);
    // Тот же контракт, что у ручного редактирования/закрепления комментария:
    // TaskDetail обновляет открытое обсуждение сразу, без перезагрузки страницы
    broadcast(CHANNELS.COMMENTS, {
      action: 'update_comment',
      entity: 'task',
      id: actual.taskId,
      comment: { ...updated, attachments },
    });
  } finally {
    vkEditInFlight.delete(msg.id);
  }
}

// Обрабатывает только уже импортированное сообщение. Используется для
// message_edit и для правок, найденных polling'ом ниже вотермарка: неизвестное
// старое сообщение из истории ВК таким путём в CRM не попадёт.
export async function syncExistingVkMessage(msg: VkMessage, accessToken?: string): Promise<boolean> {
  const existingTask = await prisma.task.findUnique({ where: { vkMessageId: msg.id } });
  if (existingTask) {
    const firstComment = await prisma.comment.findUnique({ where: { vkMessageId: msg.id } });
    if (firstComment) await syncVkMessageEdit(firstComment, msg, accessToken);
    return true;
  }

  const existingComment = await prisma.comment.findUnique({ where: { vkMessageId: msg.id } });
  if (existingComment) {
    await syncVkMessageEdit(existingComment, msg, accessToken);
    return true;
  }

  return false;
}

export async function processVkMessage(msg: VkMessage, settings: any) {
  console.log('[VK Processor] Processing msg ' + msg.id + ' from peer ' + msg.peer_id);

  // Первый комментарий задачи, созданной из сообщения ВК, тоже имеет этот
  // vk_message_id — при правке синхронизируем его вместо пропуска как дубля.
  if (await syncExistingVkMessage(msg, settings.accessToken)) return;

  const fromId = msg.peer_id;
  const text = msg.text || '';
  // Пересланные сообщения — отдельным блоком перед текстом, чтобы в обсуждении
  // было видно содержимое пересылки, а не только сопроводительный текст
  const fwdBlock = await formatVkFwdMessages(msg.fwd_messages, settings.accessToken);
  const fullText = fwdBlock ? `${fwdBlock}\n\n${text}`.trim() : text;
  // Исходящее = отправлено от имени сообщества (менеджером через интерфейс ВК)
  const isOutgoing = msg.out === 1;
  if (!fullText.trim() && (!msg.attachments || msg.attachments.length === 0)) {
    console.log(`[VK Processor] Msg ${msg.id} has no text/attachments, skipping`);
    return;
  }

  let contactId: string | undefined;
  const vkProfileUrl = `https://vk.com/id${fromId}`;
  const contact = await prisma.contact.findUnique({ where: { vkUserId: BigInt(fromId) } });
  if (contact) {
    contactId = contact.id;
    console.log(`[VK Processor] Found contact ${contactId} for VK user ${fromId}`);

    // Дозаполняем аватарку, ссылку на профиль ВК и дату рождения для ранее созданных контактов
    if (!contact.avatarUrl || !contact.vkProfileUrl || !contact.birthDate) {
      const userInfo = await getUserInfo(fromId, settings.accessToken);
      let avatarUrl = contact.avatarUrl;
      if (!avatarUrl && userInfo?.photo_200) {
        avatarUrl = await downloadVkAvatar(userInfo.photo_200);
      }
      const updated = await prisma.contact.update({
        where: { id: contact.id },
        data: {
          avatarUrl: avatarUrl || contact.avatarUrl,
          vkProfileUrl: contact.vkProfileUrl || vkProfileUrl,
          birthDate: contact.birthDate || parseVkBdate(userInfo?.bdate),
        },
      });
      console.log(`[VK Processor] Updated contact ${contactId}: avatar=${updated.avatarUrl || 'none'}, profile=${updated.vkProfileUrl}, birthDate=${updated.birthDate || 'none'}`);
    }
  } else if (settings.autoCreateContact) {
    const userInfo = await getUserInfo(fromId, settings.accessToken);
    const name = userInfo ? `${userInfo.first_name || ''} ${userInfo.last_name || ''}`.trim() : `VK ${fromId}`;
    // Скачиваем аватарку из ВК и сохраняем локально
    let avatarUrl: string | null = null;
    if (userInfo?.photo_200) {
      avatarUrl = await downloadVkAvatar(userInfo.photo_200);
    }
    const newContact = await prisma.contact.create({
      data: {
        name,
        vkUserId: BigInt(fromId),
        vkProfileUrl,
        avatarUrl,
        birthDate: parseVkBdate(userInfo?.bdate),
        type: 'client',
        notes: 'Автоматически создан из сообщения ВК группы',
      },
    });
    contactId = newContact.id;
    console.log(`[VK Processor] Created contact ${newContact.id} for VK user ${fromId}, avatar=${avatarUrl || 'none'}, birthDate=${newContact.birthDate || 'none'}`);
  } else {
    console.log(`[VK Processor] No contact found for VK user ${fromId} and autoCreateContact is disabled`);
  }

  console.log(`[VK Processor] Looking for latest task for peer ${fromId} group ${settings.groupId}`);
  const latestTask = await prisma.task.findFirst({
    where: {
      vkPeerId: BigInt(fromId),
      vkGroupId: settings.groupId,
    },
    orderBy: { createdAt: 'desc' },
  });
  const completedStatuses = ['win', 'cancelled'];
  const isCompleted = latestTask && completedStatuses.includes(latestTask.status);
  console.log(`[VK Processor] latestTask for peer ${fromId}:`, latestTask ? { id: latestTask.id, status: latestTask.status, isCompleted } : 'null');

  if (latestTask && !isCompleted) {
    // Active task exists — add comment
    console.log(`[VK Processor] Adding comment to active task ${latestTask.id}`);
    // Исходящие помечаем префиксом: автор бабла — бот «Группа VK» в обоих
    // направлениях, без пометки переписка выглядит односторонней
    let commentText = fullText;
    if (!commentText.trim()) {
      // Сообщение без текста (только вложения): подписываем, иначе автор
      // сообщения в обсуждении выглядит как безликий «VK»
      commentText = isOutgoing
        ? '📎 Вложение из ВК (исходящее)'
        : `${contact?.name || `VK ${fromId}`}: 📎 Вложение из ВК`;
    }
    // Ответ на конкретное сообщение — цитируем исходное, чтобы в обсуждении
    // было видно, на что именно отвечает клиент/менеджер
    const replyQuote = await vkReplyQuote(msg, latestTask.id);
    if (replyQuote) commentText = replyQuote + commentText;
    if (isOutgoing && !commentText.startsWith('📎')) {
      commentText = `Мы (ВК): ${commentText}`;
    }

    const attachmentIds: string[] = [];
    if (msg.attachments && msg.attachments.length > 0) {
      const taskDir = taskDirFor(latestTask.ticketNumber || latestTask.id, latestTask.createdAt);
      if (!fs.existsSync(taskDir)) {
        fs.mkdirSync(taskDir, { recursive: true });
      }
      for (const att of msg.attachments) {
        const fileInfo = await downloadVkAttachment(att, taskDir, taskUploadUrlPrefix(latestTask.ticketNumber || latestTask.id, latestTask.createdAt));
        if (fileInfo) {
          const attachment = await prisma.fileAttachment.create({
            data: {
              filename: fileInfo.filename,
              originalName: fileInfo.originalName,
              mimeType: fileInfo.mimeType,
              size: fileInfo.size,
              path: fileInfo.path,
              entityType: 'comment',
              entityId: 'pending',
              authorId: settings.defaultCreatorId || latestTask.creatorId,
            },
          });
          attachmentIds.push(attachment.id);
        } else {
          console.error(`[VK Processor] Attachment lost for msg ${msg.id}: type ${att?.type}`);
        }
      }
      // Метку [N влож.] добавляем по факту сохранённых файлов — иначе при
      // ошибке скачивания в обсуждении остаётся «пустое» вложение
      if (attachmentIds.length > 0) {
        commentText += ` [${attachmentIds.length} влож.]`;
      }
    }

    const comment = await prisma.comment.create({
      data: {
        content: commentText,
        authorId: settings.defaultCreatorId || latestTask.creatorId,
        taskId: latestTask.id,
        vkMessageId: msg.id,
      },
    });

    // Автоответчик: проверка триггеров по тексту сообщения (только входящие —
    // на собственные исходящие отвечать не нужно)
    if (!isOutgoing) {
      processAutoReply(latestTask.id, text || '').catch(() => {});
    }

    if (attachmentIds.length > 0) {
      await prisma.fileAttachment.updateMany({
        where: { id: { in: attachmentIds } },
        data: { entityId: comment.id },
      });
    }

    console.log(`[VK Processor] Comment added to task ${latestTask.id} for peer ${fromId} (msg ${msg.id}) with ${attachmentIds.length} attachments`);
    broadcast(CHANNELS.TASKS, { action: 'new_comment', entity: 'task', id: latestTask.id });
    broadcast(CHANNELS.COMMENTS, { action: 'new_comment', entity: 'task', id: latestTask.id });

    // Отправляем уведомления исполнителям, кураторам, создателю и админам
    // (не рассылаем уведомления о собственных исходящих ответах)
    if (!isOutgoing) {
      try {
        const taskForNotify = await prisma.task.findUnique({
          where: { id: latestTask.id },
          include: {
            assignees: { include: { user: true } },
            curators: { include: { user: true } },
            creator: true,
          },
        });

        if (taskForNotify) {
          const authorName = contact?.name || `VK ${fromId}`;
          const notifyPayload = {
            title: 'Новое сообщение из ВК',
            body: formatExternalMessageNotifyBody(authorName, taskForNotify, commentText),
            url: '/tasks/' + taskForNotify.id,
          };
          const excludeUserId = settings.defaultCreatorId || latestTask.creatorId;

          // Одно уведомление на получателя, даже если он и участник задачи, и админ
          await notifyTaskAudience(taskForNotify.id, notifyPayload, { excludeUserId, roleNames: ['admin'] });
          console.log(`[VK Processor] Notifications sent for task ${latestTask.id}`);
        }
      } catch (notifyErr) {
        console.error(`[VK Processor] Failed to send notifications for task ${latestTask.id}:`, notifyErr);
      }
    }
  } else {
    // Create new task
    const creatorId = settings.defaultCreatorId;
    if (!creatorId) {
      console.warn(`[VK Processor] No default creator configured, skipping message ${msg.id}`);
      return;
    }
    console.log(`[VK Processor] Creating new task for peer ${fromId}, contact ${contactId}, creator ${creatorId}`);
    try {
      // Исполнители/кураторы по умолчанию из настроек пользователей (как при ручном создании задачи)
      const defaultAssignees = await getDefaultTaskAssigneeIds();
      const defaultCurators = await getDefaultTaskCuratorIds();
      const mergedAssigneeIds = Array.from(new Set([...(settings.assigneeIds || []), ...defaultAssignees]));
      const task = await prisma.task.create({
        data: {
          title: text.slice(0, 100) || (isOutgoing ? 'Ответ из ВК' : 'Сообщение из ВК'),
          description: text,
          status: 'open',
          priority: 'medium',
          creatorId,
          projectId: settings.defaultProjectId || undefined,
          contactId,
          vkPeerId: BigInt(fromId),
          vkGroupId: settings.groupId,
          vkMessageId: msg.id,
          assignees: mergedAssigneeIds.length
            ? { create: mergedAssigneeIds.map((uid: string) => ({ userId: uid })) }
            : undefined,
          curators: defaultCurators.length
            ? { create: defaultCurators.map((uid: string) => ({ userId: uid })) }
            : undefined,
        },
      });
      console.log(`[VK Processor] Created task ${task.id} for peer ${fromId} (msg ${msg.id})`);
      postHandlerGreeting(task.id); // Обрабо «Приветствие» в обсуждение новой задачи

      // Первое сообщение клиента дублируем в обсуждение новой задачи от контакта
      const senderName = contact?.name || `VK ${fromId}`;
      const contactUrl = contactId ? `https://welans.cc/contacts/${contactId}` : null;
      const authorLink = contactUrl ? `[${senderName}](${contactUrl})` : senderName;
      // Под первым сообщением — ссылка на переписку с клиентом в сообщениях сообщества
      const dialogLink = `\n\n[💬 Переписка в ВК](${vkDialogUrl(settings.groupId, fromId)})`;
      const replyQuote = formatVkReplyQuote(msg.reply_message);
      const firstMessageText = replyQuote + (isOutgoing
        ? (fullText ? `Мы (ВК): ${fullText}` : '📎 Вложение из ВК (исходящее)')
        : (fullText ? `${authorLink}:\n${fullText}` : `${authorLink}:\n📎 Вложение из ВК`)) + dialogLink;
      const firstComment = await prisma.comment.create({
        data: {
          content: firstMessageText,
          authorId: creatorId,
          taskId: task.id,
          vkMessageId: msg.id,
        },
      });
      console.log(`[VK Processor] First message added to discussion of task ${task.id}`);

      const taskDir = taskDirFor(task.ticketNumber || task.id, task.createdAt);
      if (!fs.existsSync(taskDir)) {
        fs.mkdirSync(taskDir, { recursive: true });
      }

      if (msg.attachments && msg.attachments.length > 0) {
        const attachmentIds: string[] = [];
        for (const att of msg.attachments) {
          const fileInfo = await downloadVkAttachment(att, taskDir, taskUploadUrlPrefix(task.ticketNumber || task.id, task.createdAt));
          if (fileInfo) {
            const attachment = await prisma.fileAttachment.create({
              data: {
                filename: fileInfo.filename,
                originalName: fileInfo.originalName,
                mimeType: fileInfo.mimeType,
                size: fileInfo.size,
                path: fileInfo.path,
                entityType: 'comment',
                entityId: 'pending',
                authorId: creatorId,
              },
            });
            attachmentIds.push(attachment.id);
          } else {
            console.error(`[VK Processor] Attachment lost for msg ${msg.id}: type ${att?.type}`);
          }
        }
        // Привязываем вложения к первому комментарию задачи,
        // иначе файлы остаются «pending» и не видны в обсуждении
        if (attachmentIds.length > 0) {
          await prisma.fileAttachment.updateMany({
            where: { id: { in: attachmentIds } },
            data: { entityId: firstComment.id },
          });
        }
      }

      await prisma.activity.create({
        data: {
          action: 'created_from_vk',
          entity: 'task',
          entityId: task.id,
          userId: creatorId,
          details: `Задача создана из сообщения ВК от ${fromId}`,
        },
      });
      console.log(`[VK Processor] Activity recorded for task ${task.id}`);
      broadcast(CHANNELS.TASKS, { action: 'create', entity: 'task', id: task.id });

      // Отправляем уведомления исполнителям, кураторам, создателю и админам о новой задаче
      // (задачи из собственных исходящих ответов не уведомляем)
      if (!isOutgoing) {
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
            const authorName = contact?.name || `VK ${fromId}`;
            const notifyPayload = {
              title: 'Новая задача из ВК',
              body: formatExternalNewTaskNotifyBody(authorName, taskForNotify),
              url: '/tasks/' + taskForNotify.id,
            };

            // Одно уведомление на получателя, даже если он и участник задачи, и админ
            await notifyTaskAudience(taskForNotify.id, notifyPayload, { excludeUserId: creatorId, roleNames: ['admin'] });
            console.log(`[VK Processor] Notifications sent for new task ${task.id}`);
          }
        } catch (notifyErr) {
          console.error(`[VK Processor] Failed to send notifications for new task ${task.id}:`, notifyErr);
        }
      }
    } catch (createErr) {
      console.error(`[VK Processor] FAILED to create task for peer ${fromId} msg ${msg.id}:`, createErr);
    }
  }
}
