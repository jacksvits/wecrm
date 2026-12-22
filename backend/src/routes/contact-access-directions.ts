import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import { broadcast, CHANNELS } from '../lib/events.js';

const router = Router();
router.use(authMiddleware);

const adminOnly = (req: AuthRequest, res: any, next: any) => {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Требуются права администратора' });
  next();
};

const directionSchema = z.object({
  key: z.string().min(1).max(100).regex(/^[a-z0-9_]+$/, 'Ключ: латиница, цифры и подчёркивания'),
  label: z.string().min(1).max(200),
  color: z.string().max(20).default('#e3f2fd'),
  textColor: z.string().max(20).default('#1565c0'),
  sortOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
  showTab: z.boolean().default(false),
  groupId: z.string().default('cdg_accesses'),
});

// GET /api/contact-access-directions — справочник направлений доступов (все авторизованные)
router.get('/', async (req: AuthRequest, res) => {
  try {
    const directions = await prisma.contactAccessDirection.findMany({
      orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
    });
    res.json(directions);
  } catch (err: any) {
    console.error('[AccessDirections GET] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/contact-access-directions — создать направление
router.post('/', adminOnly, async (req: AuthRequest, res) => {
  try {
    const data = directionSchema.parse(req.body);
    const exists = await prisma.contactAccessDirection.findUnique({ where: { key: data.key } });
    if (exists) return res.status(400).json({ error: 'Запись с таким ключом уже существует' });
    const group = await prisma.contactDataGroup.findUnique({ where: { id: data.groupId } });
    if (!group) return res.status(400).json({ error: 'Группа не найдена' });
    const direction = await prisma.contactAccessDirection.create({ data });
    broadcast(CHANNELS.DICTIONARIES, { action: 'create', entity: 'contact-access-direction', id: direction.id });
    res.status(201).json(direction);
  } catch (err: any) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.issues[0]?.message || 'Некорректные данные' });
    console.error('[AccessDirections POST] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/contact-access-directions/:id — обновить направление
router.patch('/:id', adminOnly, async (req: AuthRequest, res) => {
  try {
    const data = directionSchema.partial().parse(req.body);
    const existing = await prisma.contactAccessDirection.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Направление не найдено' });
    const direction = await prisma.contactAccessDirection.update({ where: { id: req.params.id }, data });
    broadcast(CHANNELS.DICTIONARIES, { action: 'update', entity: 'contact-access-direction', id: direction.id });
    res.json(direction);
  } catch (err: any) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.issues[0]?.message || 'Некорректные данные' });
    console.error('[AccessDirections PATCH] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/contact-access-directions/:id — удалить направление
// Записи доступов (contact_accesses.direction) не трогаем: там хранится строковый ключ,
// при удалении направления они останутся и будут показаны с нейтральным стилем.
router.delete('/:id', adminOnly, async (req: AuthRequest, res) => {
  try {
    const existing = await prisma.contactAccessDirection.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Направление не найдено' });
    await prisma.contactAccessDirection.delete({ where: { id: req.params.id } });
    broadcast(CHANNELS.DICTIONARIES, { action: 'delete', entity: 'contact-access-direction', id: req.params.id });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[AccessDirections DELETE] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
