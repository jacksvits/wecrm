import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import { sendPushToUser } from '../lib/push.js';
import { sendCallEvent, openCallRoom, closeCallRoom, openConfRoom, joinConfRoom, leaveConfRoom, closeConfRoom, getConfRoom, isUserInConference } from '../lib/call-hub.js';
import { broadcastToUsers } from '../lib/events.js';
import { isViewingChat } from './chat.js';
import { invalidateMenuBadges } from './menu-badges.js';

// Аудио/видеозвонки 1-на-1 между пользователями (WebRTC peer-to-peer).
// Этот роут — управление звонками (создание/акцепт/отклонение/завершение/история)
// + уведомление вызываемого через WebSocket и Web Push (в т.ч. когда CRM
// закрыта: push показывает системное уведомление с кнопками «Принять/Отклонить»,
// клик открывает CRM с ?call=<id> и автоподключением — уровень 1, задел под
// нативный Capacitor-клиент с ответом с экрана блокировки — уровень 2).
// SDP/ICE-обмен идёт по сигнальному WebSocket /api/calls/ws (см. calls-ws.ts).

const router = Router();
router.use(authMiddleware);

const RING_TIMEOUT_MS = 45000; // сколько звонок «звонит» до перехода в missed

// Таймеры «снятия трубки»: callId -> timeout
const ringTimers = new Map<string, NodeJS.Timeout>();

function clearRingTimer(callId: string) {
  const timer = ringTimers.get(callId);
  if (timer) {
    clearTimeout(timer);
    ringTimers.delete(callId);
  }
}

// Активный (звонящий или идущий) звонок пользователя — для проверки «занят»
async function findActiveCall(userId: string) {
  return prisma.webCall.findFirst({
    where: {
      status: { in: ['ringing', 'ongoing'] },
      OR: [{ callerId: userId }, { calleeId: userId }],
    },
    orderBy: { createdAt: 'desc' },
  });
}

const userBrief = { select: { id: true, name: true, avatar: true } };

function toClient(call: any) {
  return {
    ...call,
    // длительность разговора в секундах (для истории звонков)
    duration: call.answeredAt && call.endedAt
      ? Math.round((new Date(call.endedAt).getTime() - new Date(call.answeredAt).getTime()) / 1000)
      : 0,
  };
}

const initiateSchema = z.object({
  calleeId: z.string().min(1),
  type: z.enum(['audio', 'video']).default('audio'),
});

// Инициировать звонок
router.post('/', async (req: AuthRequest, res) => {
  try {
    const data = initiateSchema.parse(req.body);
    const callerId = req.user!.id;

    if (data.calleeId === callerId) {
      return res.status(400).json({ error: 'Нельзя позвонить самому себе' });
    }
    const callee = await prisma.user.findUnique({ where: { id: data.calleeId } });
    if (!callee) {
      return res.status(404).json({ error: 'Пользователь не найден' });
    }

    // Занятость: один активный звонок на пользователя (+ в конференции нельзя)
    if (await findActiveCall(callerId)) {
      return res.status(409).json({ error: 'Вы уже участвуете в звонке' });
    }
    if (await findActiveCall(data.calleeId)) {
      return res.status(409).json({ error: `${callee.name} занят(а) другим звонком` });
    }
    if (isUserInConference(callerId)) {
      return res.status(409).json({ error: 'Сначала выйдите из видеоконференции' });
    }
    if (isUserInConference(data.calleeId)) {
      return res.status(409).json({ error: `${callee.name} участвует в видеоконференции` });
    }

    const call = await prisma.webCall.create({
      data: { callerId, calleeId: data.calleeId, type: data.type, status: 'ringing' },
      include: { caller: userBrief, callee: userBrief },
    });
    console.log(`[Calls] created ${call.id} ${callerId} -> ${data.calleeId} (${data.type})`);
    openCallRoom(call.id, callerId, data.calleeId);

    // Входящий вызов: сразу по WebSocket (приложение открыто)…
    sendCallEvent(data.calleeId, {
      type: 'incoming_call',
      call: toClient(call),
      from: call.caller,
    });

    // …и дублируем в Web Push (приложение закрыто): системное уведомление
    // с кнопками «Принять/Отклонить» (обрабатывает public/sw.js)
    sendPushToUser(
      data.calleeId,
      {
        title: `Входящий ${call.type === 'video' ? 'видео' : 'аудио'}звонок`,
        body: call.caller.name,
        url: '/',
        kind: 'incoming-call',
        callId: call.id,
        callType: call.type,
      },
      'call'
    ).catch(() => {});

    // Автосброс по таймауту: вызываемый не ответил
    const timer = setTimeout(async () => {
      ringTimers.delete(call.id);
      try {
        const fresh = await prisma.webCall.findUnique({ where: { id: call.id } });
        if (fresh && fresh.status === 'ringing') {
          await prisma.webCall.update({
            where: { id: call.id },
            data: { status: 'missed', endedAt: new Date() },
          });
          closeCallRoom(call.id);
          sendCallEvent(fresh.callerId, { type: 'call_missed', callId: call.id });
          sendCallEvent(fresh.calleeId, { type: 'call_cancelled', callId: call.id });
          await logCallChatMessage({ ...fresh, status: 'missed', endedAt: new Date() });
        }
      } catch (err) {
        console.error('[Calls] Ring timeout error:', err);
      }
    }, RING_TIMEOUT_MS);
    ringTimers.set(call.id, timer);

    res.json(toClient(call));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Ответить на входящий звонок
router.post('/:id/accept', async (req: AuthRequest, res) => {
  try {
    const call = await prisma.webCall.findUnique({ where: { id: req.params.id } });
    if (!call || call.calleeId !== req.user!.id) {
      return res.status(404).json({ error: 'Звонок не найден' });
    }
    if (call.status !== 'ringing') {
      return res.status(409).json({ error: 'Звонок уже завершён' });
    }
    // Вызываемый успел принять другой звонок или вступить в конференцию
    const other = await findActiveCall(req.user!.id);
    if ((other && other.id !== call.id) || isUserInConference(req.user!.id)) {
      await prisma.webCall.update({
        where: { id: call.id },
        data: { status: 'busy', endedAt: new Date() },
      });
      clearRingTimer(call.id);
      closeCallRoom(call.id);
      sendCallEvent(call.callerId, { type: 'call_rejected', callId: call.id, reason: 'busy' });
      await logCallChatMessage({ ...call, status: 'busy', endedAt: new Date() });
      return res.status(409).json({ error: 'Вы заняты другим звонком' });
    }

    clearRingTimer(call.id);
    const updated = await prisma.webCall.update({
      where: { id: call.id },
      data: { status: 'ongoing', answeredAt: new Date() },
      include: { caller: userBrief, callee: userBrief },
    });
    sendCallEvent(call.callerId, { type: 'call_accepted', callId: call.id, call: toClient(updated) });
    // Принявшее устройство игнорирует это событие (флаг в CallContext),
    // остальные устройства пользователя перестают звонить
    sendCallEvent(req.user!.id, { type: 'call_handled_elsewhere', callId: call.id, action: 'accepted' });
    res.json(toClient(updated));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Отклонить входящий звонок
router.post('/:id/reject', async (req: AuthRequest, res) => {
  try {
    const call = await prisma.webCall.findUnique({ where: { id: req.params.id } });
    if (!call || call.calleeId !== req.user!.id) {
      return res.status(404).json({ error: 'Звонок не найден' });
    }
    if (call.status !== 'ringing') {
      return res.status(409).json({ error: 'Звонок уже завершён' });
    }
    clearRingTimer(call.id);
    await prisma.webCall.update({
      where: { id: call.id },
      data: { status: 'rejected', endedAt: new Date() },
    });
    closeCallRoom(call.id);
    sendCallEvent(call.callerId, { type: 'call_rejected', callId: call.id });
    // Отклонившее устройство уже сбросило состояние само, остальные
    // устройства пользователя перестают звонить
    sendCallEvent(req.user!.id, { type: 'call_handled_elsewhere', callId: call.id, action: 'rejected' });
    await logCallChatMessage({ ...call, status: 'rejected', endedAt: new Date() });
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Отменить исходящий звонок (до ответа)
router.post('/:id/cancel', async (req: AuthRequest, res) => {
  try {
    const call = await prisma.webCall.findUnique({ where: { id: req.params.id } });
    if (!call || call.callerId !== req.user!.id) {
      return res.status(404).json({ error: 'Звонок не найден' });
    }
    if (call.status !== 'ringing') {
      return res.status(409).json({ error: 'Звонок уже завершён' });
    }
    clearRingTimer(call.id);
    await prisma.webCall.update({
      where: { id: call.id },
      data: { status: 'cancelled', endedAt: new Date() },
    });
    closeCallRoom(call.id);
    sendCallEvent(call.calleeId, { type: 'call_cancelled', callId: call.id });
    await logCallChatMessage({ ...call, status: 'cancelled', endedAt: new Date() });
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Завершить идущий звонок
router.post('/:id/end', async (req: AuthRequest, res) => {
  try {
    const call = await prisma.webCall.findUnique({ where: { id: req.params.id } });
    if (!call || (call.callerId !== req.user!.id && call.calleeId !== req.user!.id)) {
      return res.status(404).json({ error: 'Звонок не найден' });
    }
    if (call.status !== 'ongoing') {
      return res.status(409).json({ error: 'Звонок уже завершён' });
    }
    const updated = await prisma.webCall.update({
      where: { id: call.id },
      data: { status: 'ended', endedAt: new Date() },
      include: { caller: userBrief, callee: userBrief },
    });
    closeCallRoom(call.id);
    const peerId = call.callerId === req.user!.id ? call.calleeId : call.callerId;
    sendCallEvent(peerId, { type: 'call_ended', callId: call.id, call: toClient(updated) });
    await logCallChatMessage(updated);
    res.json(toClient(updated));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Мой активный звонок (ringing|ongoing) — восстановление состояния после
// перезагрузки страницы или открытия CRM по клику из push-уведомления
router.get('/active', async (req: AuthRequest, res) => {
  const call = await findActiveCall(req.user!.id);
  if (!call) return res.json(null);
  const full = await prisma.webCall.findUnique({
    where: { id: call.id },
    include: { caller: userBrief, callee: userBrief },
  });
  res.json({
    call: toClient(full),
    role: full!.callerId === req.user!.id ? 'caller' : 'callee',
  });
});

// История звонков текущего пользователя (оба направления), свежие первыми
router.get('/', async (req: AuthRequest, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const calls = await prisma.webCall.findMany({
    where: {
      OR: [{ callerId: req.user!.id }, { calleeId: req.user!.id }],
      status: { in: ['ended', 'rejected', 'missed', 'cancelled', 'busy'] },
    },
    include: { caller: userBrief, callee: userBrief },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });
  res.json(calls.map(toClient));
});

// === Видеоконференции групповых чатов (mesh WebRTC, многосторонние) ===
// Управление — REST ниже, ретрансляция SDP/ICE — WebSocket /api/calls/ws
// (сообщения conf_signal). Факт «кто в звонке» — in-memory комнатах
// call-hub; факты приглашений/вступлений — в БД (CallConference*).
const confInclude = {
  host: userBrief,
  chat: { select: { title: true } },
  participants: { include: { user: userBrief } },
};

function toConfClient(conf: any) {
  return {
    id: conf.id,
    chatId: conf.chatId,
    type: conf.type,
    status: conf.status,
    createdAt: conf.createdAt,
    startedAt: conf.startedAt,
    endedAt: conf.endedAt,
    host: conf.host || null,
    chatName: conf.chat?.title || null,
    participants: (conf.participants || []).map((p: any) => ({
      userId: p.userId,
      status: p.status,
      joinedAt: p.joinedAt,
      leftAt: p.leftAt,
      user: p.user,
    })),
  };
}

// SSE-уведомление участникам группового чата о смене состояния видеоконференции (индикация в списке чатов и баннер)
async function notifyGroupConfState(chatId: string) {
  try {
    const ms = await prisma.chatMember.findMany({ where: { chatId }, select: { userId: true } });
    broadcastToUsers('chat', ms.map(m => m.userId), { action: 'conference_state', chatId });
  } catch { /* уведомление не должно ломать звонок */ }
}

// Завершение конференции: статус, очистка комнаты, уведомление всех связанных
async function finishConference(confId: string, status: 'ended' | 'cancelled') {
  const before = await prisma.callConference.findUnique({ where: { id: confId }, select: { chatId: true } });
  await prisma.callConference.update({
    where: { id: confId },
    data: { status, endedAt: new Date() },
  });
  // Не ответившие приглашённые фиксируются как пропустившие
  await prisma.callConferenceParticipant.updateMany({
    where: { conferenceId: confId, status: 'invited' },
    data: { status: 'missed' },
  });
  closeConfRoom(confId);
  const parts = await prisma.callConferenceParticipant.findMany({
    where: { conferenceId: confId },
    select: { userId: true },
  });
  for (const p of parts) {
    sendCallEvent(p.userId, { type: 'conference_ended', conferenceId: confId });
  }
  if (before?.chatId) await notifyGroupConfState(before.chatId);
}

// Начать видеоконференцию группового чата: все участники чата (кроме хоста)
// получают входящее приглашение по WebSocket + Web Push
router.post('/conference', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      chatId: z.string().min(1),
      type: z.enum(['audio', 'video']).default('video'),
    });
    const { chatId, type } = schema.parse(req.body);
    const userId = req.user!.id;

    const chat = await prisma.chat.findUnique({
      where: { id: chatId },
      include: { members: { include: { user: userBrief } } },
    });
    if (!chat || chat.type !== 'group') {
      return res.status(404).json({ error: 'Групповой чат не найден' });
    }
    if (!chat.members.some((m) => m.userId === userId)) {
      return res.status(403).json({ error: 'Вы не участник этого чата' });
    }
    const existing = await prisma.callConference.findFirst({
      where: { chatId, status: { in: ['ringing', 'ongoing'] } },
    });
    if (existing) {
      return res.status(409).json({ error: 'В этом чате уже идёт конференция' });
    }
    if (await findActiveCall(userId)) {
      return res.status(409).json({ error: 'Вы уже участвуете в звонке' });
    }
    if (isUserInConference(userId)) {
      return res.status(409).json({ error: 'Вы уже участвуете в конференции' });
    }

    const invitees = chat.members.filter((m) => m.userId !== userId);
    const conference = await prisma.callConference.create({
      data: {
        chatId,
        hostId: userId,
        type,
        participants: {
          create: [
            { userId, status: 'joined', joinedAt: new Date() },
            ...invitees.map((m) => ({ userId: m.userId })),
          ],
        },
      },
      include: confInclude,
    });
    openConfRoom(conference.id, userId);
    await notifyGroupConfState(chatId);

    const chatName = chat.title || 'Групповой чат';
    const from = { id: userId, name: req.user!.name, avatar: (req.user as any).avatar || null };
    for (const inv of invitees) {
      sendCallEvent(inv.userId, {
        type: 'conference_incoming',
        conference: toConfClient(conference),
        from,
        chatName,
      });
      // CRM закрыта — системное уведомление; клик открывает CRM с
      // ?conference=<id>, ConferenceContext сам покажет входящее приглашение
      sendPushToUser(
        inv.userId,
        {
          title: `Видеоконференция «${chatName}»`,
          body: `${from.name} приглашает`,
          url: '/',
          kind: 'incoming-conference',
          callId: conference.id,
          callType: type,
        },
        'call'
      ).catch(() => {});
    }

    res.json(toConfClient(conference));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Активная конференция конкретного группового чата — для кнопки «Видеозвонок» и баннера идущего звонка
// Активные конференции во всех групповых чатах текущего пользователя — для индикации в списке чатов
router.get('/conference/active-groups', async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const confs = await prisma.callConference.findMany({
      where: { status: { in: ['ringing', 'ongoing'] }, chat: { type: 'group', members: { some: { userId } } } },
      select: {
        id: true,
        chatId: true,
        status: true,
        participants: { where: { status: 'joined' }, select: { userId: true } },
      },
    });
    res.json(confs.map(c => ({
      chatId: c.chatId,
      conferenceId: c.id,
      status: c.status,
      participantCount: c.participants.length,
      joinedUserIds: c.participants.map(p => p.userId),
    })));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/conference/chat/:chatId/active', async (req: AuthRequest, res) => {
  try {
    const chatId = String(req.params.chatId || '');
    const userId = req.user!.id;
    const member = await prisma.chatMember.findUnique({ where: { chatId_userId: { chatId, userId } } });
    if (!member) return res.status(403).json({ error: 'Вы не участник этого чата' });
    const conf = await prisma.callConference.findFirst({
      where: { chatId, status: { in: ['ringing', 'ongoing'] } },
      include: confInclude,
      orderBy: { createdAt: 'desc' },
    });
    if (!conf) return res.json(null);
    const me = conf.participants.find((p: any) => p.userId === userId);
    res.json({ conference: toConfClient(conf), myStatus: me?.status || null, isCreator: conf.chatId ? (await prisma.chat.findUnique({ where: { id: chatId }, select: { createdById: true } }))?.createdById === userId : false });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Запрос гостя на подключение к уже идущей видеоконференции — разрешение даёт создатель группы
router.post('/conference/:id/request-join', async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const conf = await prisma.callConference.findUnique({
      where: { id: req.params.id },
      include: { chat: { include: { members: true } }, participants: true },
    });
    if (!conf || !['ringing', 'ongoing'].includes(conf.status)) {
      return res.status(409).json({ error: 'Видеоконференция уже завершена' });
    }
    if (!conf.chat || !conf.chat.members.some(m => m.userId === userId)) {
      return res.status(403).json({ error: 'Вы не участник этой группы' });
    }
    const me = conf.participants.find(p => p.userId === userId);
    if (me?.status === 'joined') return res.json({ ok: true, alreadyJoined: true });

    const avatar = (await prisma.user.findUnique({ where: { id: userId }, select: { avatar: true } }))?.avatar || null;
    await prisma.callConferenceParticipant.upsert({
      where: { conferenceId_userId: { conferenceId: conf.id, userId } },
      update: { status: 'requested', leftAt: null },
      create: { conferenceId: conf.id, userId, status: 'requested' },
    });
    const creatorId = conf.chat.createdById;
    if (creatorId && creatorId !== userId) {
      sendCallEvent(creatorId, {
        type: 'conference_join_request',
        conferenceId: conf.id,
        chatName: conf.chat.title || 'Групповой чат',
        user: { id: userId, name: req.user!.name, avatar },
      });
    }
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Неотвеченные запросы на подключение для создателя группы (дополнение к WS — если создатель не был онлайн в момент запроса)
router.get('/conference/pending-requests', async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const confs = await prisma.callConference.findMany({
      where: { status: { in: ['ringing', 'ongoing'] }, chat: { createdById: userId } },
      include: { chat: { select: { title: true } }, participants: { include: { user: userBrief } } },
      take: 20,
    });
    const out: any[] = [];
    for (const c of confs) {
      for (const p of c.participants as any[]) {
        if (p.status === 'requested' && p.userId !== userId) {
          out.push({
            conferenceId: c.id,
            chatName: c.chat?.title || 'Групповой чат',
            user: { id: p.userId, name: p.user?.name || 'Гость', avatar: p.user?.avatar || null },
          });
        }
      }
    }
    res.json(out);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Решение создателя группы по запросу на подключение: разрешить / отклонить
router.post('/conference/:id/respond-join', async (req: AuthRequest, res) => {
  try {
    const { userId: targetUserId, allow } = z.object({ userId: z.string().min(1), allow: z.boolean() }).parse(req.body);
    const conf = await prisma.callConference.findUnique({
      where: { id: req.params.id },
      include: { chat: { select: { createdById: true } } },
    });
    if (!conf) return res.status(404).json({ error: 'Конференция не найдена' });
    if (conf.chat?.createdById !== req.user!.id) {
      return res.status(403).json({ error: 'Разрешить подключение может только создатель группы' });
    }
    if (!['ringing', 'ongoing'].includes(conf.status)) {
      return res.status(409).json({ error: 'Видеоконференция уже завершена' });
    }
    await prisma.callConferenceParticipant.updateMany({
      where: { conferenceId: conf.id, userId: targetUserId },
      data: { status: allow ? 'invited' : 'rejected' },
    });
    sendCallEvent(targetUserId, {
      type: allow ? 'conference_join_approved' : 'conference_join_rejected',
      conferenceId: conf.id,
    });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Гость отменяет свой запрос на подключение до ответа создателя
router.post('/conference/:id/cancel-join-request', async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const conf = await prisma.callConference.findUnique({
      where: { id: req.params.id },
      include: { chat: { select: { createdById: true } } },
    });
    if (!conf) return res.status(404).json({ error: 'Конференция не найдена' });
    await prisma.callConferenceParticipant.deleteMany({
      where: { conferenceId: conf.id, userId, status: 'requested' },
    });
    if (conf.chat?.createdById && conf.chat.createdById !== userId) {
      sendCallEvent(conf.chat.createdById, { type: 'conference_join_cancelled', conferenceId: conf.id, userId });
    }
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Вступить в конференцию (принять приглашение) или переподключиться после
// перезагрузки страницы. Возвращает список уже вступивших — новичок сам
// создаёт WebRTC-офферы к каждому из них.
// Прямое вступление участника CRM в уже идущую конференцию группового чата по кнопке «Вступить в конференцию»
router.post('/conference/:id/join-active', async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const conf = await prisma.callConference.findUnique({
      where: { id: req.params.id },
      include: { chat: { include: { members: true } }, participants: true },
    });
    if (!conf) return res.status(404).json({ error: 'Конференция не найдена' });
    if (!['ringing', 'ongoing'].includes(conf.status)) {
      return res.status(409).json({ error: 'Видеоконференция уже завершена' });
    }
    if (!conf.chat || !conf.chat.members.some(m => m.userId === userId)) {
      return res.status(403).json({ error: 'Вы не участник этой группы' });
    }
    const me = conf.participants.find(p => p.userId === userId);
    // Внешний гость может вступать напрямую только если он приглашён; иначе — через запрос разрешения создателя
    if (req.user!.isExternalGuest && me?.status !== 'invited' && me?.status !== 'joined') {
      return res.status(403).json({ error: 'Для вступления в идущую конференцию требуется разрешение создателя группы' });
    }
    if (await findActiveCall(userId)) {
      return res.status(409).json({ error: 'Вы заняты другим звонком' });
    }
    const room = getConfRoom(conf.id);
    if (!room?.participants.has(userId) && isUserInConference(userId)) {
      return res.status(409).json({ error: 'Вы уже участвуете в другой конференции' });
    }

    // Если in-memory комнаты нет (например, после перезапуска backend) — восстанавливаем из БД
    if (!getConfRoom(conf.id)) {
      openConfRoom(conf.id, conf.hostId);
      for (const p of conf.participants) {
        if (p.status === 'joined') joinConfRoom(conf.id, p.userId);
      }
    }
    await prisma.callConferenceParticipant.upsert({
      where: { conferenceId_userId: { conferenceId: conf.id, userId } },
      update: { status: 'joined', leftAt: null, ...(me?.status !== 'joined' ? { joinedAt: new Date() } : {}) },
      create: { conferenceId: conf.id, userId, status: 'joined', joinedAt: new Date() },
    });
    const updated = await prisma.callConference.update({
      where: { id: conf.id },
      data: { status: 'ongoing', startedAt: conf.startedAt || new Date() },
      include: confInclude,
    });
    joinConfRoom(conf.id, userId);

    const meBrief = { id: userId, name: req.user!.name, avatar: (req.user as any).avatar || null };
    if (me?.status !== 'joined') {
      for (const p of updated.participants) {
        if (p.userId !== userId && p.status === 'joined') {
          sendCallEvent(p.userId, { type: 'conference_participant_joined', conferenceId: conf.id, user: meBrief });
        }
      }
    }
    await notifyGroupConfState(conf.chatId);
    res.json(toConfClient(updated));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/conference/:id/accept', async (req: AuthRequest, res) => {
  try {
    const conf = await prisma.callConference.findUnique({
      where: { id: req.params.id },
      include: confInclude,
    });
    if (!conf) return res.status(404).json({ error: 'Конференция не найдена' });
    const me = conf.participants.find((p) => p.userId === req.user!.id);
    if (!me) return res.status(404).json({ error: 'Вы не приглашены в эту конференцию' });
    if (!['ringing', 'ongoing'].includes(conf.status)) {
      return res.status(409).json({ error: 'Конференция уже завершена' });
    }

    // Переподключение после перезагрузки: уже вступавший просто возвращается
    if (me.status === 'joined') {
      joinConfRoom(conf.id, req.user!.id);
      return res.json(toConfClient(conf));
    }
    if (me.status !== 'invited') {
      return res.status(409).json({ error: 'Нельзя вступить в конференцию повторно' });
    }
    if (await findActiveCall(req.user!.id)) {
      await prisma.callConferenceParticipant.update({
        where: { id: me.id },
        data: { status: 'missed' },
      });
      return res.status(409).json({ error: 'Вы заняты другим звонком' });
    }
    if (isUserInConference(req.user!.id)) {
      await prisma.callConferenceParticipant.update({
        where: { id: me.id },
        data: { status: 'missed' },
      });
      return res.status(409).json({ error: 'Вы уже участвуете в конференции' });
    }

    await prisma.callConferenceParticipant.update({
      where: { id: me.id },
      data: { status: 'joined', joinedAt: new Date() },
    });
    const updated = await prisma.callConference.update({
      where: { id: conf.id },
      data: {
        status: 'ongoing',
        startedAt: conf.startedAt || new Date(),
      },
      include: confInclude,
    });
    joinConfRoom(conf.id, req.user!.id);
    await notifyGroupConfState(conf.chatId);

    // Оповещаем вступивших: к новичку полетят их офферы
    const meBrief = { id: req.user!.id, name: req.user!.name, avatar: (req.user as any).avatar || null };
    for (const p of updated.participants) {
      if (p.userId !== req.user!.id && p.status === 'joined') {
        sendCallEvent(p.userId, { type: 'conference_participant_joined', conferenceId: conf.id, user: meBrief });
      }
    }
    // Вступившее устройство игнорирует это событие (флаг в ConferenceContext),
    // остальные устройства пользователя перестают звонить
    sendCallEvent(req.user!.id, { type: 'conference_handled_elsewhere', conferenceId: conf.id, action: 'accepted' });

    res.json(toConfClient(updated));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Отклонить приглашение в конференцию
router.post('/conference/:id/decline', async (req: AuthRequest, res) => {
  try {
    const conf = await prisma.callConference.findUnique({
      where: { id: req.params.id },
      include: { participants: true },
    });
    if (!conf) return res.status(404).json({ error: 'Конференция не найдена' });
    const me = conf.participants.find((p) => p.userId === req.user!.id);
    if (!me || me.status !== 'invited') {
      return res.status(409).json({ error: 'Приглашение недействительно' });
    }
    await prisma.callConferenceParticipant.update({
      where: { id: me.id },
      data: { status: 'declined' },
    });
    const room = getConfRoom(conf.id);
    if (room) {
      for (const uid of room.participants) {
        sendCallEvent(uid, {
          type: 'conference_participant_declined',
          conferenceId: conf.id,
          userId: req.user!.id,
        });
      }
    }
    // Отклонившее устройство уже сбросило состояние само, остальные
    // устройства пользователя перестают звонить
    sendCallEvent(req.user!.id, { type: 'conference_handled_elsewhere', conferenceId: conf.id, action: 'declined' });
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Выйти из идущей конференции. Уход хоста (или последнего участника)
// завершает конференцию для всех.
router.post('/conference/:id/leave', async (req: AuthRequest, res) => {
  try {
    const conf = await prisma.callConference.findUnique({
      where: { id: req.params.id },
      include: { participants: true },
    });
    if (!conf) return res.status(404).json({ error: 'Конференция не найдена' });
    const me = conf.participants.find((p) => p.userId === req.user!.id);
    if (!me || me.status !== 'joined') {
      return res.status(409).json({ error: 'Вы не участник этой конференции' });
    }
    if (!['ringing', 'ongoing'].includes(conf.status)) {
      return res.status(409).json({ error: 'Конференция уже завершена' });
    }

    await prisma.callConferenceParticipant.update({
      where: { id: me.id },
      data: { status: 'left', leftAt: new Date() },
    });
    leaveConfRoom(conf.id, req.user!.id);

    const room = getConfRoom(conf.id);
    if (!room || room.participants.size === 0 || room.hostId === req.user!.id) {
      await finishConference(conf.id, 'ended');
    } else {
      for (const uid of room.participants) {
        sendCallEvent(uid, {
          type: 'conference_participant_left',
          conferenceId: conf.id,
          userId: req.user!.id,
        });
      }
    }
    await notifyGroupConfState(conf.chatId);
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Завершить конференцию (только хост)
router.post('/conference/:id/end', async (req: AuthRequest, res) => {
  try {
    const conf = await prisma.callConference.findUnique({ where: { id: req.params.id } });
    if (!conf || conf.hostId !== req.user!.id) {
      return res.status(404).json({ error: 'Конференция не найдена' });
    }
    if (!['ringing', 'ongoing'].includes(conf.status)) {
      return res.status(409).json({ error: 'Конференция уже завершена' });
    }
    // Никто не вступил — это отмена приглашения
    await finishConference(conf.id, conf.startedAt ? 'ended' : 'cancelled');
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// История конференций текущего пользователя (где был участником), свежие первыми
router.get('/conference/history', async (req: AuthRequest, res) => {
  const confs = await prisma.callConference.findMany({
    where: {
      status: { in: ['ended', 'cancelled', 'missed'] },
      participants: { some: { userId: req.user!.id } },
    },
    include: confInclude,
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  res.json(confs.map(toConfClient));
});

// Моя активная конференция — восстановление после перезагрузки / открытие CRM
// по клику из push-уведомления (?conference=<id>)
router.get('/conference/active', async (req: AuthRequest, res) => {
  const mine = await prisma.callConferenceParticipant.findFirst({
    where: {
      userId: req.user!.id,
      status: { in: ['invited', 'joined'] },
      conference: { status: { in: ['ringing', 'ongoing'] } },
    },
    include: { conference: { include: confInclude } },
    orderBy: { createdAt: 'desc' },
  });
  if (!mine) return res.json(null);
  res.json({
    conference: toConfClient(mine.conference),
    role: mine.conference.hostId === req.user!.id ? 'host' : 'invitee',
    myStatus: mine.status,
  });
});


// === Служебное сообщение о звонке в личной переписке ===
// Любой терминальный исход звонка (ended/rejected/missed/cancelled/busy)
// фиксируется сообщением в прямом чате пары. content — нейтральный текст для
// превью чата; направление («входящий/исходящий») и формулировку исхода
// клиент выводит от лица текущего пользователя (по authorId и callStatus).
async function logCallChatMessage(call: {
  id: string;
  callerId: string;
  calleeId: string;
  type: string;
  status: string;
  answeredAt: Date | null;
  endedAt: Date | null;
}) {
  try {
    const durationSec = call.answeredAt && call.endedAt
      ? Math.max(0, Math.round((call.endedAt.getTime() - call.answeredAt.getTime()) / 1000))
      : 0;
    const fmt = (sec: number) => `${Math.floor(sec / 60)} мин ${sec % 60} сек`;
    const typeWord = call.type === 'video' ? 'видеозвонок' : 'звонок';
    const content = call.status === 'ended'
      ? `📹 ${call.type === 'video' ? 'Видеозвонок' : 'Звонок'} · ${fmt(durationSec)}`
      : call.status === 'missed' ? `📵 Пропущенный ${typeWord}`
      : call.status === 'rejected' ? `📵 ${typeWord} отклонён`
      : call.status === 'cancelled' ? `📵 ${typeWord} отменён`
      : `📵 ${typeWord} — абонент занят`;
    const chat = await prisma.chat.findFirst({
      where: {
        type: 'direct',
        AND: [
          { members: { some: { userId: call.callerId } } },
          { members: { some: { userId: call.calleeId } } },
        ],
      },
    });
    if (!chat) return;
    const message = await prisma.chatMessage.create({
      data: {
        content,
        chatId: chat.id,
        authorId: call.callerId,
        kind: 'call',
        callType: call.type,
        callStatus: call.status,
        callDurationSec: durationSec,
      },
      // NB: только существующие связи ChatMessage — attachments это
      // FileAttachment отдельным запросом (как в chat.ts), readBy в модели нет;
      // их наличие здесь бросало PrismaClientValidationError и журнал звонков
      // в чат не попадал вовсе
      include: {
        author: { select: { id: true, name: true, avatar: true } },
        recipients: { include: { user: { select: { id: true, name: true, avatar: true } } } },
        reactions: true,
        poll: { include: { options: { include: { votes: true } } } },
        replyTo: { include: { author: { select: { id: true, name: true, avatar: true } } } },
      },
    });
    const full = { ...message, attachments: [] as any[] };
    const memberIds = [call.callerId, call.calleeId];
    for (const uid of memberIds) {
      broadcastToUsers('chat', [uid], {
        action: 'new_message',
        message: full,
        viewing: isViewingChat(uid, chat.id),
      });
    }
    invalidateMenuBadges(memberIds);
  } catch (err) {
    console.error('[Calls] Ошибка записи звонка в чат:', err);
  }
}

export default router;

