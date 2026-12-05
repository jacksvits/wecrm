import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authMiddleware } from '../middleware/auth.js';
import { getLinkedContact, linkUserToContactByPhone, normalizePhone } from '../lib/contact-link.js';
import fs from 'fs';
import path from 'path';
import { uploadsRoot, tenantUploadPrefix } from '../lib/tenant.js';

const router = Router();
router.use(authMiddleware);

// Пункты нижней мобильной панели — должны совпадать с frontend/src/lib/navItems.ts
const MOBILE_NAV_PATHS = ['/', '/tasks', '/deals', '/projects', '/contacts', '/products', '/news', '/notes', '/reminders', '/calls', '/files', '/chat'];

const updateSchema = z.object({
  name: z.string().min(2).optional(),
  email: z.string().email().optional(),
  username: z.string().min(3).max(30).regex(/^[a-zA-Z0-9_]+$/, 'Username must be alphanumeric with underscores').optional().nullable(),
  emails: z.array(z.string().email()).optional(),
  hideCompletedTasks: z.boolean().optional(),
  darkTheme: z.boolean().optional(),
  calendarTimelinePos: z.enum(['bottom', 'right', 'left']).optional(),
  calendarTimelineSize: z.number().int().min(200).max(1600).optional(),
  calendarTheme: z.enum(['classic', 'ocean', 'amethyst']).optional(),
  pushEnabled: z.boolean().optional(),
  notifyTask: z.boolean().optional(),
  notifyComment: z.boolean().optional(),
  notifyChat: z.boolean().optional(),
  notifyCall: z.boolean().optional(),
  notifyDeal: z.boolean().optional(),
  notifyNews: z.boolean().optional(),
  soundEnabled: z.boolean().optional(),
  // Персональные звуки уведомлений (null = стандартный)
  soundMessage: z.string().nullable().optional(),
  soundTask: z.string().nullable().optional(),
  soundCall: z.string().nullable().optional(),
  mobileNav: z.array(z.string()).optional(),
  timezone: z.string().nullable().optional(),
  // Телефон (только один). Указывается один раз: при совпадении с телефоном
  // контакта пользователь привязывается к нему. Сменить номер после привязки
  // может только администратор.
  phone: z.string().nullable().optional(),
});

const passwordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(6),
});

router.get('/', async (req: any, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.id },
    include: { role: { select: { name: true, allowedPages: true } } },
  });
  if (!user) return res.status(404).json({ error: 'User not found' });
  const linkedContact = await getLinkedContact(user.id);
  res.json({
    id: user.id,
    email: user.email,
    username: user.username,
    name: user.name,
    avatar: user.avatar,
    emails: user.emails,
    phone: user.phone,
    linkedContact,
    role: user.role?.name || 'user',
    allowedPages: user.role?.allowedPages || [],
    mobileNav: user.mobileNav || [],
    timezone: user.timezone ?? null,
    hideCompletedTasks: user.hideCompletedTasks,
    darkTheme: user.darkTheme,
    calendarTimelinePos: user.calendarTimelinePos || 'bottom',
    calendarTimelineSize: user.calendarTimelineSize ?? 420,
    calendarTheme: user.calendarTheme || 'classic',
    pushEnabled: user.pushEnabled,
    notifyTask: user.notifyTask,
    notifyComment: user.notifyComment,
    notifyChat: user.notifyChat,
    notifyCall: user.notifyCall,
    notifyDeal: user.notifyDeal,
    notifyNews: user.notifyNews,
    soundEnabled: user.soundEnabled,
    soundMessage: user.soundMessage,
    soundTask: user.soundTask,
    soundCall: user.soundCall,
    createdAt: user.createdAt,
    lastActiveAt: user.lastActiveAt,
  });
});

router.patch('/', async (req: any, res) => {
  try {
    const data = updateSchema.parse(req.body);

    // Мобильная панель: только страницы, доступные пользователю по роли
    if (data.mobileNav !== undefined) {
      const allowed = req.user?.role === 'admin'
        ? MOBILE_NAV_PATHS
        : [...(req.user?.allowedPages || []), '/news', '/chat'];
      data.mobileNav = [...new Set(data.mobileNav.filter(p => allowed.includes(p) && MOBILE_NAV_PATHS.includes(p)))];
    }

    // Check username uniqueness if changing
    if (data.username !== undefined && data.username !== null) {
      const existing = await prisma.user.findFirst({
        where: { username: data.username, id: { not: req.user!.id } },
      });
      if (existing) return res.status(400).json({ error: 'Username already taken' });
    }

    // Телефон: пользователь может указать номер только один раз. Если номер уже
    // привязан — сменить его может только администратор (через /api/users/:id).
    if (data.phone !== undefined) {
      const me = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { phone: true } });
      const newPhone = data.phone ? normalizePhone(data.phone) : null;
      if (me?.phone && newPhone !== me.phone) {
        return res.status(403).json({ error: 'Номер телефона уже привязан. Сменить номер может только администратор.' });
      }
      if (newPhone) {
        const phoneBusy = await prisma.user.findFirst({ where: { phone: newPhone, id: { not: req.user!.id } }, select: { id: true } });
        if (phoneBusy) return res.status(400).json({ error: 'Этот номер телефона уже указан у другого пользователя' });
      }
      if (newPhone) {
        // Привязка к контакту по совпадению номера (1:1). Если контакт занят
        // другим пользователем — не сохраняем номер и сообщаем об ошибке.
        try {
          await linkUserToContactByPhone(req.user!.id, newPhone);
        } catch (linkErr: any) {
          return res.status(400).json({ error: linkErr.message });
        }
      }
      data.phone = newPhone;
    }

    const user = await prisma.user.update({
      where: { id: req.user!.id },
      data,
      include: { role: { select: { name: true, allowedPages: true } } },
    });
    const linkedContact = await getLinkedContact(user.id);
    res.json({
      id: user.id,
      email: user.email,
      username: user.username,
      name: user.name,
      avatar: user.avatar,
      emails: user.emails,
      phone: user.phone,
      linkedContact,
      role: user.role?.name || 'user',
      allowedPages: user.role?.allowedPages || [],
      mobileNav: user.mobileNav || [],
    timezone: user.timezone ?? null,
      hideCompletedTasks: user.hideCompletedTasks,
      darkTheme: user.darkTheme,
      calendarTimelinePos: user.calendarTimelinePos || 'bottom',
      pushEnabled: user.pushEnabled,
      notifyTask: user.notifyTask,
      notifyComment: user.notifyComment,
      notifyChat: user.notifyChat,
      notifyCall: user.notifyCall,
      notifyDeal: user.notifyDeal,
      notifyNews: user.notifyNews,
      soundEnabled: user.soundEnabled,
    soundMessage: user.soundMessage,
    soundTask: user.soundTask,
    soundCall: user.soundCall,
      lastActiveAt: user.lastActiveAt,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});


// Персональные звуки уведомлений: загрузка своего аудиофайла (message/task/call).
// Хранение — по образцу аватарок: uploadsRoot()/sounds/<userId>-<kind>.<ext>,
// URL отдаётся через tenantUploadPrefix(). null в БД = стандартный звук.
const SOUND_KINDS: Record<string, string> = { message: 'soundMessage', task: 'soundTask', call: 'soundCall' };
const SOUND_MIME_EXT: Record<string, string> = { mpeg: 'mp3', mp3: 'mp3', wav: 'wav', ogg: 'ogg', mp4: 'm4a', 'x-m4a': 'm4a' };
const SOUND_MAX_BYTES = 2 * 1024 * 1024;

router.post('/sound', async (req: any, res) => {
  try {
    const { kind, audio } = z.object({ kind: z.enum(['message', 'task', 'call']), audio: z.string().min(1) }).parse(req.body);
    const match = audio.match(/^data:audio\/([\w-]+);base64,(.+)$/);
    const ext = match ? SOUND_MIME_EXT[match[1]] : undefined;
    if (!match || !ext) {
      return res.status(400).json({ error: 'Неверный формат аудио. Поддерживаются MP3, WAV, OGG' });
    }
    const buf = Buffer.from(match[2], 'base64');
    if (buf.length === 0) return res.status(400).json({ error: 'Пустой файл' });
    if (buf.length > SOUND_MAX_BYTES) return res.status(400).json({ error: 'Файл слишком большой (максимум 2 МБ)' });
    const soundDir = path.join(uploadsRoot(), 'sounds');
    if (!fs.existsSync(soundDir)) fs.mkdirSync(soundDir, { recursive: true });
    // Убираем старые файлы этого звука с другими расширениями, чтобы не копить сироты
    for (const old of fs.readdirSync(soundDir).filter((f: string) => f.startsWith(`${req.user!.id}-${kind}.`) && f !== `${req.user!.id}-${kind}.${ext}`)) {
      try { fs.unlinkSync(path.join(soundDir, old)); } catch { /* ignore */ }
    }
    fs.writeFileSync(path.join(soundDir, `${req.user!.id}-${kind}.${ext}`), buf);
    const url = `${tenantUploadPrefix() || '/uploads'}/sounds/${req.user!.id}-${kind}.${ext}`;
    await prisma.user.update({ where: { id: req.user!.id }, data: { [SOUND_KINDS[kind]]: url } });
    res.json({ url });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Сброс персонального звука к стандартному
router.delete('/sound/:kind', async (req: any, res) => {
  try {
    const kind = req.params.kind;
    if (!SOUND_KINDS[kind]) return res.status(400).json({ error: 'Неизвестный тип звука' });
    const soundDir = path.join(uploadsRoot(), 'sounds');
    if (fs.existsSync(soundDir)) {
      for (const f of fs.readdirSync(soundDir).filter((f: string) => f.startsWith(`${req.user!.id}-${kind}.`))) {
        try { fs.unlinkSync(path.join(soundDir, f)); } catch { /* ignore */ }
      }
    }
    await prisma.user.update({ where: { id: req.user!.id }, data: { [SOUND_KINDS[kind]]: null } });
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/change-password', async (req: any, res) => {
  try {
    const data = passwordSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) return res.status(404).json({ error: 'User not found' });
    const valid = await bcrypt.compare(data.currentPassword, user.password);
    if (!valid) return res.status(401).json({ error: 'Current password is incorrect' });
    const hash = await bcrypt.hash(data.newPassword, 10);
    await prisma.user.update({ where: { id: req.user!.id }, data: { password: hash } });
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
