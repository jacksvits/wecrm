// Публичная ссылка-приглашение в групповой чат: посмотреть карточку группы и войти по имени
// без регистрации в CRM. Для вошедших гостей создаётся отдельный профиль со строгим доступом
// только к этой группе (см. middleware/auth.ts и routes/chat.ts).
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { JWT_SECRET } from '../lib/jwt.js';
import { GUEST_ROLE_NAME, verifyInviteCode } from '../lib/group-invite.js';
import { optionalAuthMiddleware, AuthRequest } from '../middleware/auth.js';
import { broadcastToUsers } from '../lib/events.js';

const router = Router();

// Простой rate-limit на вступление по ссылке (на IP) — защита от массового спама профилями
const joinAttempts = new Map<string, number[]>();
const JOIN_LIMIT = 30;
const JOIN_WINDOW_MS = 10 * 60 * 1000;

function rateOk(ip: string): boolean {
  const now = Date.now();
  const arr = (joinAttempts.get(ip) || []).filter(t => now - t < JOIN_WINDOW_MS);
  if (arr.length >= JOIN_LIMIT) { joinAttempts.set(ip, arr); return false; }
  arr.push(now);
  joinAttempts.set(ip, arr);
  return true;
}

async function findGroupByCode(code: string) {
  const chatId = verifyInviteCode(code);
  if (!chatId) return null;
  const chat = await prisma.chat.findUnique({
    where: { id: chatId },
    include: { _count: { select: { members: true } } },
  });
  if (!chat || chat.type !== 'group') return null;
  return chat;
}

// Карточка группы для публичной страницы приглашения (без авторизации)
router.get('/:code', async (req, res) => {
  try {
    const chat = await findGroupByCode(String(req.params.code || ''));
    if (!chat) return res.status(404).json({ error: 'Приглашение не найдено или недействительно' });
    res.json({ chatId: chat.id, title: chat.title || 'Групповой чат', avatar: chat.avatar, memberCount: chat._count.members });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// Вступление по ссылке. Уже авторизованный сотрудник CRM вступает под своим аккаунтом,
// неавторизованный посетитель — вводит имя и получает отдельный гостевой профиль группы.
router.post('/:code/join', optionalAuthMiddleware, async (req: AuthRequest, res) => {
  try {
    if (!rateOk(req.ip || 'unknown')) return res.status(429).json({ error: 'Слишком много попыток входа, попробуйте позже' });
    const chat = await findGroupByCode(String(req.params.code || ''));
    if (!chat) return res.status(404).json({ error: 'Приглашение не найдено или недействительно' });

    // Существующий пользователь CRM (не демо-гость и не внешний гость) — под его аккаунтом
    if (req.user && !req.user.isGuest && !req.user.isExternalGuest) {
      await prisma.chatMember.createMany({
        data: [{ chatId: chat.id, userId: req.user.id }],
        skipDuplicates: true,
      });
      const memberIds = (await prisma.chatMember.findMany({ where: { chatId: chat.id }, select: { userId: true } })).map(m => m.userId);
      broadcastToUsers('chat', memberIds, { action: 'chats_changed' });
      return res.json({ existingAccount: true, chatId: chat.id, userId: req.user.id });
    }

    const { name } = z.object({ name: z.string().trim().min(1, 'Укажите имя').max(60, 'Имя слишком длинное') }).parse(req.body || {});

    const role = await prisma.role.upsert({
      where: { name: GUEST_ROLE_NAME },
      update: {},
      create: {
        name: GUEST_ROLE_NAME,
        label: 'Гость группового чата',
        color: '#eef7f2',
        textColor: '#2e7d6b',
        canAccessChat: true,
        canAccessSupportChat: false,
        canAccessTelegramClient: false,
        isEmployee: false,
        stockAccess: false,
        canCreateNews: false,
        canEditNews: false,
        isAssignable: false,
        allowedPages: [],
      },
    });

    const rand = crypto.randomBytes(5).toString('hex');
    const email = `inv_${chat.id}_${rand}@group-invite.local`;
    const user = await prisma.user.create({
      data: {
        email,
        username: `inv_${chat.id}_${rand}`,
        password: await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10),
        name,
        roleId: role.id,
        allowedPages: [],
        lastActiveAt: new Date(),
      },
    });
    await prisma.chatMember.create({ data: { chatId: chat.id, userId: user.id } });

    const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '30d' });
    const memberIds = (await prisma.chatMember.findMany({ where: { chatId: chat.id }, select: { userId: true } })).map(m => m.userId);
    broadcastToUsers('chat', memberIds, { action: 'chats_changed' });

    res.status(201).json({ existingAccount: false, token, chatId: chat.id, userId: user.id });
  } catch (e: any) {
    const msg = e instanceof z.ZodError ? (e.issues[0]?.message || 'Укажите имя') : e.message;
    res.status(400).json({ error: msg });
  }
});

export default router;
