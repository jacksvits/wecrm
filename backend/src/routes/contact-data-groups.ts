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

const groupSchema = z.object({
  key: z.string().min(1).max(100).regex(/^[a-z0-9_]+$/, 'Ключ: латиница, цифры и подчёркивания'),
  label: z.string().min(1).max(200),
  sortOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
  showInContact: z.boolean().default(false),
});

// GET /api/contact-data-groups — все группы (все авторизованные)
router.get('/', async (req: AuthRequest, res) => {
  try {
    const groups = await prisma.contactDataGroup.findMany({
      orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
      include: { _count: { select: { directions: true } } },
    });
    res.json(groups);
  } catch (err: any) {
    console.error('[ContactDataGroups GET] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST — создать группу
router.post('/', adminOnly, async (req: AuthRequest, res) => {
  try {
    const data = groupSchema.parse(req.body);
    const exists = await prisma.contactDataGroup.findUnique({ where: { key: data.key } });
    if (exists) return res.status(400).json({ error: 'Группа с таким ключом уже существует' });
    const group = await prisma.contactDataGroup.create({ data });
    broadcast(CHANNELS.DICTIONARIES, { action: 'create', entity: 'contact-data-group', id: group.id });
    res.status(201).json(group);
  } catch (err: any) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.issues[0]?.message || 'Некорректные данные' });
    console.error('[ContactDataGroups POST] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PATCH /:id — переименовать/настройки группы
router.patch('/:id', adminOnly, async (req: AuthRequest, res) => {
  try {
    const data = groupSchema.omit({ key: true }).partial().parse(req.body);
    const existing = await prisma.contactDataGroup.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Группа не найдена' });
    const group = await prisma.contactDataGroup.update({ where: { id: req.params.id }, data });
    broadcast(CHANNELS.DICTIONARIES, { action: 'update', entity: 'contact-data-group', id: group.id });
    res.json(group);
  } catch (err: any) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.issues[0]?.message || 'Некорректные данные' });
    console.error('[ContactDataGroups PATCH] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /:id — удалить группу (только если в ней нет направлений)
router.delete('/:id', adminOnly, async (req: AuthRequest, res) => {
  try {
    const existing = await prisma.contactDataGroup.findUnique({ where: { id: req.params.id }, include: { _count: { select: { directions: true } } } });
    if (!existing) return res.status(404).json({ error: 'Группа не найдена' });
    if (existing._count.directions > 0) {
      return res.status(409).json({ error: 'В группе есть записи — сначала удалите или перенесите их' });
    }
    await prisma.contactDataGroup.delete({ where: { id: req.params.id } });
    broadcast(CHANNELS.DICTIONARIES, { action: 'delete', entity: 'contact-data-group', id: req.params.id });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[ContactDataGroups DELETE] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
