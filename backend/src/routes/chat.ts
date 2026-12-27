import { Router } from 'express';
import { z } from 'zod';
import crypto from 'crypto';
import { prisma } from '../lib/prisma.js';
import { currentTenant } from '../lib/tenant.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import { guestChatIdFromEmail, isGroupInviteEmail, makeInviteCode } from '../lib/group-invite.js';
import { sendPushToAllUsers, sendPushToUser } from '../lib/push.js';
import { broadcast, broadcastToUsers } from '../lib/events.js';
import { invalidateMenuBadges } from './menu-badges.js';
import { notifyPlatformSupportMessage } from './platform-support.js';

const router = Router();
router.use(authMiddleware);
// Внешний гость группы не может начинать свои чаты или писать в корневой/общий чат
router.use((req: AuthRequest, res, next) => {
  if (!req.user?.isExternalGuest) return next();
  if (req.method === 'POST' && (req.path === '/' || req.path === '/chats')) {
    return res.status(403).json({ error: 'Внешнему гостю доступна только его группа по приглашению' });
  }
  if (req.path === '/') return res.status(403).json({ error: 'Нет доступа' });
  next();
});

// Размер страницы: сколько сообщений отдаём при первой загрузке и при прокрутке вверх
const PAGE_SIZE = 10;

// Стандартная выборка сообщения с авторами, вложениями, реакциями, реплаем и опросом
const messageInclude = {
  author: { select: { id: true, name: true, avatar: true } },
  replyTo: { include: { author: { select: { id: true, name: true } } } },
  recipients: { include: { user: { select: { id: true, name: true, avatar: true } } } },
  reactions: { include: { user: { select: { id: true, name: true } } } },
  poll: { include: { options: { include: { votes: { select: { userId: true } } } } } },
} as const;

// Тип чата для подписи пушей и подзаголовков
function chatLabel(chat: { type: string; title: string | null }): string {
  if (chat.type === 'global') return 'общий чат';
  if (chat.type === 'support') return 'Поддержка WeLANS';
  if (chat.type === 'group') return `«${chat.title || 'Группа'}»`;
  return 'личное сообщение';
}

// Общий чат: один на организацию, создаётся миграцией (id 'global-chat')
async function ensureGlobalChat() {
  let chat = await prisma.chat.findFirst({ where: { type: 'global' } });
  if (!chat) {
    chat = await prisma.chat.create({ data: { id: 'global-chat', type: 'global', title: 'Общий чат' } });
  }
  return chat;
}

// Чат поддержки платформы: индивидуальный тред на пользователя.
// Видят только сам пользователь и админ платформы (через токен-роуты).
async function ensureSupportChat(userId: string) {
  let chat = await prisma.chat.findFirst({ where: { type: 'support', members: { some: { userId } } } });
  if (!chat) {
    chat = await prisma.chat.create({
      data: {
        type: 'support',
        title: 'Поддержка WeLANS',
        createdById: userId,
        members: { create: [{ userId }] },
      },
    });
  }
  return chat;
}

// Системный пользователь «Поддержка WeLANS» — автор ответов платформы
export async function ensureSupportUser() {
  const email = 'support@platform.welans.local';
  let user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    user = await prisma.user.create({
      data: { email, name: 'Поддержка WeLANS', password: crypto.randomUUID() + 'X1!' },
    });
  }
  return user;
}

// Системные (служебные) пользователи: домен @wecrm.local и служебная поддержка платформы
function isSystemEmail(email?: string | null): boolean {
  return !!email && (email.endsWith('@wecrm.local') || email === 'support@platform.welans.local');
}
const SUPPORT_EMAIL = 'support@platform.welans.local';

// Общий (групповой) чат поддержки организации: создан без автора (createdById = null)
// или содержит несколько живых участников, не считая бота «Поддержка WeLANS».
// Персональные треды (createdById = userId и 1 человек в участниках) сюда не попадают.
async function findSharedSupportChats() {
  const candidates = await prisma.chat.findMany({
    where: { type: 'support' },
    include: { members: { select: { userId: true, user: { select: { email: true } } } } },
    orderBy: { createdAt: 'asc' },
  });
  return candidates.filter(c =>
    !c.createdById ||
    c.members.filter(m => m.user.email !== SUPPORT_EMAIL).length > 1
  );
}

// Сотрудник = роль с флагом isEmployee
async function isStaffUser(userId: string): Promise<boolean> {
  const u = await prisma.user.findUnique({ where: { id: userId }, include: { role: true } });
  const role = u && typeof u.role === 'object' ? u.role : null;
  return !!role && (role as any).isEmployee === true;
}

// Сколько непрочитанных у пользователя в чате (с учётом очистки «у себя»)
async function unreadCount(chatId: string, userId: string, lastReadAt: Date, clearedAt?: Date | null) {
  return prisma.chatMessage.count({
    where: {
      chatId,
      deletedAt: null,
      authorId: { not: userId },
      createdAt: { gt: clearedAt && clearedAt > lastReadAt ? clearedAt : lastReadAt },
    },
  });
}

// Вложения пачки сообщений одним запросом
async function attachmentsFor(messageIds: string[]) {
  if (!messageIds.length) return [];
  return prisma.fileAttachment.findMany({
    where: { entityType: 'chat', entityId: { in: messageIds } },
    select: { id: true, originalName: true, mimeType: true, size: true, path: true, createdAt: true, entityId: true },
    orderBy: { createdAt: 'asc' },
  });
}

// Проверка доступа к чату: поддержка — по флагу canAccessSupportChat, остальные — canAccessChat + членство
async function canAccessChat(chatId: string, req: AuthRequest): Promise<boolean> {
  if (req.user?.isExternalGuest) {
    const gid = guestChatIdFromEmail(req.user.email);
    if (!gid || gid !== chatId) return false;
    const gc = await prisma.chat.findUnique({ where: { id: chatId }, select: { type: true } });
    return gc?.type === 'group';
  }
  const chat = await prisma.chat.findUnique({ where: { id: chatId }, select: { type: true } });
  if (chat?.type === 'support') {
    if (req.user?.canSeeAllSupportTickets === true) return true;
    const member = await prisma.chatMember.findUnique({
      where: { chatId_userId: { chatId, userId: req.user!.id } },
    });
    return !!member;
  }
  if (req.user?.canAccessChat === false) {
    // Клиенту доступна личка, начатая сотрудником (то же правило, что и в списке чатов):
    // участник direct-чата, где второй участник — сотрудник
    if (chat?.type === 'direct') {
      const member = await prisma.chatMember.findUnique({
        where: { chatId_userId: { chatId, userId: req.user!.id } },
      });
      if (!member) return false;
      const peer = await prisma.chatMember.findFirst({ where: { chatId, userId: { not: req.user!.id } } });
      return !!peer && (await isStaffUser(peer.userId));
    }
    return false;
  }
  const member = await prisma.chatMember.findUnique({
    where: { chatId_userId: { chatId, userId: req.user!.id } },
  });
  if (member) return true;
  return chat?.type === 'global';
}

// Загрузка сообщений чата с пагинацией (beforeId/afterId — курсоры; after — не раньше очистки «у себя»)
async function loadMessages(chatId: string, afterId?: string, beforeId?: string, clearedAt?: Date | null) {
  const baseWhere: any = { chatId, deletedAt: null };
  if (clearedAt) baseWhere.createdAt = { gt: clearedAt };
  let messages;
  let hasMore = false;
  if (afterId) {
    messages = await prisma.chatMessage.findMany({
      where: { ...baseWhere, id: { gt: afterId } },
      include: messageInclude,
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
  } else if (beforeId) {
    const batch = await prisma.chatMessage.findMany({
      where: { ...baseWhere, id: { lt: beforeId } },
      include: messageInclude,
      orderBy: { createdAt: 'desc' },
      take: PAGE_SIZE + 1,
    });
    hasMore = batch.length > PAGE_SIZE;
    messages = batch.slice(0, PAGE_SIZE).reverse();
  } else {
    const batch = await prisma.chatMessage.findMany({
      where: baseWhere,
      include: messageInclude,
      orderBy: { createdAt: 'desc' },
      take: PAGE_SIZE + 1,
    });
    hasMore = batch.length > PAGE_SIZE;
    messages = batch.slice(0, PAGE_SIZE).reverse();
  }
  const atts = await attachmentsFor(messages.map(m => m.id));
  return { messages: messages.map(m => ({ ...m, attachments: atts.filter(a => a.entityId === m.id) })), hasMore };
}

// Сводка по чату для списка слева: участники, превью, непрочитанные, pin, прочтения
async function chatSummary(chatId: string, userId: string) {
  const chat = await prisma.chat.findUnique({
    where: { id: chatId },
    include: {
      members: {
        include: { user: { select: { id: true, name: true, avatar: true, email: true, lastActiveAt: true, role: { select: { label: true } } } } },
        orderBy: { joinedAt: 'asc' },
      },
      messages: {
        where: { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: messageInclude,
      },
      pinnedMessage: { include: { author: { select: { id: true, name: true } } } },
    },
  });
  if (!chat) return null;
  // В общем чате системные пользователи (MAX, VK, Telegram, почта, Гость и т.п.) не отображаются
  const visibleMembers = chat.type === 'global'
    ? chat.members.filter(m => !isSystemEmail((m.user as any).email))
    : chat.members;
  const me = chat.members.find(m => m.userId === userId);
  // Для лички — признак того, что второй участник сотрудник (клиентам показываем такие чаты)
  let peerIsStaff: boolean | undefined;
  if (chat.type === 'direct') {
    const peer = chat.members.find(m => m.userId !== userId);
    peerIsStaff = peer ? await isStaffUser(peer.userId) : false;
  }
  const last = chat.messages[0] || null;
  const lastAttachments = last ? await attachmentsFor([last.id]) : [];
  const unread = me ? await unreadCount(chatId, userId, me.lastReadAt, me.clearedAt) : 0;
  return {
    id: chat.id,
    type: chat.type,
    title: chat.title,
    avatar: chat.avatar,
    createdAt: chat.createdAt,
    createdById: chat.createdById,
    members: visibleMembers.map(m => ({
      user: { id: m.user.id, name: m.user.name, avatar: m.user.avatar, lastActiveAt: (m.user as any).lastActiveAt },
      roleName: (m.user as any).role?.label || '',
      lastReadAt: m.lastReadAt,
      mutedUntil: m.mutedUntil,
    })),
    lastMessage: last ? { ...last, attachments: lastAttachments.filter(a => a.entityId === last.id) } : null,
    unreadCount: unread,
    myMutedUntil: me?.mutedUntil ?? null,
    pinnedMessage: chat.pinnedMessage,
    peerIsStaff,
  };
}

// Чаты, которые пользователи прямо сейчас смотрят на экране (heartbeat с фронта,
// TTL 60 с). Пока чат открыт у получателя — push не шлём: сообщение и так
// приходит в открытую комнату через SSE
const viewingChats = new Map<string, { chatId: string; until: number }>();
const VIEWING_TTL_MS = 60_000;

export function isViewingChat(userId: string, chatId: string): boolean {
  const v = viewingChats.get(userId);
  return !!v && v.chatId === chatId && v.until > Date.now();
}

// Пуши участникам чата с учётом mute и @упоминаний (упомянутым — даже при mute)
async function notifyChatMembers(chat: { id: string; type: string; title: string | null }, message: any, authorId: string, mentionIds: string[], suppressUserIds: string[] = []) {
  const members = await prisma.chatMember.findMany({ where: { chatId: chat.id } });
  const authorName = message.author?.name || 'Пользователь';
  const body = (message.content || '').length > 100 ? message.content.slice(0, 100) + '...' : (message.content || 'Вложение');
  const now = new Date();
  const mentioned = new Set(mentionIds);
  for (const m of members) {
    if (m.userId === authorId || suppressUserIds.includes(m.userId)) continue;
    // Чат открыт у получателя на экране — системное уведомление не нужно
    if (isViewingChat(m.userId, chat.id)) continue;
    const muted = m.mutedUntil && m.mutedUntil > now && !mentioned.has(m.userId);
    if (muted) continue;
    const prefix = chat.type === 'direct' ? '' : chat.type === 'global' ? 'общий чат: ' : chat.type === 'support' ? 'поддержка: ' : `${chatLabel(chat)}: `;
    sendPushToUser(
      m.userId,
      { title: mentioned.has(m.userId) ? `${authorName} упомянул вас` : authorName, body: prefix + body, url: '/', kind: 'chat' },
      'chat'
    ).catch(err => console.error(`[Chat Push] Failed to send push to ${m.userId}:`, err));
  }
}

// SSE-рассылка нового сообщения участникам чата
function broadcastMessage(chatId: string, userIds: string[], action: string, payload: any) {
  broadcastToUsers('chat', userIds, { action, ...payload });
}

// ============================================================
// Список чатов и создание (личные / группы)
// ============================================================

// Мои чаты: общий и поддержка сверху, остальные по активности
router.get('/chats', async (req: AuthRequest, res) => {
  const userId = req.user!.id;
  // Внешний гость получает только свою группу — без автоподписки на «Общий чат» и «Поддержку»
  if (req.user?.isExternalGuest) {
    const gid = guestChatIdFromEmail(req.user.email);
    if (!gid) return res.json([]);
    const s = await chatSummary(gid, userId);
    if (!s || !s.members.some((m: any) => m.user.id === userId)) return res.json([]);
    return res.json([s]);
  }
  // Раздельные флаги: общий/личные/группы — canAccessChat, поддержка — canAccessSupportChat
  const allowGeneral = req.user?.canAccessChat !== false;
  const allowSupport = req.user?.canAccessSupportChat !== false;
  const global = await ensureGlobalChat();
  const support = await ensureSupportChat(userId);
  // Администраторы организации автоматически входят в общий чат «Поддержка WeLANS»
  // и видят всю его переписку, включая чат, созданный до их регистрации.
  const isOrgAdmin = req.user?.role === 'admin';
  const sharedSupport = isOrgAdmin ? await findSharedSupportChats() : [];
  const sharedSupportIds = new Set(sharedSupport.map(c => c.id));
  // Гарантируем членство в общем чате, собственном треде поддержки и общем чате поддержки (для админов).
  // Существующим участникам lastReadAt/clearedAt не сбрасываются, новым ставится текущее время (без ложного непрочитанного).
  const added = await prisma.chatMember.createMany({
    data: [...new Set([global.id, support.id, ...sharedSupport.map(c => c.id)])].map(cid => ({ chatId: cid, userId })),
    skipDuplicates: true,
  });
  if (added.count > 0) invalidateMenuBadges([userId]);
  const memberships = await prisma.chatMember.findMany({
    where: { userId },
    select: { chatId: true },
  });
  const staff = await isStaffUser(userId);
  const q = ((req.query.q as string) || '').trim().toLowerCase();
  const summaries = [];
  for (const m of memberships) {
    const s = await chatSummary(m.chatId, userId);
    if (!s) continue;
    // Фильтр по раздельным флагам доступа
    if (s.type === 'support') {
      // Не дублируем в списке админа пустой автосозданный личный тред рядом с общим чатом поддержки
      if (isOrgAdmin && sharedSupportIds.size > 0 && !sharedSupportIds.has(s.id) && !s.lastMessage) continue;
      const isMine = s.members.some(mem => mem.user.id === userId);
      if (isMine ? !allowSupport : req.user?.canSeeAllSupportTickets !== true) continue;
    } else if (s.type === 'direct') {
      // Клиент без canAccessChat видит личку, начатую сотрудником (может отвечать, но не начинать)
      if (!allowGeneral) {
        const peer = s.members.find(m => m.user.id !== userId);
        if (!peer || !(await isStaffUser(peer.user.id))) continue;
      }
    } else if (!allowGeneral) continue;
    // Клиентам (не сотрудникам) не показываем переписки с другими клиентами
    if (!staff && (s.type === 'direct' || s.type === 'group')) {
      let hasNonStaff = false;
      for (const mem of s.members) {
        if (mem.user.id === userId) continue;
        if (!(await isStaffUser(mem.user.id))) { hasNonStaff = true; break; }
      }
      if (hasNonStaff) continue;
    }
    // Поиск: по имени/названию и по тексту сообщений
    if (q) {
      const nameMatch = (s.title || '').toLowerCase().includes(q)
        || s.members.some(mem => mem.user.name.toLowerCase().includes(q));
      if (!nameMatch) {
        const inText = await prisma.chatMessage.count({
          where: { chatId: s.id, deletedAt: null, content: { contains: q, mode: 'insensitive' } },
          take: 1,
        });
        if (!inText) continue;
      }
    }
    summaries.push(s);
  }
  summaries.sort((a, b) => {
    const rank = (t: string) => (t === 'global' ? 0 : t === 'support' ? 1 : 2);
    const ra = rank(a.type);
    const rb = rank(b.type);
    if (ra !== rb) return ra - rb;
    const ta = a.lastMessage?.createdAt ? new Date(a.lastMessage.createdAt).getTime() : 0;
    const tb = b.lastMessage?.createdAt ? new Date(b.lastMessage.createdAt).getTime() : 0;
    return tb - ta;
  });
  res.json(summaries);
});

const createChatSchema = z.object({
  type: z.enum(['direct', 'group']),
  memberIds: z.array(z.string()).min(1, 'Выберите хотя бы одного участника').max(50),
  title: z.string().min(1).max(60).optional(),
});

// Создать личный чат (вернёт существующий, если он уже есть) или группу
router.post('/chats', async (req: AuthRequest, res) => {
  try {
    const { type, memberIds, title } = createChatSchema.parse(req.body);
    const userId = req.user!.id;
    const ids = [...new Set(memberIds)].filter(id => id !== userId);

    const creatorStaff = await isStaffUser(userId);
    if (!creatorStaff) {
      return res.status(400).json({ error: 'Клиенты не могут начинать переписку — дождитесь сообщения от сотрудника' });
    }
    if (type === 'direct') {
      if (ids.length !== 1) {
        return res.status(400).json({ error: 'Личный чат — ровно с одним собеседником' });
      }
      // Ищем существующий direct-чат ровно с этой парой участников
      const candidates = await prisma.chat.findMany({
        where: { type: 'direct', members: { some: { userId } } },
        include: { members: { select: { userId: true } } },
      });
      const existing = candidates.find(c => c.members.length === 2 && c.members.some(m => m.userId === ids[0]));
      if (existing) {
        return res.json(await chatSummary(existing.id, userId));
      }
      const chat = await prisma.chat.create({
        data: {
          type: 'direct',
          createdById: userId,
          members: { create: [{ userId }, { userId: ids[0] }] },
        },
      });
      broadcastToUsers('chat', [ids[0]], { action: 'chats_changed' });
      return res.status(201).json(await chatSummary(chat.id, userId));
    }

    // Группа
    if (!title || !title.trim()) {
      return res.status(400).json({ error: 'У группы должно быть название' });
    }
    const chat = await prisma.chat.create({
      data: {
        type: 'group',
        title: title.trim(),
        createdById: userId,
        members: { create: [{ userId }, ...ids.map(id => ({ userId: id }))] },
      },
    });
    broadcastToUsers('chat', ids, { action: 'chats_changed' });
    res.status(201).json(await chatSummary(chat.id, userId));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ============================================================
// Сообщения внутри чата
// ============================================================

router.get('/chats/:chatId/messages', async (req: AuthRequest, res) => {
  if (!(await canAccessChat(req.params.chatId, req))) {
    return res.status(403).json({ error: 'Нет доступа к чату' });
  }
  const { afterId, beforeId } = req.query;
  const { messages, hasMore } = await loadMessages(req.params.chatId, afterId as string | undefined, beforeId as string | undefined);
  const reads = await prisma.chatMember.findMany({
    where: { chatId: req.params.chatId },
    select: { userId: true, lastReadAt: true },
  });
  res.setHeader('X-Chat-Has-More', hasMore ? 'true' : 'false');
  res.json({ messages, reads });
});

// Все файлы, отправленные в чат (личные и групповые переписки):
// клик по аватарке в чате открывает этот список
router.get('/chats/:chatId/files', async (req: AuthRequest, res) => {
  try {
    const chatId = req.params.chatId;
    if (!(await canAccessChat(chatId, req))) {
      return res.status(403).json({ error: 'Нет доступа к чату' });
    }
    const messages = await prisma.chatMessage.findMany({
      where: { chatId, deletedAt: null },
      select: { id: true },
    });
    const files = await prisma.fileAttachment.findMany({
      where: { entityType: 'chat', entityId: { in: messages.map(m => m.id) } },
      include: { author: { select: { id: true, name: true, avatar: true } } },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    res.json(files);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

const sendSchema = z.object({
  content: z.string().max(2000).default(''),
  replyToId: z.string().optional(),
  attachmentIds: z.array(z.string()).optional(),
  mentionIds: z.array(z.string()).optional(),
  poll: z.object({
    question: z.string().min(1).max(200),
    options: z.array(z.string().min(1).max(100)).min(2).max(10),
    multiple: z.boolean().optional(),
  }).optional(),
});

// Отправить сообщение в чат
router.post('/chats/:chatId/messages', async (req: AuthRequest, res) => {
  try {
    const chatId = req.params.chatId;
    if (!(await canAccessChat(chatId, req))) {
      return res.status(403).json({ error: 'Нет доступа к чату' });
    }
    if (req.user?.isExternalGuest) {
      const gm = await prisma.chatMember.findUnique({ where: { chatId_userId: { chatId, userId: req.user!.id } } });
      if (!gm) return res.status(403).json({ error: 'Вы не участник этой группы — войдите заново по ссылке приглашения' });
    }
    // Неучастник общего/поддержки — становимся участником для прочтений
    await prisma.chatMember.upsert({
      where: { chatId_userId: { chatId, userId: req.user!.id } },
      update: {},
      create: { chatId, userId: req.user!.id },
    });
    const { content, replyToId, attachmentIds, mentionIds, poll } = sendSchema.parse(req.body);
    if (!content.trim() && !attachmentIds?.length && !poll) {
      return res.status(400).json({ error: 'Сообщение не может быть пустым' });
    }

    const message = await prisma.chatMessage.create({
      data: {
        content,
        chatId,
        authorId: req.user!.id,
        replyToId: replyToId || null,
        mentions: mentionIds || [],
        poll: poll
          ? { create: { question: poll.question, multiple: poll.multiple ?? false, options: { create: poll.options.map(text => ({ text })) } } }
          : undefined,
      },
      include: messageInclude,
    });

    if (attachmentIds && attachmentIds.length > 0) {
      await prisma.fileAttachment.updateMany({
        where: { id: { in: attachmentIds }, entityType: 'chat', ...(req.user?.isExternalGuest ? { authorId: req.user!.id } : {}) },
        data: { entityId: message.id },
      });
    }
    const messageAttachments = await prisma.fileAttachment.findMany({
      where: { entityType: 'chat', entityId: message.id },
      include: { author: { select: { id: true, name: true, avatar: true } } },
    });
    const full = { ...message, attachments: messageAttachments };

    // Своё сообщение сразу «прочитано»
    await prisma.chatMember.update({
      where: { chatId_userId: { chatId, userId: req.user!.id } },
      data: { lastReadAt: new Date() },
    });

    const chat = await prisma.chat.findUniqueOrThrow({ where: { id: chatId } });
    const memberIds = (await prisma.chatMember.findMany({ where: { chatId }, select: { userId: true } })).map(m => m.userId);
    // Рассылка per-user: флаг viewing говорит фронту, что ЭТОТ получатель прямо
    // сейчас смотрит чат на каком-то своём устройстве — на остальных вкладках и
    // устройствах звук/пилюля не нужны, сообщение и так падает в открытую комнату
    for (const uid of memberIds) {
      broadcastToUsers('chat', [uid], { action: 'new_message', message: full, viewing: isViewingChat(uid, chatId) });
    }
    // Пилюля «Чат» у получателей должна вырасти сразу, а не через TTL кэша
    invalidateMenuBadges(memberIds.filter(id => id !== req.user!.id));
    if (chat.type !== 'support') notifyChatMembers(chat, full, req.user!.id, mentionIds || []).catch(() => {});

    // Обращение в поддержку: звук/пуш/пилюля для ролей с флагом «Все запросы тех. поддержки»
    if (chat.type === 'support') {
      // Тенант (не главный домен): зеркалируем уведомление на платформу для админа
      const t0 = currentTenant();
      const notifyUrl = process.env.PLATFORM_NOTIFY_URL;
      let mainNotifiedIds: string[] = [];
      if (t0?.isMain) {
        mainNotifiedIds = await notifyPlatformSupportMessage({
          tenant: 'main',
          tenantName: t0.name,
          chatId,
          fromName: full.author?.name || 'Пользователь',
          content: full.content || '',
          excludeUserId: req.user!.id,
        });
      } else if (notifyUrl) {
        fetch(notifyUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-support-token': process.env.SUPPORT_SYNC_TOKEN || '' },
          body: JSON.stringify({
            tenant: t0?.slug || 'tenant',
            tenantName: t0?.name || '',
            chatId,
            fromName: full.author?.name || 'Пользователь',
            content: full.content || '',
          }),
        }).catch(() => {});
      }
      const flagUsers = await prisma.user.findMany({
        where: { role: { canSeeAllSupportTickets: true }, id: { not: req.user!.id } },
        select: { id: true },
      });
      const flagIds = flagUsers.map(u => u.id).filter(id => !memberIds.includes(id) && !mainNotifiedIds.includes(id));
      if (flagIds.length) {
        invalidateMenuBadges(flagIds);
        broadcastToUsers('chat', flagIds, { action: 'new_message', message: full });
        const authorName = full.author?.name || 'Пользователь';
        const body = (full.content || '').length > 100 ? full.content.slice(0, 100) + '...' : (full.content || 'Вложение');
        for (const uid of flagIds) {
          sendPushToUser(uid, { title: `${authorName} → поддержка`, body, url: '/platform/support-chats', kind: 'chat' }, 'chat').catch(() => {});
        }
      }
      // На главном домене админы уже получили единый createNotification+push;
      // участники-админы не должны получить второй push через notifyChatMembers.
      notifyChatMembers(chat, full, req.user!.id, mentionIds || [], mainNotifiedIds).catch(() => {});
    }

    res.status(201).json(full);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Редактирование сообщения (только автор; «(ред.)» ставит фронтенд по editedAt)
router.patch('/chats/:chatId/messages/:messageId', async (req: AuthRequest, res) => {
  try {
    const { content } = z.object({ content: z.string().min(1).max(2000) }).parse(req.body);
    const message = await prisma.chatMessage.findUnique({ where: { id: req.params.messageId } });
    if (!message || message.chatId !== req.params.chatId) {
      return res.status(404).json({ error: 'Сообщение не найдено' });
    }
    if (message.authorId !== req.user!.id) {
      return res.status(403).json({ error: 'Редактировать можно только своё сообщение' });
    }
    const updated = await prisma.chatMessage.update({
      where: { id: message.id },
      data: { content, editedAt: new Date() },
      include: messageInclude,
    });
    const memberIds = (await prisma.chatMember.findMany({ where: { chatId: message.chatId! }, select: { userId: true } })).map(m => m.userId);
    broadcastMessage(message.chatId!, memberIds, 'edit_message', { message: { ...updated, attachments: await attachmentsFor([updated.id]).then(a => a.filter(x => x.entityId === updated.id)) } });
    res.json(updated);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Закрепить / открепить сообщение (автор сообщения, создатель чата, платформенный админ)
router.post('/chats/:chatId/messages/:messageId/pin', async (req: AuthRequest, res) => {
  const chat = await prisma.chat.findUnique({ where: { id: req.params.chatId } });
  const message = await prisma.chatMessage.findUnique({ where: { id: req.params.messageId } });
  if (!chat || !message || message.chatId !== chat.id) {
    return res.status(404).json({ error: 'Сообщение не найдено' });
  }
  const staff = await isStaffUser(req.user!.id);
  const canPin = staff || req.user?.role === 'admin';
  if (!canPin) {
    return res.status(403).json({ error: 'Закреплять сообщения могут только сотрудники' });
  }
  const unpin = chat.pinnedMessageId === message.id;
  await prisma.chat.update({
    where: { id: chat.id },
    data: { pinnedMessageId: unpin ? null : message.id },
  });
  const pinnedMessage = unpin ? null : await prisma.chatMessage.findUnique({
    where: { id: message.id },
    include: { author: { select: { id: true, name: true } } },
  });
  const memberIds = (await prisma.chatMember.findMany({ where: { chatId: chat.id }, select: { userId: true } })).map(m => m.userId);
  broadcastMessage(chat.id, memberIds, 'chat_pinned', { chatId: chat.id, pinnedMessage });
  res.json({ pinnedMessage });
});

// Пересылка сообщения в другие чаты
router.post('/chats/:chatId/messages/:messageId/forward', async (req: AuthRequest, res) => {
  try {
    const { toChatIds } = z.object({ toChatIds: z.array(z.string()).min(1).max(10) }).parse(req.body);
    const original = await prisma.chatMessage.findUnique({
      where: { id: req.params.messageId },
      include: { author: { select: { name: true } } },
    });
    if (!original || original.chatId !== req.params.chatId || original.deletedAt) {
      return res.status(404).json({ error: 'Сообщение не найдено' });
    }
    const originalAttachments = await prisma.fileAttachment.findMany({
      where: { entityType: 'chat', entityId: original.id },
    });
    const created = [];
    for (const targetId of [...new Set(toChatIds)]) {
      if (!(await canAccessChat(targetId, req))) continue;
      await prisma.chatMember.upsert({
        where: { chatId_userId: { chatId: targetId, userId: req.user!.id } },
        update: {},
        create: { chatId: targetId, userId: req.user!.id },
      });
      const message = await prisma.chatMessage.create({
        data: {
          content: original.content,
          chatId: targetId,
          authorId: req.user!.id,
          // Пометка пересланного сообщения — автор оригинала
          forwardedFromName: original.author?.name || 'Неизвестный',
        },
        include: messageInclude,
      });
      // Копии вложений со ссылкой на те же файлы
      for (const att of originalAttachments) {
        await prisma.fileAttachment.create({
          data: {
            filename: att.filename,
            originalName: att.originalName,
            mimeType: att.mimeType,
            size: att.size,
            path: att.path,
            entityType: 'chat',
            entityId: message.id,
            authorId: req.user!.id,
          },
        });
      }
      const attachments = await prisma.fileAttachment.findMany({ where: { entityType: 'chat', entityId: message.id } });
      const full = { ...message, attachments };
      const memberIds = (await prisma.chatMember.findMany({ where: { chatId: targetId }, select: { userId: true } })).map(m => m.userId);
      for (const uid of memberIds) {
        broadcastToUsers('chat', [uid], { action: 'new_message', message: full, viewing: isViewingChat(uid, targetId) });
      }
      const chat = await prisma.chat.findUniqueOrThrow({ where: { id: targetId } });
      invalidateMenuBadges(memberIds.filter(id => id !== req.user!.id));
      notifyChatMembers(chat, full, req.user!.id, []).catch(() => {});
      created.push(full);
    }
    res.status(201).json(created);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Отметить прочтённым (до последнего или до указанного сообщения)
router.post('/chats/:chatId/read', async (req: AuthRequest, res) => {
  const chatId = req.params.chatId;
  if (!(await canAccessChat(chatId, req))) {
    return res.status(403).json({ error: 'Нет доступа к чату' });
  }
  let at = new Date();
  const messageId = (req.body as any)?.messageId as string | undefined;
  if (messageId) {
    const msg = await prisma.chatMessage.findUnique({ where: { id: messageId }, select: { createdAt: true } });
    if (msg) at = msg.createdAt;
  }
  const me = await prisma.chatMember.upsert({
    where: { chatId_userId: { chatId, userId: req.user!.id } },
    update: { lastReadAt: at },
    create: { chatId, userId: req.user!.id, lastReadAt: at },
  });
  const memberIds = (await prisma.chatMember.findMany({ where: { chatId }, select: { userId: true } })).map(m => m.userId);
  broadcastToUsers('chat', memberIds.filter(id => id !== req.user!.id), {
    action: 'chat_read',
    chatId,
    userId: req.user!.id,
    lastReadAt: me.lastReadAt,
  });
  // Пилюля «Чат» прочитавшего пересчитывается сразу, а не через TTL кэша
  invalidateMenuBadges([req.user!.id]);
  res.json({ lastReadAt: me.lastReadAt });
});

// Heartbeat «смотрю этот чат на экране» — фронт шлёт { chatId } каждые ~25 с,
// пока комната открыта, и { chatId: null } при закрытии. Участвует в подавлении
// push-уведомлений для открытого чата (isViewingChat)
router.post('/viewing', async (req: AuthRequest, res) => {
  const chatId = (req.body as any)?.chatId as string | null | undefined;
  if (chatId && (await canAccessChat(chatId, req))) {
    viewingChats.set(req.user!.id, { chatId, until: Date.now() + VIEWING_TTL_MS });
  } else {
    viewingChats.delete(req.user!.id);
  }
  res.json({ ok: true });
});

// Индикатор «печатает…» — без persist, просто SSE-событие
router.post('/chats/:chatId/typing', async (req: AuthRequest, res) => {
  const chatId = req.params.chatId;
  if (!(await canAccessChat(chatId, req))) return res.json({ ok: true });
  const memberIds = (await prisma.chatMember.findMany({ where: { chatId }, select: { userId: true } })).map(m => m.userId);
  broadcastToUsers('chat', memberIds.filter(id => id !== req.user!.id), {
    action: 'chat_typing',
    chatId,
    user: { id: req.user!.id, name: req.user!.name },
  });
  res.json({ ok: true });
});

// Mute: { mutedUntil: ISO | null }
router.post('/chats/:chatId/mute', async (req: AuthRequest, res) => {
  try {
    const { mutedUntil } = z.object({ mutedUntil: z.string().datetime().nullable() }).parse(req.body);
    const chatId = req.params.chatId;
    if (!(await canAccessChat(chatId, req))) {
      return res.status(403).json({ error: 'Нет доступа к чату' });
    }
    await prisma.chatMember.upsert({
      where: { chatId_userId: { chatId, userId: req.user!.id } },
      update: { mutedUntil: mutedUntil ? new Date(mutedUntil) : null },
      create: { chatId, userId: req.user!.id, mutedUntil: mutedUntil ? new Date(mutedUntil) : null },
    });
    res.json({ mutedUntil });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Редактирование чата: название группы, состав участников (создатель чата)
router.patch('/chats/:chatId', async (req: AuthRequest, res) => {
  try {
    const chat = await prisma.chat.findUnique({ where: { id: req.params.chatId }, include: { members: true } });
    if (!chat) return res.status(404).json({ error: 'Чат не найден' });
    const isAdmin = req.user?.role === 'admin';
    const canEdit = chat.createdById === req.user!.id || req.user?.canAccessSupportChat === true;
    // Аватар группы — только создателю (общий чат — админу, как было)
    const canAvatar = (chat.type === 'group' && chat.createdById === req.user!.id) || (chat.type === 'global' && isAdmin);
    // Состав группы меняет только создатель
    const canEditMembers = chat.type === 'group' && chat.createdById === req.user!.id;
    // Общий чат редактируется только администратором и только аватаром; поддержку нельзя редактировать
    const body0 = (req.body || {}) as any;
    const onlyAvatar = body0.avatar !== undefined && !body0.title && !(body0.addMemberIds?.length) && !(body0.removeMemberIds?.length);
    if (chat.type === 'support' || (chat.type === 'global' && !(onlyAvatar && isAdmin))) {
      return res.status(400).json({ error: 'Этот чат нельзя редактировать' });
    }
    if (!canEdit && !canAvatar && !canEditMembers) return res.status(403).json({ error: 'Редактировать может создатель чата или администратор' });

    const { title, avatar, addMemberIds, removeMemberIds } = z.object({
      title: z.string().min(1).max(60).optional(),
      avatar: z.string().max(500).nullable().optional(),
      addMemberIds: z.array(z.string()).optional(),
      removeMemberIds: z.array(z.string()).optional(),
    }).parse(req.body);

    // Жёсткая проверка прав на сервере для группы
    if (chat.type === 'group' && (addMemberIds?.length || removeMemberIds?.length) && chat.createdById !== req.user!.id) {
      return res.status(403).json({ error: 'Добавлять и удалять участников может только создатель группы' });
    }
    if (avatar !== undefined && chat.type === 'group' && chat.createdById !== req.user!.id) {
      return res.status(403).json({ error: 'Менять аватар группы может только её создатель' });
    }
    if (title && chat.type === 'group' && chat.createdById !== req.user!.id) {
      return res.status(403).json({ error: 'Менять название группы может только её создатель' });
    }
    if (chat.type === 'group' && title && chat.createdById === req.user!.id) {
      await prisma.chat.update({ where: { id: chat.id }, data: { title: title.trim() } });
    }
    if (avatar !== undefined && (chat.type === 'group' || chat.type === 'global') && canAvatar) {
      await prisma.chat.update({ where: { id: chat.id }, data: { avatar: avatar || null } });
    }
    if (addMemberIds?.length) {
      // Внешних гостей одной группы нельзя добавлять в другие чаты
      const guestsToBlock = await prisma.user.findMany({
        where: { id: { in: addMemberIds }, email: { endsWith: '@group-invite.local' } },
        select: { id: true },
      });
      const blockedIds = new Set(guestsToBlock.map(g => g.id));
      const cleanIds = addMemberIds.filter(id => !blockedIds.has(id));
      await prisma.chatMember.createMany({
        data: cleanIds.filter(id => !chat.members.some(m => m.userId === id)).map(id => ({ chatId: chat.id, userId: id })),
        skipDuplicates: true,
      });
    }
    if (removeMemberIds?.length) {
      // Создателя удалить нельзя; группу нельзя опустошить — должен остаться хотя бы один участник
      const removable = removeMemberIds.filter(id => id !== chat.createdById);
      if (removable.length >= chat.members.length) {
        return res.status(400).json({ error: 'Нельзя удалить всех участников группы' });
      }
      if (removable.length) {
        await prisma.chatMember.deleteMany({
          where: { chatId: chat.id, userId: { in: removable } },
        });
      }
    }
    const memberIds = (await prisma.chatMember.findMany({ where: { chatId: chat.id }, select: { userId: true } })).map(m => m.userId);
    // Удалённым участникам тоже шлём событие — у них чат должен исчезнуть из списка
    const removedIds = (removeMemberIds || []).filter(id => id !== chat.createdById);
    broadcastToUsers('chat', [...new Set([...memberIds, ...removedIds])], { action: 'chats_changed' });
    res.json(await chatSummary(chat.id, req.user!.id));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Очистка чата: scope 'me' — у себя (cursor clearedAt), 'all' — для всех (мягкое удаление сообщений, создатель)
// Пригласительная ссылка группы — только создателю группы
router.get('/chats/:chatId/invite-link', async (req: AuthRequest, res) => {
  try {
    const chat = await prisma.chat.findUnique({ where: { id: req.params.chatId } });
    if (!chat || chat.type !== 'group') return res.status(404).json({ error: 'Группа не найдена' });
    if (chat.createdById !== req.user!.id) {
      return res.status(403).json({ error: 'Ссылку приглашения может получить только создатель группы' });
    }
    const code = makeInviteCode(chat.id);
    res.json({ code, path: `/join/${code}` });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/chats/:chatId/clear', async (req: AuthRequest, res) => {
  try {
    const chat = await prisma.chat.findUnique({ where: { id: req.params.chatId } });
    if (!chat) return res.status(404).json({ error: 'Чат не найден' });
    if (!(await canAccessChat(chat.id, req))) return res.status(403).json({ error: 'Нет доступа к чату' });
    const { scope } = z.object({ scope: z.enum(['me', 'all']) }).parse(req.body);

    if (scope === 'me') {
      await prisma.chatMember.upsert({
        where: { chatId_userId: { chatId: chat.id, userId: req.user!.id } },
        update: { clearedAt: new Date(), lastReadAt: new Date() },
        create: { chatId: chat.id, userId: req.user!.id, clearedAt: new Date(), lastReadAt: new Date() },
      });
      invalidateMenuBadges([req.user!.id]);
      return res.json({ ok: true });
    }

    if (chat.type === 'global' || chat.type === 'support') {
      return res.status(400).json({ error: 'Этот чат нельзя очистить для всех' });
    }
    if (chat.createdById !== req.user!.id && req.user?.canAccessSupportChat !== true) {
      return res.status(403).json({ error: 'Очистить для всех может создатель чата' });
    }
    await prisma.chatMessage.updateMany({
      where: { chatId: chat.id, deletedAt: null },
      data: { deletedAt: new Date(), content: '[удалено]' },
    });
    const memberIds = (await prisma.chatMember.findMany({ where: { chatId: chat.id }, select: { userId: true } })).map(m => m.userId);
    broadcastToUsers('chat', memberIds, { action: 'chats_changed' });
    invalidateMenuBadges(memberIds);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Покинуть чат (личный или группа; общий и поддержку покинуть нельзя)
router.post('/chats/:chatId/leave', async (req: AuthRequest, res) => {
  const chat = await prisma.chat.findUnique({ where: { id: req.params.chatId } });
  if (!chat) return res.status(404).json({ error: 'Чат не найден' });
  if (chat.type === 'global' || chat.type === 'support') {
    return res.status(400).json({ error: 'Этот чат нельзя покинуть' });
  }
  if (chat.type === 'group' && chat.createdById === req.user!.id) {
    return res.status(400).json({ error: 'Создатель группы не может её покинуть — удалите чат или передайте права' });
  }
  await prisma.chatMember.deleteMany({ where: { chatId: chat.id, userId: req.user!.id } });
  const rest = await prisma.chatMember.count({ where: { chatId: chat.id } });
  const memberIds = (await prisma.chatMember.findMany({ where: { chatId: chat.id }, select: { userId: true } })).map(m => m.userId);
  broadcastToUsers('chat', [...memberIds, req.user!.id], { action: 'chats_changed' });
  if (rest === 0) await prisma.chat.delete({ where: { id: chat.id } }).catch(() => {});
  res.json({ ok: true });
});

// Удалить чат полностью (создатель; личный или группа)
router.delete('/chats/:chatId', async (req: AuthRequest, res) => {
  const chat = await prisma.chat.findUnique({ where: { id: req.params.chatId }, include: { members: true } });
  if (!chat) return res.status(404).json({ error: 'Чат не найден' });
  if (chat.type === 'global' || chat.type === 'support') {
    return res.status(400).json({ error: 'Этот чат нельзя удалить' });
  }
  if (chat.createdById !== req.user!.id && req.user?.canAccessSupportChat !== true) {
    return res.status(403).json({ error: 'Удалить может создатель чата' });
  }
  const memberIds = chat.members.map(m => m.userId);
  await prisma.chat.delete({ where: { id: chat.id } });
  broadcastToUsers('chat', memberIds, { action: 'chats_changed' });
  res.json({ ok: true });
});

// Поиск по сообщениям чата
router.get('/chats/:chatId/search', async (req: AuthRequest, res) => {
  const q = ((req.query.q as string) || '').trim();
  if (!q) return res.json([]);
  if (!(await canAccessChat(req.params.chatId, req))) {
    return res.status(403).json({ error: 'Нет доступа к чату' });
  }
  const messages = await prisma.chatMessage.findMany({
    where: { chatId: req.params.chatId, deletedAt: null, content: { contains: q, mode: 'insensitive' } },
    include: messageInclude,
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  const atts = await attachmentsFor(messages.map(m => m.id));
  res.json(messages.map(m => ({ ...m, attachments: atts.filter(a => a.entityId === m.id) })));
});

// Голосование в опросе (toggle; в одиночном опросе снимает прочие голоса)
router.post('/polls/:optionId/vote', async (req: AuthRequest, res) => {
  const userId = req.user!.id;
  const option = await prisma.chatPollOption.findUnique({
    where: { id: req.params.optionId },
    include: { poll: { include: { message: { select: { chatId: true } } } } },
  });
  if (!option?.poll.message.chatId || !(await canAccessChat(option.poll.message.chatId, req))) {
    return res.status(403).json({ error: 'Нет доступа к опросу' });
  }
  const existing = await prisma.chatPollVote.findFirst({
    where: { optionId: option.id, userId },
  });
  if (existing) {
    await prisma.chatPollVote.delete({ where: { id: existing.id } });
  } else {
    if (!option.poll.multiple) {
      await prisma.chatPollVote.deleteMany({
        where: { userId, option: { pollId: option.pollId } },
      });
    }
    await prisma.chatPollVote.create({ data: { optionId: option.id, userId } });
  }
  const message = await prisma.chatMessage.findUnique({
    where: { id: option.poll.messageId ?? undefined },
    include: messageInclude,
  });
  if (message?.chatId) {
    const memberIds = (await prisma.chatMember.findMany({ where: { chatId: message.chatId }, select: { userId: true } })).map(m => m.userId);
    broadcastMessage(message.chatId, memberIds, 'update_poll', { message });
  }
  res.json(message);
});

// Превратить сообщение в задачу CRM (текст + копии вложений)
router.post('/chats/:chatId/messages/:messageId/task', async (req: AuthRequest, res) => {
  try {
    const message = await prisma.chatMessage.findUnique({
      where: { id: req.params.messageId },
      include: { chat: true },
    });
    if (!message || message.chatId !== req.params.chatId || message.deletedAt) {
      return res.status(404).json({ error: 'Сообщение не найдено' });
    }
    const staff = await isStaffUser(req.user!.id);
    if (!staff && req.user?.canAccessSupportChat !== true) {
      return res.status(403).json({ error: 'Создавать задачи из чата могут только сотрудники' });
    }
    const plain = message.content.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const title = (plain.length > 100 ? plain.slice(0, 100) + '…' : plain) || 'Задача из чата';
    const chatTitle = message.chat?.type === 'group' ? `«${message.chat.title}»` : message.chat?.type === 'global' ? 'Общий чат' : message.chat?.type === 'support' ? 'Поддержка WeLANS' : 'личный чат';
    const task = await prisma.task.create({
      data: {
        title,
        description: `Сообщение из чата ${chatTitle}:\n\n${message.content}`,
        status: 'open',
        priority: 'medium',
        creatorId: req.user!.id,
      },
    });
    // Копии вложений сообщения — на задачу
    const attachments = await prisma.fileAttachment.findMany({
      where: { entityType: 'chat', entityId: message.id },
    });
    for (const att of attachments) {
      await prisma.fileAttachment.create({
        data: {
          filename: att.filename,
          originalName: att.originalName,
          mimeType: att.mimeType,
          size: att.size,
          path: att.path,
          entityType: 'task',
          entityId: task.id,
          authorId: req.user!.id,
        },
      });
    }
    await prisma.activity.create({ data: { action: 'created', entity: 'task', entityId: task.id, userId: req.user!.id } });
    res.status(201).json({ taskId: task.id });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ============================================================
// Support: зеркалирование на платформу и служебный токен-роутер
// ============================================================

// Роутер служебного доступа платформы к чату поддержки (без сессии, по общему токену).
// Платформа проксирует сюда запросы с заголовком Host соответствующего tenant'а.
export const supportTokenRouter = Router();

function supportTokenOk(req: any): boolean {
  const token = process.env.SUPPORT_SYNC_TOKEN;
  return !!token && req.get('x-support-token') === token;
}

// ===== Служебные операции платформы в тредах поддержки (зеркало функций чата) =====

// Реакция на сообщение обращения
supportTokenRouter.post('/support/react', async (req, res) => {
  try {
    if (!supportTokenOk(req)) return res.status(401).json({ error: 'Неверный токен' });
    const { chatId, messageId, emoji } = z.object({
      chatId: z.string().min(1),
      messageId: z.string().min(1),
      emoji: z.string().min(1).max(10),
    }).parse(req.body);
    const message = await prisma.chatMessage.findFirst({ where: { id: messageId, chatId, deletedAt: null } });
    if (!message) return res.status(404).json({ error: 'Сообщение не найдено' });
    const supportUser = await ensureSupportUser();
    const existing = await prisma.chatReaction.findFirst({ where: { messageId, userId: supportUser.id, emoji } });
    if (existing) await prisma.chatReaction.delete({ where: { id: existing.id } });
    else await prisma.chatReaction.create({ data: { messageId, userId: supportUser.id, emoji } });
    const updated = await prisma.chatMessage.findUnique({ where: { id: messageId }, include: messageInclude });
    const memberIds = (await prisma.chatMember.findMany({ where: { chatId }, select: { userId: true } })).map(m => m.userId);
    broadcastMessage(chatId, memberIds, 'update_reaction', { message: { ...updated, attachments: await attachmentsFor([messageId]).then(a => a.filter(x => x.entityId === messageId)) } });
    res.json(updated);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Редактирование сообщения поддержки
supportTokenRouter.patch('/support/message', async (req, res) => {
  try {
    if (!supportTokenOk(req)) return res.status(401).json({ error: 'Неверный токен' });
    const { chatId, messageId, content } = z.object({
      chatId: z.string().min(1),
      messageId: z.string().min(1),
      content: z.string().min(1).max(2000),
    }).parse(req.body);
    const supportUser = await ensureSupportUser();
    const message = await prisma.chatMessage.findFirst({ where: { id: messageId, chatId, authorId: supportUser.id, deletedAt: null } });
    if (!message) return res.status(404).json({ error: 'Сообщение не найдено' });
    const updated = await prisma.chatMessage.update({
      where: { id: messageId },
      data: { content, editedAt: new Date() },
      include: messageInclude,
    });
    const memberIds = (await prisma.chatMember.findMany({ where: { chatId }, select: { userId: true } })).map(m => m.userId);
    broadcastMessage(chatId, memberIds, 'edit_message', { message: { ...updated, attachments: await attachmentsFor([messageId]).then(a => a.filter(x => x.entityId === messageId)) } });
    res.json(updated);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Удаление сообщения поддержки (мягкое)
supportTokenRouter.post('/support/delete', async (req, res) => {
  try {
    if (!supportTokenOk(req)) return res.status(401).json({ error: 'Неверный токен' });
    const { chatId, messageId } = z.object({ chatId: z.string().min(1), messageId: z.string().min(1) }).parse(req.body);
    const supportUser = await ensureSupportUser();
    const message = await prisma.chatMessage.findFirst({ where: { id: messageId, chatId, authorId: supportUser.id, deletedAt: null } });
    if (!message) return res.status(404).json({ error: 'Сообщение не найдено' });
    await prisma.chatMessage.update({ where: { id: messageId }, data: { deletedAt: new Date(), content: '[удалено]' } });
    const memberIds = (await prisma.chatMember.findMany({ where: { chatId }, select: { userId: true } })).map(m => m.userId);
    broadcastMessage(chatId, memberIds, 'delete_message', { chatId, messageId });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Закреп/откреп в треде поддержки
supportTokenRouter.post('/support/pin', async (req, res) => {
  try {
    if (!supportTokenOk(req)) return res.status(401).json({ error: 'Неверный токен' });
    const { chatId, messageId } = z.object({ chatId: z.string().min(1), messageId: z.string().min(1) }).parse(req.body);
    const chat = await prisma.chat.findFirst({ where: { id: chatId, type: 'support' } });
    const message = await prisma.chatMessage.findFirst({ where: { id: messageId, chatId, deletedAt: null } });
    if (!chat || !message) return res.status(404).json({ error: 'Не найдено' });
    const unpin = chat.pinnedMessageId === messageId;
    await prisma.chat.update({ where: { id: chatId }, data: { pinnedMessageId: unpin ? null : messageId } });
    const pinnedMessage = unpin ? null : await prisma.chatMessage.findUnique({ where: { id: messageId }, include: { author: { select: { id: true, name: true } } } });
    const memberIds = (await prisma.chatMember.findMany({ where: { chatId }, select: { userId: true } })).map(m => m.userId);
    broadcastMessage(chatId, memberIds, 'chat_pinned', { chatId, pinnedMessage });
    res.json({ pinnedMessage });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Сообщение обращения -> задача в CRM тенанта (автор — служебная поддержка)
supportTokenRouter.post('/support/task', async (req, res) => {
  try {
    if (!supportTokenOk(req)) return res.status(401).json({ error: 'Неверный токен' });
    const { chatId, messageId } = z.object({ chatId: z.string().min(1), messageId: z.string().min(1) }).parse(req.body);
    const message = await prisma.chatMessage.findFirst({ where: { id: messageId, chatId, deletedAt: null }, include: { author: true } });
    if (!message) return res.status(404).json({ error: 'Сообщение не найдено' });
    const supportUser = await ensureSupportUser();
    const plain = message.content.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const title = (plain.length > 100 ? plain.slice(0, 100) + '…' : plain) || 'Обращение в поддержку';
    const task = await prisma.task.create({
      data: {
        title,
        description: `Обращение в поддержку от ${message.author?.name || 'пользователя'}:\n\n${message.content}`,
        status: 'open',
        priority: 'medium',
        creatorId: supportUser.id,
      },
    });
    const attachments = await prisma.fileAttachment.findMany({ where: { entityType: 'chat', entityId: message.id } });
    for (const att of attachments) {
      await prisma.fileAttachment.create({
        data: { filename: att.filename, originalName: att.originalName, mimeType: att.mimeType, size: att.size, path: att.path, entityType: 'task', entityId: task.id, authorId: supportUser.id },
      });
    }
    await prisma.activity.create({ data: { action: 'created', entity: 'task', entityId: task.id, userId: supportUser.id } });
    res.status(201).json({ taskId: task.id });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Напоминание из сообщения обращения (напомнить платформе перезвонить/проверить)
supportTokenRouter.post('/support/reminder', async (req, res) => {
  try {
    if (!supportTokenOk(req)) return res.status(401).json({ error: 'Неверный токен' });
    const { chatId, messageId, remindAt } = z.object({
      chatId: z.string().min(1),
      messageId: z.string().min(1),
      remindAt: z.string().datetime(),
    }).parse(req.body);
    const message = await prisma.chatMessage.findFirst({ where: { id: messageId, chatId, deletedAt: null }, include: { author: true } });
    if (!message) return res.status(404).json({ error: 'Сообщение не найдено' });
    const supportUser = await ensureSupportUser();
    const plain = message.content.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const title = (plain.length > 80 ? plain.slice(0, 80) + '…' : plain) || 'Напоминание из поддержки';
    const reminder = await prisma.reminder.create({
      data: {
        title,
        content: `Из обращения в поддержку (${message.author?.name || 'пользователь'}):\n\n${message.content}`,
        remindAt: new Date(remindAt),
        userId: supportUser.id,
      },
    });
    res.status(201).json({ id: reminder.id });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Отметка прочтения треда (клиент прочитал ответ — для ✓✓ у платформы)
supportTokenRouter.post('/support/read', async (req, res) => {
  try {
    if (!supportTokenOk(req)) return res.status(401).json({ error: 'Неверный токен' });
    const { chatId } = z.object({ chatId: z.string().min(1) }).parse(req.body);
    const supportUser = await ensureSupportUser();
    await prisma.chatMember.upsert({
      where: { chatId_userId: { chatId, userId: supportUser.id } },
      update: { lastReadAt: new Date() },
      create: { chatId, userId: supportUser.id, lastReadAt: new Date() },
    });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Список обращений в поддержку (для админки платформы) — по одному треду на пользователя
supportTokenRouter.get('/support/threads', async (req, res) => {
  try {
    if (!supportTokenOk(req)) return res.status(401).json({ error: 'Неверный токен' });
    const chats = await prisma.chat.findMany({
      where: { type: 'support' },
      include: {
        members: { include: { user: { select: { id: true, name: true, email: true } } } },
        messages: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' }, take: 1, include: { author: { select: { id: true, name: true } } } },
      },
      orderBy: { createdAt: 'asc' },
    });
    const tenant = currentTenant();
    res.json({
      tenant: tenant ? (tenant.isMain ? 'main' : tenant.slug) : 'main',
      tenantName: tenant?.name || '',
      threads: chats
        .map(c => ({
          chatId: c.id,
          user: c.members[0]?.user || null,
          lastMessage: c.messages[0] || null,
        }))
        // пустые треды (пользователь открыл чат, но не писал) не показываем
        .filter(t => t.user && t.lastMessage)
        .sort((a, b) => {
          const ta = a.lastMessage ? new Date(a.lastMessage.createdAt).getTime() : 0;
          const tb = b.lastMessage ? new Date(b.lastMessage.createdAt).getTime() : 0;
          return tb - ta;
        }),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Переписка конкретного обращения (для админки платформы)
supportTokenRouter.get('/support/thread', async (req, res) => {
  try {
    if (!supportTokenOk(req)) return res.status(401).json({ error: 'Неверный токен' });
    const chatId = String(req.query.chatId || '');
    const chat = await prisma.chat.findFirst({
      where: { id: chatId, type: 'support' },
      include: {
        members: { include: { user: { select: { id: true, name: true, email: true } } } },
        pinnedMessage: { include: { author: { select: { id: true, name: true } } } },
      },
    });
    if (!chat) return res.status(404).json({ error: 'Обращение не найдено' });
    const { messages } = await loadMessages(chat.id);
    const supportUserRow = await prisma.user.findUnique({ where: { email: 'support@platform.welans.local' } });
    const memberReads = await prisma.chatMember.findMany({ where: { chatId: chat.id }, select: { userId: true, lastReadAt: true } });
    const tenant = currentTenant();
    res.json({
      tenant: tenant ? (tenant.isMain ? 'main' : tenant.slug) : 'main',
      tenantName: tenant?.name || '',
      chatId: chat.id,
      user: chat.members[0]?.user || null,
      pinnedMessage: chat.pinnedMessage,
      messages,
      supportUserId: supportUserRow?.id || null,
      reads: memberReads,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Ответ платформы: сообщение от имени «Поддержка WeLANS» в конкретное обращение
supportTokenRouter.post('/support/reply', async (req, res) => {
  try {
    if (!supportTokenOk(req)) return res.status(401).json({ error: 'Неверный токен' });
    const { chatId, content, attachmentIds, replyToId } = z.object({
      chatId: z.string().min(1),
      content: z.string().max(2000).default(''),
      attachmentIds: z.array(z.string()).optional(),
      replyToId: z.string().optional(),
    }).parse(req.body);
    if (!content.trim() && !attachmentIds?.length) return res.status(400).json({ error: 'Пустой ответ' });
    const chat = await prisma.chat.findFirst({ where: { id: chatId, type: 'support' } });
    if (!chat) return res.status(404).json({ error: 'Обращение не найдено' });
    const supportUser = await ensureSupportUser();
    const message = await prisma.chatMessage.create({
      data: { content: content || '📎 Вложение', chatId: chat.id, authorId: supportUser.id, replyToId: replyToId || null },
      include: messageInclude,
    });
    if (attachmentIds?.length) {
      await prisma.fileAttachment.updateMany({
        where: { id: { in: attachmentIds }, entityType: 'chat' },
        data: { entityId: message.id },
      });
    }
    const msgAttachments = await prisma.fileAttachment.findMany({ where: { entityType: 'chat', entityId: message.id } });
    const memberIds = (await prisma.chatMember.findMany({ where: { chatId: chat.id }, select: { userId: true } })).map(m => m.userId);
    for (const uid of memberIds) {
      broadcastToUsers('chat', [uid], { action: 'new_message', message: { ...message, attachments: msgAttachments }, viewing: isViewingChat(uid, chat.id) });
    }
    invalidateMenuBadges(memberIds.filter(uid => uid !== supportUser.id));
    for (const uid of memberIds) {
      if (uid === supportUser.id) continue;
      sendPushToUser(uid, { title: 'Поддержка WeLANS', body: content.length > 100 ? content.slice(0, 100) + '...' : content, url: '/', kind: 'chat' }, 'chat').catch(() => {});
    }
    res.status(201).json(message);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ============================================================
// Legacy-эндпоинты общего чата (совместимость с виджетом FloatingGlobalChat)
// ============================================================

const createSchema = z.object({
  content: z.string().min(1, 'Сообщение не может быть пустым').max(2000),
  replyToId: z.string().optional(),
  recipientIds: z.array(z.string()).optional(),
  attachmentIds: z.array(z.string()).optional(),
});

// Получить сообщения общего чата (пагинация по курсору; личные через recipients — legacy)
router.get('/', async (req: AuthRequest, res) => {
  const { afterId, beforeId } = req.query;
  const userId = req.user!.id;
  if (req.user?.canAccessChat === false) {
    return res.status(403).json({ error: 'Доступ к чату запрещён' });
  }
  const global = await ensureGlobalChat();
  await prisma.chatMember.upsert({
    where: { chatId_userId: { chatId: global.id, userId } },
    update: {},
    create: { chatId: global.id, userId },
  });

  // Публичные сообщения общего чата + мои личные/групповые чаты (совместимость с виджетом)
  const memberChatIds = (await prisma.chatMember.findMany({ where: { userId }, select: { chatId: true } })).map(m => m.chatId);
  const baseWhere = {
    deletedAt: null,
    OR: [
      { chatId: global.id, recipients: { none: {} } },
      { chatId: { in: memberChatIds }, chat: { type: { in: ['direct', 'group'] } } },
    ],
  };

  let messages;
  let hasMore = false;

  if (afterId) {
    messages = await prisma.chatMessage.findMany({
      where: { ...baseWhere, id: { gt: afterId as string } },
      include: messageInclude,
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
  } else if (beforeId) {
    const batch = await prisma.chatMessage.findMany({
      where: { ...baseWhere, id: { lt: beforeId as string } },
      include: messageInclude,
      orderBy: { createdAt: 'desc' },
      take: PAGE_SIZE + 1,
    });
    hasMore = batch.length > PAGE_SIZE;
    messages = batch.slice(0, PAGE_SIZE).reverse();
  } else {
    const batch = await prisma.chatMessage.findMany({
      where: baseWhere,
      include: messageInclude,
      orderBy: { createdAt: 'desc' },
      take: PAGE_SIZE + 1,
    });
    hasMore = batch.length > PAGE_SIZE;
    messages = batch.slice(0, PAGE_SIZE).reverse();
  }

  const atts = await attachmentsFor(messages.map(m => m.id));
  res.setHeader('X-Chat-Has-More', hasMore ? 'true' : 'false');
  res.json(messages.map(m => ({ ...m, attachments: atts.filter(a => a.entityId === m.id) })));
});

// Отправить в общий чат (legacy: личные сообщения через recipientIds)
router.post('/', async (req: AuthRequest, res) => {
  try {
    const { content, replyToId, recipientIds, attachmentIds } = createSchema.parse(req.body);
    if (req.user?.canAccessChat === false) {
      return res.status(403).json({ error: 'Доступ к чату запрещён' });
    }
    const global = await ensureGlobalChat();
    await prisma.chatMember.upsert({
      where: { chatId_userId: { chatId: global.id, userId: req.user!.id } },
      update: {},
      create: { chatId: global.id, userId: req.user!.id },
    });

    // Личные сообщения виджета — в личный/групповой чат, НЕ в общий (приватность)
    let targetChatId = global.id;
    const others = [...new Set((recipientIds || []).filter(id => id !== req.user!.id))];
    if (others.length === 1) {
      const candidates = await prisma.chat.findMany({ where: { type: 'direct', members: { some: { userId: req.user!.id } } }, include: { members: true } });
      let direct: any = candidates.find(c => c.members.length === 2 && c.members.some(m => m.userId === others[0]));
      if (!direct) {
        direct = await prisma.chat.create({ data: { type: 'direct', createdById: req.user!.id, members: { create: [{ userId: req.user!.id }, { userId: others[0] }] } } });
        broadcastToUsers('chat', others, { action: 'chats_changed' });
      }
      targetChatId = direct.id;
    } else if (others.length > 1) {
      const all = [...new Set([req.user!.id, ...others])];
      const grp = await prisma.chat.create({ data: { type: 'group', title: 'Переписка', createdById: req.user!.id, members: { create: all.map(id => ({ userId: id })) } } });
      broadcastToUsers('chat', others, { action: 'chats_changed' });
      targetChatId = grp.id;
    }
    await prisma.chatMember.upsert({
      where: { chatId_userId: { chatId: targetChatId, userId: req.user!.id } },
      update: {},
      create: { chatId: targetChatId, userId: req.user!.id },
    });

    const message = await prisma.chatMessage.create({
      data: {
        content,
        chatId: targetChatId,
        authorId: req.user!.id,
        replyToId: replyToId || null,
        recipients: recipientIds && recipientIds.length > 0
          ? { create: recipientIds.map(uid => ({ userId: uid })) }
          : undefined,
      },
      include: messageInclude,
    });

    if (attachmentIds && attachmentIds.length > 0) {
      await prisma.fileAttachment.updateMany({
        where: { id: { in: attachmentIds }, entityType: 'chat' },
        data: { entityId: message.id },
      });
    }
    const messageAttachments = await prisma.fileAttachment.findMany({
      where: { entityType: 'chat', entityId: message.id },
      include: { author: { select: { id: true, name: true, avatar: true } } },
    });
    const full = { ...message, attachments: messageAttachments };

    await prisma.chatMember.update({
      where: { chatId_userId: { chatId: targetChatId, userId: req.user!.id } },
      data: { lastReadAt: new Date() },
    });

    // Отправляем push: общим — всем, личным — получателям
    const isGeneralMessage = !recipientIds || recipientIds.length === 0;
    const authorName = message.author?.name || 'Пользователь';
    if (isGeneralMessage) {
      sendPushToAllUsers(
        { title: `${authorName} в общем чате`, body: content.length > 100 ? content.slice(0, 100) + '...' : content, url: '/', kind: 'chat' },
        req.user!.id
      ).catch(err => console.error('[Chat Push] Failed:', err));
    } else {
      for (const recipientId of recipientIds) {
        if (recipientId === req.user!.id) continue;
        sendPushToUser(
          recipientId,
          { title: `Личное сообщение от ${authorName}`, body: content.length > 100 ? content.slice(0, 100) + '...' : content, url: '/', kind: 'chat' },
          'chat'
        ).catch(err => console.error('[Chat Push] Failed:', err));
      }
    }

    // SSE: общим — всем, личным — автору и получателям
    if (isGeneralMessage) {
      broadcast('chat', { action: 'new_message', message: full });
    } else {
      const memberIds2 = (await prisma.chatMember.findMany({ where: { chatId: targetChatId }, select: { userId: true } })).map(m => m.userId);
      for (const uid of (memberIds2.length ? memberIds2 : [...new Set([req.user!.id, ...(recipientIds || [])])])) {
        broadcastToUsers('chat', [uid], { action: 'new_message', message: full, viewing: isViewingChat(uid, targetChatId) });
      }
    }

    res.status(201).json(full);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Реакция (legacy-путь, работает для сообщений любого чата)
router.post('/:id/react', async (req: AuthRequest, res) => {
  const { emoji } = z.object({ emoji: z.string().min(1).max(10) }).parse(req.body);
  const messageId = req.params.id;
  const userId = req.user!.id;

  const message = await prisma.chatMessage.findUnique({ where: { id: messageId } });
  if (!message) return res.status(404).json({ error: 'Сообщение не найдено' });
  if (message.chatId && !(await canAccessChat(message.chatId, req))) {
    return res.status(403).json({ error: 'Доступ к чату запрещён' });
  }

  const existing = await prisma.chatReaction.findFirst({ where: { messageId, userId, emoji } });
  if (existing) {
    await prisma.chatReaction.delete({ where: { id: existing.id } });
  } else {
    await prisma.chatReaction.create({ data: { messageId, userId, emoji } });
  }

  const updated = await prisma.chatMessage.findUnique({ where: { id: messageId }, include: messageInclude });
  if (updated?.chatId) {
    const memberIds = (await prisma.chatMember.findMany({ where: { chatId: updated.chatId }, select: { userId: true } })).map(m => m.userId);
    const isPrivate = (updated.recipients?.length ?? 0) > 0;
    if (isPrivate) {
      broadcastToUsers('chat', memberIds, { action: 'update_reaction', message: { ...updated, attachments: await attachmentsFor([updated.id]).then(a => a.filter(x => x.entityId === updated.id)) } });
    } else {
      broadcast('chat', { action: 'update_reaction', message: { ...updated, attachments: await attachmentsFor([updated.id]).then(a => a.filter(x => x.entityId === updated.id)) } });
    }
  }
  res.json(updated);
});

// Удалить своё сообщение (мягкое удаление, любой чат)
router.delete('/:id', async (req: AuthRequest, res) => {
  const message = await prisma.chatMessage.findUnique({ where: { id: req.params.id } });
  if (!message) return res.status(404).json({ error: 'Сообщение не найдено' });
  if (message.chatId && !(await canAccessChat(message.chatId, req))) {
    return res.status(403).json({ error: 'Доступ к чату запрещён' });
  }
  if (message.authorId !== req.user!.id) {
    return res.status(403).json({ error: 'Нет прав на удаление' });
  }
  await prisma.chatMessage.update({
    where: { id: req.params.id },
    data: { deletedAt: new Date(), content: '[удалено]' },
  });
  // Реальное время: сообщение исчезает у всех участников чата без перезагрузки
  if (message.chatId) {
    const memberIds = (await prisma.chatMember.findMany({ where: { chatId: message.chatId }, select: { userId: true } })).map(m => m.userId);
    broadcastToUsers('chat', memberIds.length ? memberIds : [req.user!.id], { action: 'delete_message', chatId: message.chatId, messageId: message.id });
  } else {
    broadcast('chat', { action: 'delete_message', chatId: null, messageId: message.id });
  }
  res.json({ success: true });
});

export default router;
