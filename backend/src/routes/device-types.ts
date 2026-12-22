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

const typeSchema = z.object({
  key: z.string().min(1).max(100).regex(/^[a-z0-9_]+$/, 'Ключ: латиница, цифры и подчёркивания'),
  label: z.string().min(1).max(200),
  color: z.string().max(20).default('#e3f2fd'),
  textColor: z.string().max(20).default('#1565c0'),
  sortOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
});

// GET /api/device-types — справочник видов устройств (все авторизованные)
router.get('/', async (req: AuthRequest, res) => {
  try {
    const types = await prisma.deviceType.findMany({
      orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
    });
    res.json(types);
  } catch (err: any) {
    console.error('[DeviceTypes GET] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/device-types — создать вид устройства
router.post('/', adminOnly, async (req: AuthRequest, res) => {
  try {
    const data = typeSchema.parse(req.body);
    const exists = await prisma.deviceType.findUnique({ where: { key: data.key } });
    if (exists) return res.status(400).json({ error: 'Вид с таким ключом уже существует' });
    const type = await prisma.deviceType.create({ data });
    broadcast(CHANNELS.DICTIONARIES, { action: 'create', entity: 'device-type', id: type.id });
    res.status(201).json(type);
  } catch (err: any) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.issues[0]?.message || 'Некорректные данные' });
    console.error('[DeviceTypes POST] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/device-types/:id — обновить вид устройства
router.patch('/:id', adminOnly, async (req: AuthRequest, res) => {
  try {
    const data = typeSchema.partial().parse(req.body);
    const existing = await prisma.deviceType.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Вид не найден' });
    const type = await prisma.deviceType.update({ where: { id: req.params.id }, data });
    broadcast(CHANNELS.DICTIONARIES, { action: 'update', entity: 'device-type', id: type.id });
    res.json(type);
  } catch (err: any) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.issues[0]?.message || 'Некорректные данные' });
    console.error('[DeviceTypes PATCH] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/device-types/:id — удалить вид устройства
// Устройства (client_devices.type_key) не трогаем: там строковый ключ,
// при удалении вида устройство останется и будет показано с нейтральным стилем.
router.delete('/:id', adminOnly, async (req: AuthRequest, res) => {
  try {
    const existing = await prisma.deviceType.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Вид не найден' });
    await prisma.deviceType.delete({ where: { id: req.params.id } });
    broadcast(CHANNELS.DICTIONARIES, { action: 'delete', entity: 'device-type', id: req.params.id });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[DeviceTypes DELETE] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
